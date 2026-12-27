'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { GreenLight } = require('../apps/id7_cockpit_plus/green_light');
const { CAMERA, FORESIGHT } = require('../apps/id7_cockpit_plus/kafas_connection');
const { explanation } = require('../apps/id7_cockpit_plus/kafas_diagnostics');
const settle = () => new Promise(resolve => setImmediate(resolve));

async function replay(run, dir) {
    let t = 100000;
    const now = Date.now;
    Date.now = () => t;
    const values = { lightEnabled: true, lightProfile: 'a' };
    const hub = { live: { stage: 'D', speedKmh: 8 }, sampleTimes: {} };
    const live = {}, fault = {}, reads = [];
    const signals = {
        loadConfig(i) {
            if (fault[i] === 'config') throw Error('missing');
            return i === CAMERA ? { events: { RecognitionTrafficLightCamera: {} } } :
                { fields: { displayForesight: { getter: !!fault.getter } } };
        },
        async proxy(i, instance) {
            assert.strictEqual(instance, '1');
            if (fault[i] === 'proxy') throw Error('denied');
            assert(!live[i], 'duplicate live proxy');
            return live[i] = { i, shutdown() { delete live[i]; }, isAvailable() { return !fault.off; },
                getValue(field) { reads.push(field); return Promise.resolve({ dispForesightEvent: 15 }); } };
        },
        async on(p, name, cb) {
            assert.strictEqual(name, p.i === CAMERA ? 'RecognitionTrafficLightCamera' : 'displayForesight');
            if (fault[p.i] === 'subscribe') throw Error('timeout');
            assert(!p.send);
            p.send = cb;
        },
        async onAvailable(p, cb) {
            if (fault[p.i] === 'callback') throw Error('denied');
            p.provider = cb;
        },
    };
    const ctx = { settings: { get: k => values[k], set: (k, v) => { values[k] = v; } },
        log: { warn() {} }, signals, dataDir: dir, spec: { version: '0.9.34' } };
    const g = new GreenLight(ctx, hub);
    async function step(ms) {
        t += ms;
        hub.sampleTimes.speedKmh = t;
        g.update(t);
        await settle();
    }
    try { await run({ g, diag: g.diagnostics, step, hub, live, values, fault, reads }); }
    finally {
        g.stop();
        Date.now = now;
        await g.diagnostics.history.writing;
        assert.deepStrictEqual(Object.keys(live), []);
    }
}
module.exports = async function (test) {
    await test('KAFAS independent setup failures, staggered retries, provider loss, stale callbacks and wake', () =>
        replay(async ({ g, diag, step, live, fault, values, hub }) => {
            fault[CAMERA] = 'config';
            fault[FORESIGHT] = 'proxy';
            await step(0);
            const { camera: c, native: n } = diag.sources;
            assert.strictEqual(c.status, 'Missing configuration');
            assert.strictEqual(n.status, 'Proxy failed');
            fault[CAMERA] = 'subscribe';
            fault[FORESIGHT] = null;
            await step(2000);
            assert.strictEqual(c.subscriptionError, 'Timeout');
            assert.strictEqual(n.attempts, 1);
            await step(750);
            assert(n.subscribed);
            assert.strictEqual(explanation(n, Date.now()), 'Connected, waiting for data');
            fault[CAMERA] = null;
            await step(3250);
            assert(c.subscribed && c.available);
            const old = live[CAMERA];
            old.provider(false);
            old.send({});
            assert.strictEqual(c.count, 0);
            await step(8000);
            assert.strictEqual(c.successes, 2);
            assert.strictEqual(n.attempts, 2);
            await step(20000);
            assert.strictEqual(c.successes, 2);
            await step(31000);
            assert.strictEqual(c.successes, 3);
            g.reconnect(); g.reconnect();
            await step(1);
            assert.strictEqual(c.successes, 4);
            hub.live.carLocked = true;
            await step(100);
            assert(!live[CAMERA]);
            hub.live.carLocked = false;
            await step(100);
            assert(live[CAMERA]);
            live[CAMERA].provider(false);
            values.lightEnabled = false;
            await step(10000);
            assert(!live[CAMERA]);
            values.lightEnabled = true;
            await step(1);
            assert(live[CAMERA]);
        }));
    await test('KAFAS delayed provider, getter isolation, decode exceptions and silence without churn', () =>
        replay(async ({ g, diag, live, step, reads, fault }) => {
            fault.off = true;
            fault.getter = true;
            await step(0);
            const { camera: c, native: n } = diag.sources;
            assert.strictEqual(n.available, false);
            fault.off = false;
            live[FORESIGHT].provider(true);
            live[FORESIGHT].provider(true);
            live[CAMERA].provider(true);
            await settle();
            assert.deepStrictEqual(reads, ['displayForesight']);
            assert.strictEqual(n.initial, 15);
            assert.strictEqual(n.count, 0);
            assert(!g.detector.track);
            live[CAMERA].send(null);
            live[CAMERA].send({ get trafficLightColor() { throw Error('bad enum'); } });
            assert.deepStrictEqual([c.count, c.rejects, c.decode], [2, 2, 2]);
            await step(12000);
            assert.strictEqual(explanation(c, Date.now()), 'Previously receiving, now silent');
            assert.strictEqual(c.attempts, 1);
            fault.getter = false;
            fault[CAMERA] = 'callback';
            g.reconnect();
            await step(1);
            assert.strictEqual(reads.length, 1);
            assert(c.subscribed && c.available && c.callback === 'Denied');
        }));
    await test('KAFAS remote lamp isolation, same-lane ambiguity and one confirmed alert', () =>
        replay(async ({ live, hub, step, diag }) => {
            await step(0);
            hub.live.speedKmh = 0;
            async function send(code, id, y) {
                await step(180);
                live[CAMERA].send({ trafficLightID: id, trafficLightPositionX: 20, trafficLightPositionY: y,
                    trafficLightColor: code, trafficLightArrow: 0, qualityRecognitionTrafficLight: 80 });
            }
            for (const code of [1, 3, 3]) {
                await send(code, 1, 0);
                await send(1, 2, 18);
                await send(code, 1, 0);
            }
            assert.strictEqual(diag.alerts, 1);
            await step(11000);
            for (const code of [1, 1, 3, 3]) {
                await send(code, 1, 0);
                await send(1, 2, 1);
            }
            assert.strictEqual(diag.alerts, 1);
        }));
    await test('KAFAS automatic park summary, restart, cumulative counts, empty start, reset and corrupt recovery', async () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'history-'));
        try {
            await replay(async ({ live, hub, step, diag }) => {
                await step(0);
                live[CAMERA].send({ trafficLightColor: 2, latitude: 123 });
                hub.live.stage = 'P';
                await step(2000);
                assert.strictEqual(diag.history.data.previous.summary.duration, 2);
                assert(!diag.recording);
            }, dir);
            await replay(async ({ hub, step }) => { hub.live.stage = 'P'; await step(0); }, dir);
            await replay(async ({ live, step, diag }) => {
                assert.strictEqual(diag.history.data.previous.summary.sources.camera.raw[2], 1);
                await step(0);
                live[FORESIGHT].send({ dispForesightEvent: 12 });
            }, dir);
            await replay(async ({ diag, values }) => {
                const h = diag.history.data;
                assert.strictEqual(h.previous.summary.sources.camera.count, 0);
                assert.strictEqual(h.camera.summary.sources.camera.count, 1);
                assert.strictEqual(h.total.camera.count, 1);
                assert.strictEqual(h.total.native.count, 1);
                assert(!JSON.stringify(h).includes('latitude'));
                values._lightCodes = { red: 1, green: 3, yellow: null };
                diag.history.reset();
                assert.strictEqual(values._lightCodes.green, 3);
                assert.strictEqual(diag.history.data.total.camera.count, 0);
            }, dir);
            fs.writeFileSync(path.join(dir, 'kafas-history.json'), '{');
            await replay(async ({ diag }) => assert.strictEqual(diag.history.data.previous, null), dir);
        } finally { fs.rmSync(dir, { recursive: true, force: true }); }
    });
};

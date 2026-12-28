'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { GreenLight } = require('../apps/id7_cockpit_plus/light_service');
const { CAMERA, FORESIGHT } = require('../apps/id7_cockpit_plus/kafas_connection');
const { explanation } = require('../apps/id7_cockpit_plus/kafas_diagnostics');
const settle = () => new Promise(resolve => setImmediate(resolve));

async function replay(run, dir) {
    let t = 100000;
    const now = Date.now;
    Date.now = () => t;
    const values = { lightEnabled: true, lightProfile: 'a' };
    const hub = { live: { stage: 'D', speedKmh: 8 }, sampleTimes: {} };
    const live = {}, fault = {};
    const signals = {
        async watch(i, instance, handlers, log, opts) {
            try {
                const p = await this.proxy(i, instance);
                await this.onAvailable(p, up => opts.observe('availability', up));
                await this.on(p, 'displayForesight', handlers.displayForesight);
                return p;
            } catch (error) { return { error: String(error) }; }
        },
        async proxy(i, instance) {
            if (/Positioning|GPSData/.test(i)) throw Error('no position');
            assert.strictEqual(instance, '1');
            if (fault[i] === 'proxy') throw Error('denied');
            assert(!live[i], 'duplicate live proxy');
            return live[i] = { i, shutdown() { delete live[i]; } };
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
        log: { info() {}, warn() {} }, signals, dataDir: dir, spec: { version: '0.9.34' } };
    const g = new GreenLight(ctx, hub);
    async function step(ms) {
        t += ms;
        hub.sampleTimes.speedKmh = t;
        g.update(t);
        await settle();
    }
    try { await run({ g, diag: g.diagnostics, step, hub, live, values, fault }); }
    finally {
        g.stop();
        await g.closing;
        Date.now = now;
        await g.diagnostics.history.writing;
        assert.deepStrictEqual(Object.keys(live), []);
    }
}
module.exports = async function (test) {
    await test('KAFAS independent setup failure, no retry churn, manual reconnect and stale callbacks', () =>
        replay(async ({ g, step, live, fault, diag }) => {
            fault[CAMERA] = 'subscribe';
            await step(0);
            assert.strictEqual(diag.sources.camera.status, 'Subscription error');
            const stale = live[FORESIGHT].send;
            stale({ dispForesightEvent: 12 });
            await step(35000);
            assert.strictEqual(diag.sources.camera.attempts, 1);
            delete fault[CAMERA];
            g.reconnect();
            await g.closing;
            await step(1);
            stale({ dispForesightEvent: 12 });
            assert.strictEqual(diag.sources.native.count, 0);
            assert(diag.sources.camera.subscribed);
        }));
    await test('KAFAS delayed provider, decode failure, disconnect and silence without churn', () =>
        replay(async ({ step, live, diag }) => {
            await step(0);
            const p = live[CAMERA], s = diag.sources.camera;
            p.provider(true);
            p.send({});
            assert.strictEqual(s.count, 1);
            assert.strictEqual(s.decode, 1);
            p.provider(false);
            assert.strictEqual(s.status, 'Unavailable');
            p.provider(true);
            await step(11000);
            assert.strictEqual(explanation(s, Date.now()), 'Previously receiving, now silent');
            assert.strictEqual(live[CAMERA], p);
        }));
    await test('KAFAS selects central lamp across competing objects', () =>
        replay(async ({ step, live, diag }) => {
            await step(0);
            for (const code of [1, 1, 3, 3]) {
                await step(400);
                for (const y of [0, 1, 20]) live[CAMERA].send({ trafficLightColor: y ? 1 : code,
                    trafficLightID: y, trafficLightPositionX: 120, trafficLightPositionY: y });
                assert.strictEqual(diag.sources.camera.last.selected.code, code);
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

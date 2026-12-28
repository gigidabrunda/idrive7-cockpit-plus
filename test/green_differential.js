'use strict';
// Run with the pinned Cluster-apps checkout, or the byte-verified local copy in offline CI.
const assert = require('assert');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const app = path.resolve(__dirname, '../dist/id7_cockpit_plus/source/javascript');
const ref = process.argv[2] ? path.resolve(process.argv[2], 'apps/robertn_waze_cluster/app') : app;
const { GreenLight: Service } = require(app + '/light_service');
const { CAMERA, FORESIGHT } = require(app + '/kafas_connection');
const filename = ref + '/green_light.js';
assert.strictEqual(crypto.createHash('sha256').update(fs.readFileSync(filename)).digest('hex'),
    'a5fecc952d606cf151033b336049b910ea4003c51d123e430bf76cd826c949b0');
for (const file of fs.readdirSync(app).filter(f => /^(green_light|light_map|road_.*)\.js$/.test(f))) {
    assert(fs.readFileSync(app + '/' + file).equals(fs.readFileSync(ref + '/' + file)), file);
}
delete require.cache[require.resolve(filename)];
const { GreenLight } = require(filename);
const { LightMap } = require(ref + '/light_map');
const log = { info() {}, warn() {} };
let time = 100000, steps = 0, runs = 0;
const real = Date.now;
Date.now = () => time;

function bus() {
    const b = { calls: [], order: [], shown: [] };
    b.signals = {
        async watch(i, instance, h) {
            assert.deepStrictEqual([i, instance], [FORESIGHT, '1']);
            b.order.push('watch');
            b.bmw = h.displayForesight;
            return b.watch = { available: true };
        },
        async proxy(i, instance) {
            if (/Positioning|GPSData/.test(i)) throw Error('no GPS');
            assert.strictEqual(instance, '1');
            b.order.push(i === CAMERA ? 'camera' : 'gong');
            return { i };
        },
        async on(p, name, fn) {
            assert.deepStrictEqual([p.i, name], [CAMERA, 'RecognitionTrafficLightCamera']);
            b.order.push('on'); b.camera = fn;
        },
        async onAvailable(p, fn) { b.order.push('available'); b.provider = fn; },
        async call(p, name, args, timeout) { b.calls.push([time, name, args, timeout]); },
    };
    return b;
}
async function run(profile, events, mapAnswer, saved = {}) {
    runs++;
    const a = bus(), b = bus();
    const hub = { live: { speedKmh: 0, stage: 'P' }, sampleTimes: {} };
    const values = { lightProfile: profile, lightEnabled: true, lightGong: true, lightDuration: 1,
        lightClusterShow: false, lightHudShow: false, _upstreamLightCodes: saved.local };
    const service = new Service({ log, signals: b.signals,
        settings: { get: k => values[k], set: (k, v) => { values[k] = v; } } }, hub);
    const original = new GreenLight({ log, signals: a.signals, map: new LightMap({ log }),
        speed: () => hub.live.speedKmh, codes: () => profile,
        learned: { get: () => saved.ref, set: v => { saved.ref = v; } } });
    const ahead = original.ahead.bind(original);
    original.ahead = t => (original.selection = ahead(t));
    const light = original.light.bind(original);
    original.light = (colour, from) => {
        if (colour) original.source = from || 'native';
        return light(colour, from);
    };
    service.update(time);
    await Promise.all([original.start(), service.ready]);
    const local = service.detector;
    assert.deepStrictEqual(a.order, ['watch', 'camera', 'on', 'available', 'gong']);
    assert.deepStrictEqual(b.order, a.order);
    for (const [d, io] of [[original, a], [local, b]]) {
        clearInterval(d.timer);
        d.on('show', state => io.shown.push([time, state]));
        d.map.where = { best: t => ({ lat: 40.01, lon: 10.01, at: t, heading: 0 }) };
        d.map.store = { has: () => mapAnswer != null, version: () => 'fixture' + runs,
            read: () => ({ nodes: mapAnswer ? [{ kind: 'light', at: [10.011, 40.01] }] : [] }) };
    }
    const state = (d, io) => [d.shown(), d.found(), d.source, d.selection, d.last, d.cam, d.redAt, d.lastGo,
        d.fastSince, d.goUntil, d.greenAt, d.moved, d.stoodSince, [...d.objects], d.runs, d.votes,
        d.learned, d.seen(), d.map.last, io.shown, io.calls];
    for (const [dt, type, v] of events) {
        time += dt;
        if (type === 'speed') hub.live.speedKmh = v;
        for (const [d, io] of [[original, a], [local, b]]) {
            if (type === 'speed' || type === 'tick') d.tick();
            else if (type === 'provider') { io.watch.available = v; io.provider(v); }
            else { d.selection = undefined; io[type](v); }
        }
        service.update(time);
        assert.deepStrictEqual(state(local, b), state(original, a), JSON.stringify([profile, time, type, v]));
        assert.deepStrictEqual(values._upstreamLightCodes, saved.ref);
        assert.strictEqual(service.diagnostics.alerts, a.calls.length);
        steps++;
    }
    saved.local = values._upstreamLightCodes;
    original.stop();
    service.stop();
    await service.closing;
    return a.calls.length;
}
const speed = v => [500, 'speed', v], tick = ms => [ms, 'tick'];
const f = (code, dt = 100) => [dt, 'bmw', { dispForesightEvent: code }];
const c = (code, opts, dt = 300) => [dt, 'camera', { trafficLightColor: code, ...opts }];
const pair = (code, opts) => [c(code, opts), c(code, opts)];
const drive = [speed(20), speed(0)];
(async () => {
    for (const green of [15, 16, 17, 18, 'AMPEL_GRUEN', { value: '17' }, { _value: 16 }]) {
        assert.strictEqual(await run('auto', [f(green), f(12), f(13), f(14), f(green), tick(4001),
            f(12), f(green), f(12), f(green, 9700), tick(120001)]), 2);
    }
    for (const speedNow of [null, 0, 1, 5, 10, 10.01, 30]) {
        await run('a', [speed(speedNow), f(12), f(15), tick(10001), speed(0), f(15), tick(121000)]);
    }
    const lamp = (id, x, y, arrow) => ({ trafficLightID: id, trafficLightPositionX: x,
        trafficLightPositionY: y, trafficLightArrow: arrow, qualityRecognitionTrafficLight: 0 });
    for (const pos of [{}, lamp(255, 110, 9, 1), lamp(1, 150, -12, 255), lamp(3, 50, 13),
        lamp(2, 151, 1), lamp(null, 20, null), lamp(5, 90, 3, 0)]) {
        for (const map of [null, false, true]) {
            const count = await run('a', [...drive, ...pair(1, pos), ...pair(3, pos), tick(4000), tick(1001)], map);
            assert.strictEqual(count, map === false || pos.trafficLightID === 3 ? 0 : 1);
        }
    }
    const one = lamp(1, 20, 1, 0), two = lamp(2, 30, 0, 1);
    await run('b', [...drive, c(0, one), c(2, two), c(0, one), c(15, one), c(2, two),
        [1, 'provider', false], tick(5500), [1, 'provider', true], f(12), ...pair(2), f(18)]);
    await run('a', [...drive, f(12), ...pair(3), c(1), tick(1600), ...pair(1), f(15), tick(31000),
        c(null), c(3), tick(5001), c(3), speed(12), tick(10000), speed(0)]);
    const saved = {};
    const stop = [...drive, ...Array.from({ length: 12 }, () => c(0, one, 400)), ...pair(1, one),
        ...pair(2, one), speed(5), tick(5000)];
    await run('auto', [...stop, ...stop], true, saved);
    assert.deepStrictEqual(saved.local, { green: 2, red: [0], yellow: [1] });
    assert.strictEqual(await run('auto', [...drive, ...pair(0), ...pair(1), ...pair(2)], true, saved), 1);
    console.log('PASS differential:', runs, 'sequences,', steps, 'timestamped comparisons');
})().finally(() => { Date.now = real; }).catch(e => { console.error(e); process.exitCode = 1; });

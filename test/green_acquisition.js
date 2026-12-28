'use strict';
// Exercise the packaged kit with a native binding double, including callbacks
// swallowed by watch(). Never load vehicle interface files from the host.
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const root = path.resolve(__dirname, '../dist/id7_cockpit_plus/source/javascript');
const { GreenLight } = require(root + '/light_service');
const { CAMERA, FORESIGHT } = require(root + '/kafas_connection');
const log = { info() {}, warn() {} };
const flush = () => new Promise(resolve => setImmediate(resolve));

async function run(getter, failure) {
    const callbacks = {}, providers = {}, order = [], calls = [], opened = new Set();
    const someip = {
        async buildProxy(cfg, id) {
            const iface = cfg.iface;
            assert.strictEqual(id, '1');
            assert(!opened.has(iface));
            opened.add(iface);
            return {
                async init() { order.push(iface); },
                isAvailable: () => true,
                subscribeToAvailability(fn) { providers[iface] = fn; order.push('available'); },
                async subscribe({ name, onReceive }) {
                    order.push(name);
                    if (failure === name) throw Error('refused');
                    callbacks[name] = onReceive;
                },
                async getValue(name, timeout) {
                    order.push('read');
                    assert.deepStrictEqual([iface, name, timeout], [FORESIGHT, 'displayForesight', 3000]);
                    if (failure === 'read') throw Error('timeout');
                    return { dispForesightEvent: { value: 'AMPEL_ROT' } };
                },
                async callMethod(...args) { calls.push(args); },
                shutdown() { opened.delete(iface); },
            };
        },
    };
    const mock = name => {
        if (name === 'someip') return someip;
        if (name !== 'fs') return require(name);
        return { readFileSync(file) {
            const iface = path.basename(file, '.json').replace(/_/g, '.');
            if (/Positioning|GPSData/.test(iface)) throw Error('absent');
            return JSON.stringify({ iface, fields: { displayForesight: { getter } } });
        } };
    };
    const signals = {};
    const source = fs.readFileSync(root + '/kit/signals.js', 'utf8');
    new Function('require', 'module', '__dirname', source)(mock, { set exports(v) { Object.assign(signals, v); } }, root);
    const settings = { get: key => ({ lightEnabled: true, lightGong: true, lightProfile: 'a' })[key] };
    const service = new GreenLight({ signals, settings, log }, { live: { speedKmh: 6 }, sampleTimes: {} });
    service.update(Date.now());
    await service.ready;
    const { camera, native } = service.diagnostics.sources;
    try {
        assert.deepStrictEqual(order, [FORESIGHT, 'available', 'displayForesight', ...(getter ? ['read'] : []),
            CAMERA, 'RecognitionTrafficLightCamera', ...(failure === 'RecognitionTrafficLightCamera' ? [] : ['available']),
            'de.bmw.infotainment.gp.gongplayer.IGPCommand']);
        if (failure === 'displayForesight') {
            assert(!native.subscribed && native.subscriptionError && camera.subscribed);
            assert.strictEqual(native.status, 'Subscription error');
        } else if (failure === 'RecognitionTrafficLightCamera') {
            assert(!camera.subscribed && camera.subscriptionError && native.subscribed);
        } else if (failure === 'read') {
            assert(native.readError && !native.count && native.subscribed);
        } else {
            assert.strictEqual(native.count, getter ? 1 : 0);
            if (getter) assert.strictEqual(native.initial, 12);
            callbacks.displayForesight({ dispForesightEvent: { _value: '18' } });
            await flush(); await flush();
            assert.strictEqual(calls.length, getter ? 1 : 0);
            if (getter) assert.strictEqual(calls[0][1].identifier, 208);
            providers[FORESIGHT](false);
            assert.strictEqual(native.available, false);
            providers[FORESIGHT](true);
            await flush(); await flush();
            assert.strictEqual(native.count, getter ? 3 : 1);
            callbacks.RecognitionTrafficLightCamera({ trafficLightColor: 3 }, 99);
            assert.strictEqual(camera.last.code, 3);
            assert.strictEqual(camera.count, 1);
        }
    } finally {
        service.stop();
        await service.closing;
        assert.strictEqual(opened.size, 0);
    }
}
(async () => {
    await run(true);
    await run(false);
    await run(true, 'read');
    await run(false, 'displayForesight');
    await run(false, 'RecognitionTrafficLightCamera');
    console.log('PASS packaged acquisition, getter, reconnect, failure isolation and cleanup');
})().catch(e => { console.error(e); process.exitCode = 1; });

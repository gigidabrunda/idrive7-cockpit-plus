'use strict';
const assert = require('assert');
const { Detector, GreenLight } = require('../apps/id7_cockpit_plus/green_light');
const { slots, readings } = require('../apps/id7_cockpit_plus/info_bar');
const { place } = require('../apps/id7_cockpit_plus/optional_widgets');
const { OverlayRenderer } = require('../apps/id7_cockpit_plus/overlay_renderer');
const { METRIC_PRESET } = require('../apps/id7_cockpit_plus/units');
const spec = require('../apps/id7_cockpit_plus/app.json');
const defaults = {};
spec.settings.forEach(it => { defaults[it.key] = it.default; });
function settings(extra) {
    const values = Object.assign({}, defaults, extra);
    return { values, get: k => values[k], set: (k, v) => { values[k] = v; } };
}
function fixture(mode) {
    let count = 0;
    const s = settings({ lightProfile: mode });
    const d = new Detector(s, () => count++);
    const cam = (t, code, extra) => d.camera(Object.assign({ trafficLightID: 6, trafficLightArrow: 0,
        trafficLightPositionX: 18, trafficLightPositionY: -0.5, trafficLightColor: code }, extra), t, 0);
    const native = (t, value) => d.native({ dispForesightEvent: { value } }, t, 0);
    return { s, d, cam, native, count: () => count };
}
module.exports = async function run(test) {
    await test('Info Bar order, stale inputs, power, wheels and four-slot cap', () => {
        const s = { infoSlot1: 'rpm', infoSlot2: 'engineKw', infoSlot3: 'tpms', infoSlot4: 'oilTempC', infoSlot5: 'v12' };
        const t = { rpm: 3000, torqueNm: 200, oilTempC: 90, tpms: { FL: { pressureBar: 2.5 } },
            sampleTimes: { rpm: 150000, torqueNm: 149900, oilTempC: 80000, FL: 149999 } };
        const read = () => readings(t, { vehicleType: 'ice' }, METRIC_PRESET, s, 150000).map(v => v.text);
        assert.deepStrictEqual(read(), ['3000', '63 kW', ['2.5  --', '--  --'], '--']);
        t.sampleTimes.rpm = 140000;
        assert.strictEqual(read()[1], '--');
        delete t.sampleTimes.FL;
        assert.strictEqual(read()[2], '--');
        s.infoSlot2 = 'rpm';
        s.infoSlot3 = 'off';
        assert.deepStrictEqual(slots(s), ['rpm', 'oilTempC']);
    });
    await test('Auto uses selected fresh values across ICE, PHEV and BEV', () => {
        const s = { infoSlot1: 'rpm', infoSlot2: 'oilTempC', infoSlot3: 'soc', infoSlot4: 'hvKw', infoAuto: true };
        const t = { rpm: 1500, oilTempC: 16, soc: 50, hvKw: -5, sampleTimes: { rpm: 0, oilTempC: 0, soc: 0, hvKw: 0 } };
        const labels = profile => readings(t, profile, METRIC_PRESET, s, 100).map(v => v.label);
        assert.deepStrictEqual(labels({ vehicleType: 'ice', isCold: true }), ['Oil', 'RPM']);
        assert.deepStrictEqual(labels({ vehicleType: 'bev' }), ['HV power', 'HV SOC']);
        assert.deepStrictEqual(labels({ vehicleType: 'phev', isEv: true }), ['HV power', 'HV SOC', 'RPM', 'Oil']);
        t.sampleTimes = {};
        assert.deepStrictEqual(labels({ vehicleType: 'phev' }), []);
    });
    await test('Native foresight confirmation, duplicate suppression and dismissal', () => {
        const { d, native, count } = fixture('auto');
        native(0, 'AMPEL_ROT'); native(350, 12);
        assert.strictEqual(d.shown, 'red');
        native(450, 13); native(800, 13);
        assert.strictEqual(d.shown, 'yellow');
        native(900, 15);
        assert.strictEqual(count(), 0);
        native(1200, 'AMPEL_GRUEN');
        assert.strictEqual(d.shown, 'green');
        for (let t = 1600; t <= 5200; t += 400) native(t, 15);
        assert.strictEqual(d.shown, null);
        native(5300, 12); native(5600, 12); native(5900, 15); native(6300, 15);
        assert.strictEqual(count(), 1);
        d.tick(6500, null);
        assert.strictEqual(d.shown, null);
    });
    await test('Camera profiles A/B, ambiguous objects, arrows, stale and unconfirmed signals', () => {
        for (const mode of ['a', 'b']) {
            const red = mode === 'a' ? 1 : 0, green = mode === 'a' ? 3 : 2;
            for (const invalid of [null, { trafficLightID: 8 }, { trafficLightID: undefined },
                { trafficLightArrow: 1 }, { trafficLightPositionY: 5 }, { trafficLightPositionX: 40 },
                { trafficLightColor: 15 }, { qualityRecognitionTrafficLight: 0 }]) {
                const { d, cam, count } = fixture(mode);
                d.tick(0, 30);
                cam(50, red); cam(400, red);
                cam(500, green, invalid);
                cam(850, green);
                assert.strictEqual(count(), invalid ? 0 : 1);
                d.tick(900, 5);
                assert.strictEqual(d.shown, null);
            }
            const { d, cam, count } = fixture(mode);
            cam(0, red); cam(350, red); cam(500, green); cam(850, green);
            d.tick(900, 30);
            cam(1000, red); cam(1400, red); cam(3000, green); cam(3350, green);
            assert.strictEqual(count(), 0);
        }
    });
    await test('Camera learning requires two stopped departures and persists only confirmed codes', () => {
        const { d, cam, s, count } = fixture('auto');
        d.tick(0, 20);
        for (const start of [100, 10100]) {
            for (let i = 0; i <= 4000; i += 400) cam(start + i, 0);
            cam(start + 4400, 1); cam(start + 4800, 1);
            cam(start + 5200, 2); cam(start + 5600, 2);
            d.tick(start + 5700, 2);
            d.tick(start + 5800, 6);
            if (start === 100) assert(!s.get('_lightCodes'));
        }
        assert.deepStrictEqual(s.get('_lightCodes'), { red: 0, yellow: 1, green: 2 });
        assert.strictEqual(count(), 0);
        cam(20000, 0); cam(20400, 0); cam(20800, 2); cam(21200, 2);
        assert.strictEqual(count(), 1);
    });
    await test('Optional services, schema-gated Gong, disabled lifecycle and proxy cleanup', async () => {
        const s = settings({ lightGong: true });
        const hub = { live: { speedKmh: 0, stage: 'P' }, sampleTimes: { speedKmh: Date.now() } };
        let opens = 0, calls = 0, drops = 0;
        const fields = [{ n: 'type', t: 'Enum', e: { SAMPLE_GONG: 16 } }, { n: 'duration', t: 'Enum', e: { SINGLE: 0 } }];
        const ctx = { settings: s, log: { warn() {} }, signals: {
            proxy: async iface => { opens++; if (/Camera/.test(iface)) throw Error('absent'); return { shutdown() { drops++; } }; },
            on: async () => {}, loadConfig: () => ({ methods: { requestGong: { schema: { e: fields } } } }),
            call: async (p, method, args) => {
                assert.strictEqual(method, 'requestGong');
                assert.strictEqual(args.type, 'SAMPLE_GONG');
                assert.strictEqual(args.duration, 'SINGLE');
                calls++;
            },
        } };
        const g = new GreenLight(ctx, hub);
        g.update(Date.now());
        assert.strictEqual(opens, 0);
        s.set('lightEnabled', true);
        g.update(Date.now()); g.update(Date.now());
        assert.strictEqual(opens, 2);
        assert(await g.gong(true));
        fields[0].e.SAMPLE_GONG = 99;
        assert.strictEqual(await g.gong(true), false);
        assert.strictEqual(calls, 1);
        s.set('lightEnabled', false);
        g.update(Date.now());
        await Promise.resolve();
        assert.strictEqual(drops, 2);
    });
    await test('Info Bar avoids Turn Card and ETA, including no free pocket', () => {
        const base = { x: 760, y: 18, w: 400, h: 76 };
        const turn = Object.assign({}, base, { h: 96 });
        assert.deepStrictEqual(place(base, false, []), base);
        assert.strictEqual(place(base, false, [turn, { x: 760, y: 120, w: 400, h: 46 }]).y, 172);
        assert.strictEqual(place(base, false, [{ x: 700, y: 0, w: 600, h: 600 }]), null);
    });
    await test('Overlay lifecycle, opacity, scale, independent HUD yield and Pure Stock release', () => {
        const r = new OverlayRenderer({ allowPanel: true });
        const t = { rpm: 1800, stage: 'D', speedKmh: 0, sampleTimes: { rpm: 5000 } };
        const model = { units: METRIC_PRESET, telemetry: t, profile: { vehicleType: 'ice', engineOn: true }, light: 'green' };
        const s = settings().values;
        const render = () => r.render(model, s, 5000);
        render();
        assert(!r.layers.info && !r.layers.lightHud && !r.layers.lightCluster);
        Object.assign(s, { infoEnabled: true, lightEnabled: true, infoX: 10, lightHudX: -20, lightHudY: 10,
            lightClusterScale: 'large', lightHudOpacity: 0, infoOpacity: 0 });
        render();
        assert.strictEqual(r.layers.info.rect.x, 770);
        assert.strictEqual(r.layers.lightHud.rect.y, 138);
        assert.strictEqual(r.layers.lightHud.rect.x, 442);
        assert.strictEqual(r.layers.lightCluster.rect.w, 241);
        const alpha = l => l.cv.d[(Math.floor(l.cv.w / 2) + 3 * l.cv.w) * 4 + 3];
        assert.strictEqual(alpha(r.layers.info), 0);
        assert.strictEqual(alpha(r.layers.lightHud), 0);
        assert(alpha(r.layers.lightCluster) > 0);
        const l = r.layers.info;
        render();
        assert.strictEqual(l, r.layers.info);
        s.infoOpacity = 100;
        render();
        assert.strictEqual(alpha(l), 255);
        s.infoScale = 'large';
        s.mapHostMode = 'center_panel';
        render();
        assert.strictEqual(r.layers.info.rect.w, 460);
        t.navRouteActive = true;
        render();
        assert(!r.layers.lightHud && r.layers.lightCluster.visible);
        t.navRouteActive = false;
        s.mapHostMode = 'native';
        render();
        assert(!r.layers.info && !r.layers.lightCluster && r.layers.lightHud.visible);
        s.lightEnabled = false;
        render();
        assert(!r.layers.lightHud);
        r.close();
    });
    await test('No cross-source transition or late alert on missing speed or service shutdown', async () => {
        const handlers = {};
        const s = settings({ lightEnabled: true, lightProfile: 'a' });
        const hub = { live: { speedKmh: 0, stage: 'D' }, sampleTimes: { speedKmh: Date.now() } };
        const ctx = { settings: s, log: { warn() {} }, signals: {
            proxy: async () => ({ shutdown() {} }),
            on: async (p, name, handler) => { handlers[name] = handler; },
        } };
        const service = new GreenLight(ctx, hub);
        service.update(Date.now());
        await Promise.resolve();
        const d = service.detector;
        d.tick(0, 10);
        const obj = { trafficLightID: 1, trafficLightColor: 1, trafficLightArrow: 0,
            trafficLightPositionX: 18, trafficLightPositionY: 0 };
        d.camera(obj, 10, 0); d.camera(obj, 350, 0);
        d.native({ dispForesightEvent: 15 }, 500, 0);
        d.native({ dispForesightEvent: 15 }, 900, 0);
        assert.strictEqual(d.shown, null);
        handlers.displayForesight({ dispForesightEvent: 12 });
        assert(d.track);
        hub.sampleTimes.speedKmh = Date.now() - 2000;
        handlers.displayForesight({ dispForesightEvent: 15 });
        assert.strictEqual(d.track, null);
        service.stop();
        hub.sampleTimes.speedKmh = Date.now();
        handlers.RecognitionTrafficLightCamera(obj);
        assert.strictEqual(d.track, null);
    });
    await test('Optional layers reuse pixels until reconnect, then yield to calls and lock', () => {
        const uploads = {};
        class Client extends require('events') {
            constructor() { super(); this.next = 1; }
            connect() { this.emit('ready'); }
            image(opts) { assert.strictEqual(opts.contend, false); return this.next++; }
            pixels(ref) { uploads[ref] = (uploads[ref] || 0) + 1; }
            set() {}
            drop() {}
            host() {}
            unhost() {}
            close() {}
        }
        const r = new OverlayRenderer({ ClusterRender: Client, allowPanel: true });
        r.connect();
        const t = { stage: 'D', speedKmh: 0 };
        const model = { units: METRIC_PRESET, telemetry: t, profile: { vehicleType: 'ice' }, light: 'green' };
        const s = settings({ infoEnabled: true, lightEnabled: true }).values;
        const render = () => r.render(model, s, 20000);
        render();
        const refs = ['info', 'lightCluster', 'lightHud'].map(k => r.layers[k].ref);
        render();
        refs.forEach(ref => assert.strictEqual(uploads[ref], 1));
        r.cr.emit('disconnected');
        r.cr.emit('ready');
        render();
        refs.forEach(ref => assert.strictEqual(uploads[ref], 2));
        t.callActive = t.callRinging = t.callHoldActive = true;
        render();
        assert(!r.layers.info && !r.layers.lightCluster && !r.layers.lightHud);
        t.callActive = t.callRinging = t.callHoldActive = false;
        render();
        assert(r.layers.lightCluster && r.layers.info && r.layers.lightHud);
        model.locked = true;
        render();
        assert(!r.layers.info && !r.layers.lightCluster && !r.layers.lightHud);
        r.close();
    });
};

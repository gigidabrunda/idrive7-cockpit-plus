'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { GreenLight } = require('../apps/id7_cockpit_plus/green_light');
const { drawDiagnostics } = require('../apps/id7_cockpit_plus/kafas_diagnostics');

async function fixture(dir) {
    const handlers = {}, availability = {}, proxies = [];
    const values = { lightEnabled: true, lightProfile: 'auto', lightDuration: 4 };
    const hub = { live: { stage: 'D', speedKmh: 0 }, sampleTimes: { speedKmh: Date.now() } };
    const ctx = {
        settings: { get: k => values[k], set: (k, v) => { values[k] = v; } },
        dataDir: dir, log: { warn() {} },
        signals: {
            proxy: async name => { proxies.push(name); return { name, shutdown() {} }; },
            on: async (p, field, cb) => { handlers[field] = cb; },
            onAvailable: async (p, cb) => { availability[p.name.split('.').pop()] = cb; },
        },
    };
    const service = new GreenLight(ctx, hub);
    service.update(Date.now());
    await new Promise(resolve => setImmediate(resolve));
    const diag = service.diagnostics;
    const camera = (code, extra) => Object.assign({ trafficLightID: 7, trafficLightColor: { value: code },
        trafficLightPositionX: 16, trafficLightPositionY: -1, trafficLightArrow: 0, qualityRecognitionTrafficLight: 80 }, extra);
    function send(t, code, extra) {
        const d = service.detector, v = camera(code, extra), raw = d.decode('camera', v);
        hub.sampleTimes.speedKmh = t;
        diag.receive('camera', t, raw, d.camera(v, t, 0, raw) || null);
    }
    return { service, diag, hub, values, handlers, availability, proxies, camera, send };
}
module.exports = async function run(test) {
    await test('KAFAS availability is independent of receipt, stale data and disabled callbacks', async () => {
        const { service, diag, hub, handlers, availability, proxies, camera } = await fixture();
        const cam = diag.sources.camera;
        availability.TrafficLightRecognitionFrontCameraLegacy(true);
        assert.strictEqual(cam.status, 'Connected');
        assert.strictEqual(cam.count, 0);
        hub.live.stage = 'P';
        handlers.RecognitionTrafficLightCamera(camera(0));
        assert.strictEqual(cam.last.code, 0);
        assert.strictEqual(cam.last.result, 'Drive required');
        hub.live.stage = 'D';
        handlers.displayForesight({ dispForesightEvent: 'AMPEL_ROT' });
        assert.strictEqual(diag.sources.native.last.code, 12);
        assert.strictEqual(cam.count, 1);
        const rows = {};
        drawDiagnostics(diag, Date.now() + 2000, (key, label, v) => { rows[key] = v; }, x => x);
        assert(rows.KAFAS_CAM.includes('Stale'));
        assert.strictEqual(rows.KAFAS_STATE, '--');
        availability.TrafficLightRecognitionFrontCameraLegacy(false);
        assert.strictEqual(cam.status, 'Unavailable');
        service.stop();
        handlers.RecognitionTrafficLightCamera(camera(3));
        assert.strictEqual(cam.count, 1);
        assert.strictEqual(proxies.length, 2);
        diag.toggle(Date.now());
        assert(!diag.recording);
    });
    await test('KAFAS tracks raw changes per ID before learning, counts objects and explains rejections', async () => {
        const { service, diag, send } = await fixture();
        service.detector.tick(0, 9);
        send(100, 1); send(200, 2, { trafficLightID: 8 });
        assert.strictEqual(diag.transitions.length, 0);
        assert.strictEqual(diag.snapshot(300).objects, 2);
        assert.strictEqual(diag.sources.camera.rejected.result, 'Multiple objects');
        send(300, 1, { trafficLightArrow: 3 });
        assert.strictEqual(diag.sources.camera.rejected.result, 'Arrow or unknown direction');
        send(400, 1, { trafficLightPositionY: null });
        assert.strictEqual(diag.sources.camera.rejected.result, 'Missing or off-axis position');
        send(2000, 3);
        assert.strictEqual(diag.transitions.length, 0);
        for (let i = 1; i <= 12; i++) send(2000 + i * 10, i % 2 ? 1 : 3);
        assert.strictEqual(diag.transitions.length, 10);
        assert.strictEqual(diag.transitions[0].at, 2120);
        assert.strictEqual(diag.transitions[9].at, 2030);
        assert.strictEqual(diag.snapshot(5000).objects, 0);
        assert.strictEqual(service.detector.shown, null);
    });
    await test('KAFAS reports the actual Auto vote lead, learned codes and confirmed green', async () => {
        const { diag, service, send } = await fixture();
        service.detector.tick(0, 12);
        for (const start of [100, 10100]) {
            for (let i = 0; i <= 4000; i += 400) send(start + i, 0);
            send(start + 4400, 2); send(start + 4800, 2);
            service.detector.tick(start + 5000, 5);
            const summary = diag.snapshot(start + 5000);
            assert.strictEqual(summary.lead, start === 100 ? 1 : 2);
            assert.strictEqual(summary.learning, start === 100 ? 'Learning' : 'Learned');
        }
        send(20000, 0); send(20400, 0); send(20800, 2);
        assert.strictEqual(diag.snapshot(20800).confirmed, false);
        send(21200, 2);
        const summary = diag.snapshot(21200);
        assert.strictEqual(summary.alert, 'green');
        assert.strictEqual(summary.confirmed, true);
        assert.strictEqual(summary.codes.red, 0);
        assert.strictEqual(summary.codes.green, 2);
        assert.strictEqual(summary.transitions[0].fromColour, 'red');
        assert.strictEqual(summary.transitions[0].toColour, 'green');
    });
    await test('KAFAS QR freezes only selected fields and distinguishes candidate codes', async () => {
        const { summarize } = require('../apps/id7_cockpit_plus/kafas_report');
        const { diag, service } = await fixture();
        const summary = diag.snapshot(100);
        summary.votes = [{ codes: { red: 0, green: 2 }, count: 1 }];
        summary.lead = 1;
        const frames = [0, 0, 2].map(code => ({ source: 'camera', code, image: 'private', id: 7 }));
        const r = summarize('recording', { summary, frames, dropped: 0 });
        summary.sources.camera.count++;
        assert(r.text.includes('Candidate R/Y/G 0/--/2'));
        assert(!r.text.includes('private'));
        assert(r.camera.endsWith(' / 0'));
        assert.strictEqual(r.observed, '0 x2   2 x1');
        service.stop();
    });

    await test('KAFAS report handles missing, broken and oversized recordings', async () => {
        const { readReport } = require('../apps/id7_cockpit_plus/kafas_report');
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kafas-report-'));
        const file = path.join(dir, 'kafas-recording.json');
        try {
            await assert.rejects(readReport(dir, 'recording'), { code: 'ENOENT' });
            fs.writeFileSync(file, '{');
            await assert.rejects(readReport(dir, 'recording'), SyntaxError);
            fs.writeFileSync(file, JSON.stringify({ schema: 1, frames: Array(6001).fill({}) }));
            await assert.rejects(readReport(dir, 'recording'), /Invalid recording/);
            fs.truncateSync(file, 4194305);
            await assert.rejects(readReport(dir, 'recording'), /Invalid report size/);
        } finally {
            if (fs.existsSync(file)) fs.unlinkSync(file);
            fs.rmdirSync(dir);
        }
    });

    await test('KAFAS bounded recording, concurrent exports, timeout, shutdown and local write failure', async () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kafas-'));
        try {
            const { diag, service, send } = await fixture(dir);
            const read = name => JSON.parse(fs.readFileSync(path.join(dir, 'kafas-' + name + '.json'), 'utf8'));
            diag.toggle(0);
            for (let t = 1; t <= 6002; t++) send(t, 1, { latitude: 51, image: 'private bytes' });
            const snapshot = diag.save(6100);
            diag.expire(600000);
            assert(await snapshot);
            await diag.writing;
            const report = read('recording');
            assert.strictEqual(report.frames.length, 6000);
            assert.strictEqual(report.dropped, 2);
            assert.strictEqual(report.frames[0].at, 3);
            assert.strictEqual(report.frames[5999].at, 6002);
            assert(!JSON.stringify(report).includes('latitude') && !JSON.stringify(report).includes('private bytes'));
            assert(read('diagnostics').summary.recording);
            assert(!report.summary.recording);
            diag.toggle(700000);
            send(700100, 2);
            service.stop();
            await diag.writing;
            assert.strictEqual(read('recording').frames.length, 1);
            diag.ctx.dataDir = path.join(dir, 'missing');
            assert.strictEqual(await diag.save(800000), false);
            assert.strictEqual(diag.fileStatus, 'Export failed');
        } finally { fs.rmSync(dir, { recursive: true, force: true }); }
    });
};

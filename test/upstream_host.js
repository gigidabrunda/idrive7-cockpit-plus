'use strict';

// Run with the unmodified idrive-apps native/cluster-render/build/host/host_service.
const assert = require('assert');
const { spawn } = require('child_process');
const { once } = require('events');
const fs = require('fs');
const path = require('path');
const { setTimeout: delay } = require('timers/promises');
const { OverlayRenderer } = require('../dist/id7_cockpit_plus/source/javascript/overlay_renderer');
const { ClusterRender } = require('../dist/id7_cockpit_plus/source/javascript/cluster_render_client');
const { METRIC_PRESET } = require('../dist/id7_cockpit_plus/source/javascript/units');

const dir = fs.mkdtempSync('/tmp/cockpit-host-');
const socketPath = path.join(dir, 'render.sock');
const wazeStatusPath = path.join(dir, 'status.json');
const renderer = new OverlayRenderer({ socketPath, wazeStatusPath, allowPanel: true });
const other = new ClusterRender('other-map-host', socketPath);
const server = spawn(process.argv[2], [socketPath], { stdio: ['pipe', 'pipe', 'inherit'] });
const model = { units: METRIC_PRESET, profile: { vehicleType: 'ice' }, telemetry: { speedKmh: 62 }, efficiency: {} };
const settings = { enabled: true, mapHostMode: 'fullview_dials' };
let now = 1000;
function draw() {
    renderer.render(model, settings, now += 600);
    return renderer.lastSummary;
}

async function until(description, check) {
    const deadline = Date.now() + 5000;
    while (!check()) {
        assert.deepStrictEqual(renderer.refused, []);
        if (Date.now() > deadline) throw Error('Timeout waiting for ' + description);
        await delay(10);
    }
}

async function run() {
    await once(server.stdout, 'data');
    renderer.connect();
    await once(renderer.cr, 'ready');
    let host;
    renderer.cr.on('host', (target, ev) => { if (target === 'map') host = ev; });
    draw();
    await until('our layout', () => renderer.isMapHostedLive() && host && host.layout === 'id7_cockpit_plus/fullview');
    assert.strictEqual(host.into, 'panel');
    assert.deepStrictEqual([host.x, host.y, host.w, host.h], [144, 0, 1632, 720]);
    assert.strictEqual(draw().showClusterSpeed, false, 'the service grants hosts even without a video producer');
    fs.writeFileSync(wazeStatusPath, JSON.stringify({ state: 'showing', target: 'panel', hosted: 1 }));
    assert.strictEqual(draw().showClusterSpeed, true);
    // No draw or speed callback between status loss and GPU layer removal.
    fs.unlinkSync(wazeStatusPath);
    await until('automatic speed hidden', () => !renderer._speedGpu.visible);
    assert.strictEqual(renderer.lastSummary.showClusterSpeed, false);
    fs.writeFileSync(wazeStatusPath, JSON.stringify({ state: 'showing', target: 'panel', hosted: 1 }));
    assert.strictEqual(draw().showClusterSpeed, true);
    assert.strictEqual(renderer.mapCr.layers.size, 1);
    assert.strictEqual(renderer.mapCr.layers.get(renderer._maskRef).kind, 'effect');
    assert(renderer.cr.layers.size > 1, 'widgets must be present for the stacking regression');

    const { KafasDiagnostics } = require('../dist/id7_cockpit_plus/source/javascript/kafas_diagnostics');
    const diag = new KafasDiagnostics({ settings: {} }, {});
    diag.start({});
    const map = renderer.mapCr, mask = renderer._maskRef;
    Object.assign(settings, { lightEnabled: true, lightClusterShow: true, lightHudShow: true, infoEnabled: true });
    model.light = 'green';
    model.lightGo = true;
    draw();
    const shown = key => renderer.layers[key] && renderer.layers[key].lightState === 'shown';
    await until('both light layers', () => shown('lightCluster') && shown('lightHud'));
    diag.rendered(renderer, model, now);
    assert(diag.output.fullViewOverlay && diag.output.hud && diag.output.hosted);
    assert.strictEqual(diag.renderAt, now);
    assert.strictEqual(renderer.mapCr, map);
    assert.strictEqual(renderer._maskRef, mask);
    assert(renderer._speedGpu.visible);
    assert.strictEqual(renderer.cr.layers.get(renderer.layers.lightCluster.ref).opts.z, 14);
    assert.strictEqual(map.layers.get(mask).opts.z, -1000);

    // An overlay between the mask and widgets used to push video ABOVE the mask.
    other.on('refused', (op, ref, reason) => { throw Error(op + ' ' + ref + ' ' + reason); });
    other.connect();
    await once(other, 'ready');
    const rect = { target: 'panel', x: 200, y: 5, w: 1600, h: 650 };
    const ref = other.effect({ ...rect, klass: 'overlay', z: 0,
        fs: '#version 100\nvoid main(){gl_FragColor=vec4(0.0);}' });
    other.host('panel', { ...rect, target: 'map' });
    await until('higher host', () => renderer.hostingState === 'waiting' && host.x === rect.x);
    assert.strictEqual(draw().showClusterSpeed, false);
    assert.strictEqual(renderer.bezelMaskMode, 'off');
    assert.strictEqual(renderer._speedGpu.visible, false);
    other.set(ref, { klass: 'content' });
    await until('FullView regained over lower host', () => renderer.isMapHostedLive() && host.layout === 'id7_cockpit_plus/fullview');
    assert.strictEqual(draw().showClusterSpeed, true);
    assert.strictEqual(renderer.bezelMaskMode, 'dials');
    other.close();

    // Lose only the hosting socket. Widget imagery must never grant a host.
    const old = renderer.mapCr;
    old.sock.destroy();
    await until('mask disconnect', () => !renderer.mapCr);
    assert.strictEqual(draw().showClusterSpeed, false);
    assert.notStrictEqual(renderer.mapCr, old);
    assert(shown('lightCluster'));
    await until('fresh mask and host', () => renderer.isMapHostedLive());
    assert.strictEqual(draw().showClusterSpeed, true);
    settings.mapHostMode = 'native';
    assert.strictEqual(draw().showClusterSpeed, false);
    await until('release', () => !host.into);
    assert(shown('lightCluster') && shown('lightHud'));
    model.light = null;
    model.lightGo = false;
    draw();
    assert(!renderer.layers.lightCluster && !renderer.layers.lightHud.visible);
    diag.rendered(renderer, model, now);
    assert(!diag.output.fullViewOverlay && !diag.output.hud && !diag.output.cluster);
    assert.deepStrictEqual(renderer.refused, []);
    console.log('PASS upstream FullView host, arbitration, reconnect and release');
}

const timer = setTimeout(() => { throw Error('Upstream host test timed out'); }, 30000);
process.on('exit', () => {
    server.kill();
    fs.rmSync(dir, { force: true, recursive: true });
});
run().catch(err => { console.error(err); process.exitCode = 1; }).finally(() => {
    clearTimeout(timer);
    other.close();
    renderer.close();
    server.kill();
});

'use strict';

// Run after building the app. Pass upstream native/cluster-render/build/host/host_service.
const assert = require('assert');
const { spawn } = require('child_process');
const fs = require('fs');
const { OverlayRenderer } = require('../dist/id7_cockpit_plus/source/javascript/overlay_renderer');
const dir = fs.mkdtempSync('/tmp/cockpit-host-');
const socketPath = dir + '/render.sock';
const server = spawn(process.argv[2], [socketPath], { stdio: ['pipe', 'pipe', 'inherit'] });
const renderer = new OverlayRenderer({ socketPath, allowPanel: true });
const timer = setTimeout(() => { throw Error('No FullView response from renderer'); }, 5000);
process.on('exit', () => {
    renderer.close();
    server.kill();
    fs.rmSync(dir, { force: true, recursive: true });
});
server.stdout.once('data', () => {
    renderer.connect();
    const cr = renderer.cr;
    let hosted = false;
    cr.on('refused', (op, ref, reason) => { throw Error(op + ' ' + ref + ' ' + reason); });
    cr.on('ready', () => renderer._syncMapHost('fullview_dials', 'standard', false, true));
    cr.on('host', (target, event) => {
        if (target !== 'map') return;
        if (event.into) {
            assert.strictEqual(event.into, 'panel');
            assert.strictEqual(event.layout, 'id7_cockpit_plus/fullview');
            assert.deepStrictEqual([event.x, event.y, event.w, event.h], [144, 0, 1632, 720]);
            hosted = true;
            renderer._syncMapHost('native', 'standard', false, false);
        } else if (hosted) {
            clearTimeout(timer);
            console.log('PASS upstream FullView host and release');
            renderer.close();
            server.kill();
        }
    });
});

'use strict';

// Stage only the paths available to a public MGU Store branch build.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { verifyPackage } = require('../release/build_catalog');
const entry = require('../mgu-repo.json').components[0];
const root = path.resolve(__dirname, '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cockpit-branch-'));
try {
    const spec = require(path.join(root, entry.path, 'app.json'));
    const fill = value => value.replace(/\{(id|version)\}/g, (_, key) => spec[key]);
    for (const rel of [entry.path, ...entry.build.shared]) {
        fs.cpSync(path.join(root, rel), path.join(tmp, rel), { recursive: true });
    }
    execFileSync('python3', [entry.build.python, ...entry.build.args.map(fill)], {
        cwd: tmp, env: { PATH: process.env.PATH, MGU_OUT: path.join(tmp, 'out') }
    });
    const artifact = path.join(tmp, fill(entry.build.output));
    assert.strictEqual(path.basename(artifact), spec.id + '@' + spec.version + '.tgz');
    verifyPackage(path.join(tmp, 'dist', spec.id), artifact, spec, true);
    const catalog = path.join(tmp, 'missing-camera.json');
    fs.writeFileSync(catalog, JSON.stringify({ interfaces: { unrelated: {} } }));
    assert.throws(() => execFileSync('python3', [entry.build.python, ...entry.build.args.map(fill)], {
        cwd: tmp, stdio: 'pipe', env: { PATH: process.env.PATH, MGU_SOMEIP_CATALOG: catalog }
    }), /Unit catalog cannot provide Green Light Alert interface/);
    console.log('PASS MGU Store branch build', path.basename(artifact));
} finally {
    fs.rmSync(tmp, { recursive: true, force: true });
}

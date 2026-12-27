'use strict';

// Verify what a user installs, including the vendored client inside the archive.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { readTarEntries } = require('../release/build_catalog');
const { components } = require('../dist/catalog.json');
const native = path.resolve(process.argv[2], 'native');
const [app] = components;
assert.deepStrictEqual(components.map(c => c.id), ['id7_cockpit_plus']);
const expected = {};
for (const tool of ['cluster-render', 'waze-on-cluster']) {
    const spec = require(path.join(native, tool, 'component.json'));
    expected[spec.id] = spec.version;
}
assert.deepStrictEqual(app.requires, expected);
const files = readTarEntries(path.join(__dirname, '../dist', app.artifact.name));
const client = fs.readFileSync(path.join(native, 'cluster-render/js/cluster_render_client.js'));
assert(client.equals(files.get('package/javascript/cluster_render_client.js')), 'packaged client differs from upstream');
const layouts = require(path.join(native, 'waze-on-cluster/patch/layouts.js'));
const parsed = layouts.parseFile(app.id, files.get('package/cluster-map-layouts.json').toString());
assert.deepStrictEqual(parsed.refusals, []);
const compiled = layouts.compile({ [app.id]: { declared: parsed.layouts } });
assert.deepStrictEqual(compiled.refusals, []);
assert.deepStrictEqual(compiled.lines, ['layout id7_cockpit_plus/fullview 1632 720 560 500 536 110']);
console.log('PASS official dependencies, packaged client and FullView layout');

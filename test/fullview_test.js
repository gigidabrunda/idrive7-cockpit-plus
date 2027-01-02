#!/usr/bin/env node
'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const childProcess = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const { readTarEntries } = require(path.join(ROOT, 'release', 'build_catalog.js'));
const { EventEmitter } = require('events');

function mkTempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'cockpit-fv-test-'));
}

function testAppRequiresAndSchema2Catalog() {
  const appJson = JSON.parse(fs.readFileSync(path.join(ROOT, 'apps', 'id7_cockpit_plus', 'app.json'), 'utf8'));
  assert.strictEqual(appJson.requires['cluster-render'], '0.11.17');
  assert.strictEqual(appJson.requires['waze-on-cluster'], '0.21.17');
  assert.strictEqual(appJson.requires['cockpit-fullview'], undefined);

  const dryRes = childProcess.execFileSync(
    process.execPath,
    [path.join(ROOT, 'release', 'build_catalog.js'), '--repo', 'gigidabrunda/idrive7-cockpit-plus', '--dry-run'],
    { cwd: ROOT, encoding: 'utf8' }
  );
  assert.ok(dryRes.includes('Schema 2 catalog.json'));

  const catalog = JSON.parse(fs.readFileSync(path.join(ROOT, 'dist', 'catalog.json'), 'utf8'));
  assert.strictEqual(catalog.schema, 2);
  assert.ok(Array.isArray(catalog.components), 'Schema 2 catalog components must be an array');
  assert.strictEqual(catalog.components.length, 1);

  const appEntry = catalog.components.find((c) => c.id === 'id7_cockpit_plus');
  assert.ok(appEntry && appEntry.kind === 'app' && appEntry.artifact && appEntry.artifact.sha256);
  assert.ok(appEntry.texts && appEntry.texts['zh-CN'] && appEntry.texts['zh-CN'].title, 'app catalog entry must include zh-CN texts');
  assert.ok(appEntry.texts && appEntry.texts['zh-TW'] && appEntry.texts['zh-TW'].title, 'app catalog entry must include zh-TW texts');

  const mguStoreMeta = JSON.parse(fs.readFileSync(path.join(ROOT, 'dist', 'mgu-store.json'), 'utf8'));
  assert.ok(mguStoreMeta.apps && mguStoreMeta.apps.id7_cockpit_plus);
}

function fullviewHarness() {
  const builtJsDir = path.join(ROOT, 'dist', 'id7_cockpit_plus', 'source', 'javascript');
  assert.ok(fs.existsSync(path.join(builtJsDir, 'overlay_renderer.js')), 'run build.py --stub-sdk before fullview_test.js');
  const { OverlayRenderer } = require(path.join(builtJsDir, 'overlay_renderer.js'));
  const { resolveUnits } = require(path.join(builtJsDir, 'units.js'));

  const calls = { hosts: [], unhosts: [], effects: [], sets: [], uniforms: [] };
  class StubCR extends EventEmitter {
    constructor() { super(); this._next = 1; this.targets = 'map:1088x480,panel:1920x720,hud:800x480'; this.hostLayers = true; this.hostLayout = true; this.renderState = true; }
    connect() { this.emit('ready'); }
    close() {}
    image() { return this._next++; }
    drop(ref) { calls.effects = calls.effects.filter(e => e.ref !== ref); }
    effect(opts) { const ref = this._next++; calls.effects.push(Object.assign({ ref }, opts)); return ref; }
    pixels() { return true; }
    set(ref, opts) { calls.sets.push({ ref, opts }); }
    uniform(ref, name, values) { calls.uniforms.push({ ref, name, values }); }
    host(into, opts) { calls.hosts.push({ into, opts }); }
    unhost(target) { calls.unhosts.push(target); }
  }

  const tmp = mkTempDir();
  const wazeStatusPath = path.join(tmp, 'status.json');
  const r = new OverlayRenderer({ ClusterRender: StubCR, allowPanel: true, wazeStatusPath });
  r.connect();
  const units = resolveUnits({ unitSystem: 'metric' }, {});
  const profile = { kind: 'ice', isPhev: false, isCold: false };
  const model = { units, profile, telemetry: { speedKmh: 62, gear: 3 }, efficiency: {} };

  function close() {
    r.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
  return { r, calls, model, wazeStatusPath, close };
}

function testFullViewRetry() {
  const { r, model, close } = fullviewHarness();
  const draw = (time, mapHostMode = 'fullview_dials') => {
    r.render(model, { mapHostMode }, time);
    return r.lastSummary;
  };
  try {
    draw(1000);
    const first = r.mapCr;
    first.emit('layer', r._maskRef, 'shown');
    first.emit('refused', 'host', 0, 'busy');
    assert.strictEqual(draw(1100).fullviewRetrying, true);
    assert.strictEqual(r.lastSummary.fullviewUnsupported, false);
    assert.strictEqual(r.mapCr, null);
    draw(2000);
    const second = r.mapCr;
    assert(second && second !== first);
    second.emit('layer', r._maskRef, 'error', 'mask rejected');
    assert.strictEqual(draw(3100).fullviewRetrying, true);
    assert.strictEqual(r.mapCr, null, 'back off repeated failures');
    assert.strictEqual(draw(3200, 'center_panel').fullviewRetrying, false);
    draw(3300);
    const third = r.mapCr;
    assert(third && third !== second);
    first.emit('refused', 'host', 0, 'late');
    third.emit('layer', r._maskRef, 'shown');
    third.emit('hosting', 'map', { state: 'live' });
    assert.strictEqual(draw(3400).fullviewRetrying, false);
    assert(r.isMapHostedLive());
    third.emit('refused', 'host', 0, 'busy');
    assert.strictEqual(draw(3500).fullviewRetrying, true);
    assert.strictEqual(draw(4400).fullviewRetrying, true);
    assert(r.mapCr);
    r.mapCr.emit('layer', r._maskRef, 'shown');
    r.mapCr.emit('hosting', 'map', { state: 'live' });
    assert.strictEqual(draw(4500).fullviewRetrying, false);
  } finally { close(); }
}

function testLightDuringRecovery() {
  const { r, model, close } = fullviewHarness();
  const settings = { mapHostMode: 'fullview_dials', lightEnabled: true, lightClusterShow: true, lightHudShow: true };
  model.light = 'green';
  model.lightGo = true;
  let t = 2000;
  try {
    for (const delay of [1000, 2000, 4000, 8000, 16000, 30000, 30000]) {
      r.render(model, settings, t);
      r.mapCr.emit('layer', r._maskRef, 'error', 'refused');
      assert.strictEqual(r._retryHostAt, t + delay);
      t += delay;
      r.render(model, settings, t - 1);
      assert(!r.mapCr && r.layers.lightCluster.visible && r.layers.lightHud.visible);
    }
    r.render(model, { ...settings, mapHostMode: 'native' }, t);
    assert.strictEqual(r._hostRetryDelay, 1000);
    assert(r.layers.lightCluster.visible);
    r.render(model, settings, t + 1);
    assert(r.mapCr && r.layers.lightCluster.visible);
  } finally { close(); }
}

function testStatusLoss() {
  const { r, model, wazeStatusPath, close } = fullviewHarness();
  const show = () => fs.writeFileSync(wazeStatusPath, JSON.stringify({ state: 'showing', target: 'panel', hosted: 1 }));
  try {
    r.render(model, {}, 1000);
    r.mapCr.emit('layer', r._maskRef, 'shown');
    r.mapCr.emit('hosting', 'map', { state: 'live' });
    show();
    r.render(model, {}, 1001);
    assert(r.lastSummary.showClusterSpeed);
    fs.unlinkSync(wazeStatusPath);
    r.render(model, {}, 1002);
    assert.strictEqual(r.lastSummary.showClusterSpeed, false);
    show();
    r.render(model, {}, 1003);
    fs.writeFileSync(wazeStatusPath, '{"state":"idle"}');
    assert.strictEqual(r.renderSpeedFast(85, model.units, {}), false);
    assert.strictEqual(r.layers.speed.visible, false);
    assert.strictEqual(r.lastSummary.showClusterSpeed, false);
    r.render(model, { clusterSpeedOverlay: 'on' }, 1004);
    assert.strictEqual(r.renderSpeedFast(85, model.units, { clusterSpeedOverlay: 'on' }), true);
  } finally { close(); }
}

function testFullViewOwnershipAndSpeed() {
  const { r, calls, model, wazeStatusPath, close } = fullviewHarness();
  const currentFeather = () => calls.uniforms[calls.uniforms.length - 1].values[0];
  let now = 1000;
  const draw = (settings = {}) => {
    r.render(model, settings, now += 600);
    return r.lastSummary.showClusterSpeed;
  };
  try {
    assert.strictEqual(draw(), false);
    const owner = r.mapCr;
    assert.strictEqual(currentFeather(), 0);
    owner.emit('layer', r._maskRef, 'shown');
    owner.emit('hosting', 'map', { state: 'live' });
    assert.strictEqual(draw(), false, 'no producer status');
    assert.strictEqual(draw({ clusterSpeedOverlay: 'on' }), true);
    for (const status of [
      '{', null, { state: 'showing', target: 'map', hosted: 1 },
      { state: 'showing', target: 'panel' }, { state: 'showing', target: 'panel', hosted: 0 },
      { state: 'showing', target: 'panel', hosted: '0' },
      { state: 'idle', target: 'panel', hosted: 1 }, { state: 'frozen', target: 'panel', hosted: 1 }
    ]) {
      fs.writeFileSync(wazeStatusPath, typeof status === 'string' ? status : JSON.stringify(status));
      assert.strictEqual(draw(), false, JSON.stringify(status));
    }
    fs.writeFileSync(wazeStatusPath, JSON.stringify({ state: 'showing', target: 'panel', hosted: 1 }));
    assert.strictEqual(draw(), true);
    fs.unlinkSync(wazeStatusPath);
    assert.strictEqual(draw(), false, 'producer disappeared');
    fs.writeFileSync(wazeStatusPath, JSON.stringify({ state: 'showing', target: 'panel', hosted: 1 }));
    assert.strictEqual(draw(), true);

    owner.emit('hosting', 'map', { state: 'waiting', reason: 'another host' });
    r.cr.emit('host', 'map', { into: 'panel' }); // broadcast can refer to another app
    assert.strictEqual(currentFeather(), 0);
    assert.strictEqual(r.layers.speed.visible, false);
    assert.strictEqual(r.renderSpeedFast(70, model.units, {}), false);
    assert.strictEqual(draw({ mapBezelFeather: 'wide' }), false);
    assert.strictEqual(currentFeather(), 0);
    assert.strictEqual(calls.hosts.length, 1);
    owner.emit('hosting', 'map', { state: 'live' });
    assert.strictEqual(currentFeather(), 84);
    assert.strictEqual(draw(), true);
    owner.emit('layer', r._maskRef, 'suspended');
    owner.emit('hosting', 'map', { state: 'live' });
    assert.strictEqual(currentFeather(), 0);
    assert.strictEqual(draw(), false);
    owner.emit('layer', r._maskRef, 'shown');
    assert.strictEqual(calls.hosts.length, 2);
    owner.emit('hosting', 'map', { state: 'live' });
    assert.strictEqual(draw(), true);
    owner.emit('disconnected');
    assert.strictEqual(draw(), false);
    assert.notStrictEqual(owner, r.mapCr);
    owner.emit('layer', r._maskRef, 'shown');
    owner.emit('hosting', 'map', { state: 'live' });
    assert.strictEqual(draw(), false, 'ignore late events even when ref numbers repeat');
    assert.strictEqual(calls.hosts.length, 2);
  } finally {
    close();
  }
}

function testOverlayRendererFullviewMapHost() {
  const { r, calls, model, wazeStatusPath, close } = fullviewHarness();
  const { resolveUnits, decodeCarUnits } = require('../dist/id7_cockpit_plus/source/javascript/units');
  fs.writeFileSync(wazeStatusPath, JSON.stringify({ state: 'showing', target: 'panel', hosted: 1 }));
  // 1a. Cold-boot guard: before hosting state reports 'live', auto redrawn speed stays hidden so OEM speed is not covered
  r.render(model, { enabled: true, clusterSlotMode: 'panel_only', mapHostMode: 'fullview_dials' }, 960);
  assert.strictEqual(r.lastSummary.showClusterSpeed, false, 'cold-boot guard must suppress auto speed before map hosting is live');

  assert.strictEqual(calls.hosts.length, 0);
  r.mapCr.emit('layer', calls.effects[0].ref, 'shown');
  r.mapCr.emit('hosting', 'map', { state: 'live' });
  r.render(model, { enabled: true, clusterSlotMode: 'panel_only', mapHostMode: 'fullview_dials' }, 1000);
  assert.ok(calls.hosts.length >= 1);
  const lastHost = calls.hosts[calls.hosts.length - 1];
  assert.strictEqual(lastHost.into, 'panel');
  assert.deepStrictEqual(lastHost.opts, {
    target: 'map', x: 144, y: 0, w: 1632, h: 720, layout: 'id7_cockpit_plus/fullview'
  });
  assert.strictEqual(r.lastSummary.bezelMaskMode, 'dials');
  assert.strictEqual(r.lastSummary.showClusterSpeed, true, 'speed overlay auto-enables in calibrated fullview_dials mode once map is live');

  r.render(model, { enabled: true, clusterSlotMode: 'panel_only', mapHostMode: 'fullview', mapBezelFeather: 'tight' }, 1040);
  assert.strictEqual(calls.uniforms[calls.uniforms.length - 1].values[0], 36);
  assert.strictEqual(r.lastSummary.hostModeActive, 'fullview_dials');
  assert.strictEqual(r.lastSummary.showClusterSpeed, true);

  r.render(model, { enabled: true, clusterSlotMode: 'panel_only', mapHostMode: 'fullview_dials', mapBezelFeather: 'wide' }, 1080);
  assert.strictEqual(calls.uniforms[calls.uniforms.length - 1].values[0], 84);

  r.render(model, { enabled: true, clusterSlotMode: 'panel_only', mapHostMode: 'fullview_dials', mapBezelFeather: 'custom', mapBezelFeatherCustomPx: 44 }, 1090);
  assert.strictEqual(calls.uniforms[calls.uniforms.length - 1].values[0], 44);

  // 3. Center Small Map ('center_panel' / legacy 'center') unhosts map to native 0x100 (authentic OEM trapezoid cutout)
  // while keeping panel 0x203 active (outer vitals + self-drawn BC right_widget) and NOT auto-enabling redrawn speed!
  const unhostsBeforeCenter = calls.unhosts.length;
  r.render(model, { enabled: true, mapHostMode: 'center_panel', mapBezelFeather: 'custom', mapBezelFeatherCustomPx: 72 }, 1100);
  assert.strictEqual(r.lastSummary.isCenterPanelMode, true);
  assert.strictEqual(r.lastSummary.panelAllowed, true);
  assert.strictEqual(r.lastSummary.hostModeActive, 'native');
  assert.strictEqual(r.lastSummary.bezelMaskMode, 'off');
  assert.ok(calls.unhosts.length > unhostsBeforeCenter && calls.unhosts[calls.unhosts.length - 1] === 'map', 'center_panel must unhost map to native 0x100');
  assert.strictEqual(r.lastSummary.showClusterSpeed, false, 'Center Small Map must use native OEM speed by default (auto)');
  assert.notStrictEqual(r.lastSummary.rightWidgetPage, 'off', 'center_panel keeps Cockpit+ BC right_widget active');

  // 3b. Engine-off in center_panel stays cleanly in native 0x100 + 0x203 right_widget (zero shader standby jump)
  const parkedCenterModel = { units: model.units, profile: model.profile, telemetry: { speedKmh: 0, rpm: 0, stage: null, navRouteActive: true }, efficiency: {} };
  r.render(parkedCenterModel, { enabled: true, mapHostMode: 'center_panel' }, 1130);
  assert.strictEqual(r.lastSummary.panelAllowed, true);
  assert.strictEqual(r.lastSummary.hostModeActive, 'native');
  assert.strictEqual(r.lastSummary.bezelMaskMode, 'off');
  assert.strictEqual(r.lastSummary.showClusterSpeed, false);
  assert.notStrictEqual(r.lastSummary.rightWidgetPage, 'off');

  // 3c. Pure Stock Mode ('native' / legacy 'off') releases panel 0x203 and unhosts to 0x100 in BOTH driving & engine-off
  // so BMW KOMBI4 restores genuine stock 0x100 map + 0x200 right BC card!
  for (const mTest of [model, parkedCenterModel]) {
    r.render(mTest, { enabled: true, clusterSlotMode: 'panel_only', mapHostMode: 'native', clusterSpeedOverlay: 'on' }, 1160);
    assert.strictEqual(r.lastSummary.isPureNativeMode, true);
    assert.strictEqual(r.lastSummary.nativePanelReleased, true);
    assert.strictEqual(r.lastSummary.panelAllowed, false);
    assert.strictEqual(r.lastSummary.hostModeActive, 'native');
    assert.strictEqual(r.lastSummary.bezelMaskMode, 'off');
    assert.strictEqual(r.lastSummary.rightWidgetPage, 'off');
    assert.strictEqual(r.lastSummary.showClusterSpeed, false);
    assert.ok(calls.unhosts.includes('map'), 'Pure Stock Mode must unhost back to 0x100');
    for (const lname of ['corner_left', 'corner_right', 'below_speed', 'right_widget', 'speed']) {
      if (r.layers[lname]) assert.strictEqual(r.layers[lname].visible, false, `${lname} must be hidden in Pure Stock Mode`);
    }
  }

  // 4. Disabled unhost check
  r.render(model, { enabled: false, clusterSlotMode: 'panel_only', mapHostMode: 'native' }, 1200);
  assert.ok(calls.unhosts.length >= 1 && calls.unhosts.every((t) => t === 'map'), 'unhost must follow real ClusterRender.unhost(target) 1-arg signature');
  assert.strictEqual(r.lastSummary.hostModeActive, 'native');

  // 4. Metric unit inference when car reports Celsius temperature without explicit distance enum
  assert.strictEqual(calls.effects.length, 0);
  const partialMetric = decodeCarUnits({ unitOfMeasurementTemperature: 1 });
  assert.strictEqual(partialMetric.tempUnit, 'C');
  assert.strictEqual(partialMetric.distUnit, 'km', 'Celsius-only car signal must infer km distance unit');
  assert.strictEqual(partialMetric.speedUnit, 'kmh', 'Celsius-only car signal must infer km/h speed unit');
  const resolvedPartial = resolveUnits({ unitSystem: 'auto' }, partialMetric);
  assert.strictEqual(resolvedPartial.speedUnit, 'kmh');
  assert.strictEqual(resolvedPartial.distUnit, 'km');
  close();
}

function testClusterWidgetPlateToggles() {
  const builtJsDir = path.join(ROOT, 'dist', 'id7_cockpit_plus', 'source', 'javascript');
  const { OverlayRenderer } = require(path.join(builtJsDir, 'overlay_renderer.js'));
  const { resolveUnits } = require(path.join(builtJsDir, 'units.js'));

  const r = new OverlayRenderer({ allowPanel: true });
  const units = resolveUnits({ unitSystem: 'metric' }, {});
  const profile = { kind: 'ice', isPhev: false, isCold: false };
  // Use real NavTracker.snapshot() shape: `guide` is the provider string ('CAR_PLAY'), `show` is the maneuver object!
  const routeHudNav = {
    routeActive: true,
    turnDistMeters: 180,
    guide: 'CAR_PLAY',
    lanes: { lanes: [{ follow: 'RIGHT', others: [], hi: true, info: 'NONE' }], markers: ['DASHED', 'DASHED'], rec: 0 },
    eta: { text: '14:20', remainSec: 600, remainMeters: 5400 },
    show: { kind: 'turn', dir: 'RIGHT', dist: '180', unit: 'm', road: 'Test Road', src: 'events' }
  };
  const model = {
    units,
    profile,
    telemetry: { speedKmh: 62, gear: 3, stage: 'D', navRouteActive: true, hudNav: routeHudNav },
    efficiency: {}
  };

  function pxAt(cv, x, y) {
    const o = (y * cv.w + x) * 4;
    return [cv.d[o], cv.d[o + 1], cv.d[o + 2], cv.d[o + 3]];
  }
  function countNonZero(cv) {
    let n = 0;
    for (let i = 3; i < cv.d.length; i += 4) if (cv.d[i] > 40) n++;
    return n;
  }

  const defaults = Object.fromEntries(require('../apps/id7_cockpit_plus/app.json').settings.map(s => [s.key, s.default]));
  r.render({ ...model, light: 'green', lightGo: true }, { ...defaults, lightEnabled: true,
    lightClusterShow: true, infoEnabled: true, clusterSpeedOverlay: 'on' }, 1999);
  assert(r.layers.guidance_turn_card.visible && r.layers.info.visible && r.layers.lightCluster.visible);
  for (const name of ['guidance_turn_card', 'info']) {
    const a = r.layers[name].rect, b = r.layers.lightCluster.rect;
    assert(a.y + a.h <= b.y || b.y + b.h <= a.y);
  }

  // 1. Default plate configuration: speed frameless, nav widgets light translucent glass ('glass_light', neutral RGB)
  r.render(model, { enabled: true, mapHostMode: 'fullview_dials', clusterSpeedOverlay: 'on' }, 2000);
  assert.strictEqual(r.layers.guidance_turn_card.visible, true, 'turn card must read maneuver from hn.show when hn.guide is provider string');
  assert.strictEqual(r.layers.guidance_turn_card.rect.y, 18, 'turn card relocated into 5AU top-center pocket');
  assert.strictEqual(r.layers.lane_guidance, undefined, 'cluster lane_guidance layer must be removed (stock OEM cluster lanes used)');
  assert.strictEqual(pxAt(r.layers.speed.cv, 24, 10)[3], 0, 'speed default frameless body sample must be transparent');
  assert.strictEqual(pxAt(r.layers.guidance_turn_card.cv, 6, 10)[3], 0, 'auto_fit turn card outer left margin must stay transparent');
  for (const name of ['guidance_turn_card', 'eta_pill']) {
    const cv = r.layers[name].cv;
    const p = pxAt(cv, Math.round(cv.w / 2), 10);
    assert.ok(p[3] >= 80 && p[3] <= 130, `${name} glass_light plate must be lighter translucent (got alpha=${p[3]})`);
    assert.ok(Math.abs(p[2] - p[0]) <= 14, `${name} glass plate must be neutral charcoal without blue tint (rgb=${p.slice(0, 3).join(',')})`);
  }

  // 2. Test deep 'glass', frosted 'glass_frost', 'outline_only', and frameless 'none' plate styles
  r.render(model, {
    enabled: true,
    mapHostMode: 'fullview_dials',
    clusterSpeedOverlay: 'on',
    speedPlate: 'glass',
    turnCardPlate: 'glass_frost',
    etaPillPlate: 'outline_only'
  }, 2100);
  const spGlass = pxAt(r.layers.speed.cv, 24, 10);
  assert.ok(spGlass[3] >= 160 && Math.abs(spGlass[2] - spGlass[0]) <= 14, 'speed glass plate must render cleanly with neutral deep fill');
  const tcFrost = pxAt(r.layers.guidance_turn_card.cv, Math.round(r.layers.guidance_turn_card.cv.w / 2), 10);
  assert.ok(tcFrost[3] >= 105 && tcFrost[3] <= 165 && tcFrost[0] >= 20, `turnCardPlate=glass_frost must render smoky lighter plate (got rgba=${tcFrost.join(',')})`);
  const epOutline = pxAt(r.layers.eta_pill.cv, 40, 10);
  assert.ok(epOutline[3] <= 28, `etaPillPlate=outline_only interior must stay nearly transparent (got alpha=${epOutline[3]})`);
  assert.ok(countNonZero(r.layers.eta_pill.cv) > 200, 'etaPillPlate=outline_only must still render outline/glyphs');

  r.render(model, {
    enabled: true,
    mapHostMode: 'fullview_dials',
    clusterSpeedOverlay: 'on',
    speedPlate: 'none',
    turnCardPlate: 'none',
    etaPillPlate: 'none'
  }, 2200);
  for (const name of ['guidance_turn_card', 'eta_pill']) {
    const cv = r.layers[name].cv;
    assert.strictEqual(pxAt(cv, Math.round(cv.w / 2), 10)[3], 0, `${name} frameless background sample must be transparent`);
    assert.ok(countNonZero(cv) > 200, `${name} frameless mode must still render foreground glyphs`);
  }

  // 3. When hn.show is null (even though hn.guide === 'CAR_PLAY'), turn card MUST stay hidden instead of drawing placeholder '-- / Ahead'
  const noManeuverModel = Object.assign({}, model, {
    telemetry: Object.assign({}, model.telemetry, {
      hudNav: Object.assign({}, routeHudNav, { show: null })
    })
  });
  r.render(noManeuverModel, { enabled: true, clusterSlotMode: 'panel_only', turnCardTriggerM: 'always' }, 6000);
  assert.strictEqual(r.layers.guidance_turn_card.visible, false, 'turn card must hide cleanly when hn.show is null');
  r.close();
}

function testSimplifiedChineseLocaleAndPackage() {
  // After testAppRequiresAndSchema2Catalog ran build_catalog.js (default --language en with full multi-lang RHMI),
  // inspect the built package tarball & staged files for genuine en / zh-CN / zh-TW multi-language support.
  const appSpec = JSON.parse(fs.readFileSync(path.join(ROOT, 'apps', 'id7_cockpit_plus', 'app.json'), 'utf8'));
  const builtLocalePath = path.join(ROOT, 'dist', 'id7_cockpit_plus', 'source', 'javascript', 'kit', 'locale.json');
  assert.ok(fs.existsSync(builtLocalePath), 'release build must emit kit/locale.json');
  const builtLocale = JSON.parse(fs.readFileSync(builtLocalePath, 'utf8'));
  assert.strictEqual(builtLocale.language, 'en');

  const appTgz = path.join(ROOT, 'dist', `id7_cockpit_plus@${appSpec.version}.tgz`);
  const entries = readTarEntries(appTgz);
  const pkgJson = JSON.parse(entries.get('package/package.json').toString('utf8'));
  assert.strictEqual(pkgJson.version, appSpec.version, 'release package must preserve clean SemVer');
  assert.ok(entries.has('package/javascript/kit/locales/zh-CN.json'), 'package must bundle runtime zh-CN locale');
  assert.ok(entries.has('package/javascript/kit/locales/zh-TW.json'), 'package must bundle runtime zh-TW locale');
  assert.ok(entries.has('package/javascript/kit/rhmi-strings.json'), 'package must bundle rhmi-strings.json for submenu switching');

  const enBundleEntry = entries.get('package/rhmiData/variantGroups/Common/texts/en_US.json');
  const deBundleEntry = entries.get('package/rhmiData/variantGroups/Common/texts/de_DE.json');
  assert.ok(enBundleEntry && deBundleEntry, 'package must include en_US.json and de_DE.json');
  const enVals = Object.values(JSON.parse(enBundleEntry.toString('utf8')));
  const deVals = Object.values(JSON.parse(deBundleEntry.toString('utf8')));
  assert.ok(enVals.includes('General') && enVals.includes('Cluster Nav & Speed Layout'), 'en_US RHMI StringBundle must contain English titles');
  assert.ok(deVals.includes('General') && !deVals.includes('通用设置'), 'non-Chinese RHMI StringBundles must default to English, not Chinese');

  const zhBundleEntry = entries.get('package/rhmiData/variantGroups/Common/texts/zh_CN.json');
  assert.ok(zhBundleEntry, 'release package must include rhmiData/variantGroups/Common/texts/zh_CN.json');
  const bundleStrings = JSON.parse(zhBundleEntry.toString('utf8'));
  const vals = Object.values(bundleStrings);
  assert.ok(vals.includes('通用设置') && vals.includes('地图模式与导航卡片设置'), 'RHMI StringBundle must contain Simplified Chinese titles');
  assert.ok(Object.prototype.hasOwnProperty.call(bundleStrings, 'SID_CN_DYNAMIC_0000'), 'SID_CN_DYNAMIC pool must be pre-allocated');

  const twBundleEntry = entries.get('package/rhmiData/variantGroups/Common/texts/zh_TW.json');
  assert.ok(twBundleEntry, 'release package must also include rhmiData/variantGroups/Common/texts/zh_TW.json');
  const twBundleStrings = JSON.parse(twBundleEntry.toString('utf8'));
  const twVals = Object.values(twBundleStrings);
  assert.ok(twVals.includes('通用設定') && twVals.includes('地圖模式與導航卡片設定'), 'zh_TW RHMI StringBundle must contain Traditional Chinese titles');

  // Verify 100% of app.json UI strings have zh-CN AND zh-TW translations
  const zhDict = JSON.parse(fs.readFileSync(path.join(ROOT, 'vendor', 'cauliflowermossgrape-idrive7-apps', 'kit', 'runtime', 'locales', 'zh-CN.json'), 'utf8'));
  const twDict = JSON.parse(fs.readFileSync(path.join(ROOT, 'vendor', 'cauliflowermossgrape-idrive7-apps', 'kit', 'runtime', 'locales', 'zh-TW.json'), 'utf8'));
  const missingAppKeys = [];
  const checkKey = (s) => { if (s && /[A-Za-z]/.test(s) && (!zhDict[s] || !twDict[s])) missingAppKeys.push(s); };
  checkKey(appSpec.title);
  for (const sc of appSpec.screens || []) {
    checkKey(sc.title);
    for (const it of sc.items || []) if (it[2]) checkKey(it[2]);
    for (const it of sc.settings || []) if (Array.isArray(it) && it[2]) checkKey(it[2]);
  }
  for (const st of appSpec.settings || []) {
    checkKey(st.label);
    for (const opt of st.options || []) checkKey(opt[1]);
  }
  assert.strictEqual(missingAppKeys.length, 0, 'Missing zh-CN/zh-TW translations for app.json keys: ' + missingAppKeys.join(', '));

  // Verify every Chinese translation character in zh-CN.json and zh-TW.json is covered by baked cjk_gothic.pack
  const { Canvas } = require(path.join(ROOT, 'vendor', 'cauliflowermossgrape-idrive7-apps', 'kit', 'runtime', 'canvas'));
  const fontsMod = require(path.join(ROOT, 'vendor', 'cauliflowermossgrape-idrive7-apps', 'kit', 'runtime', 'fonts'));
  const { installStockBmwFonts } = require(path.join(ROOT, 'apps', 'id7_cockpit_plus', 'bmw_font'));
  installStockBmwFonts(fontsMod, { cacheDir: os.tmpdir(), fontDir: path.join(ROOT, 'apps', 'id7_cockpit_plus') });
  const cv = new Canvas(400, 100);
  const missing = [];
  for (const dictObj of [zhDict, twDict]) {
    for (const val of Object.values(dictObj)) {
      for (const ch of val) {
        if (ch.charCodeAt(0) > 0x7f && cv.textWidth(ch, 22, { font: 'bold' }) <= 0) {
          missing.push(ch);
        }
      }
    }
  }
  assert.strictEqual(missing.length, 0, 'Missing CJK glyphs in cjk_gothic.pack: ' + missing.join(','));

  // Verify runtime setLanguage('zh-TW') switches translated terms dynamically
  const builtI18nPath = path.join(ROOT, 'dist', 'id7_cockpit_plus', 'source', 'javascript', 'kit', 'i18n.js');
  delete require.cache[require.resolve(builtLocalePath)];
  delete require.cache[require.resolve(builtI18nPath)];
  const builtI18n = require(builtI18nPath);
  builtI18n.setLanguage('zh-TW');
  assert.strictEqual(builtI18n.getLanguage(), 'zh-TW');
  assert.strictEqual(builtI18n.t('TIRE PRESSURE & TEMP'), '胎壓與胎溫');
  assert.strictEqual(builtI18n.t('Cluster'), '儀表板');
  builtI18n.setLanguage('zh-CN');
  assert.strictEqual(builtI18n.getLanguage(), 'zh-CN');
  assert.strictEqual(builtI18n.t('TIRE PRESSURE & TEMP'), '胎压与胎温');
  builtI18n.setSystemLanguage('zh_CN');
  builtI18n.setLanguage('auto');
  assert.strictEqual(builtI18n.getLanguage(), 'zh-CN');
  builtI18n.setSystemLanguage(null);
  builtI18n.setLanguage('auto');
  assert.strictEqual(builtI18n.getLanguage(), 'en');

  // Verify HUD road banner preserves Chinese road names instead of stripping via foldAscii
  const builtJsDir = path.join(ROOT, 'dist', 'id7_cockpit_plus', 'source', 'javascript');
  const { drawHudRoadBanner, cleanDisplayText, ROAD_W, ROAD_H } = require(path.join(builtJsDir, 'hud_nav_renderer.js'));
  assert.strictEqual(cleanDisplayText('进入 非机动车道'), '进入 非机动车道');
  const roadCv = new Canvas(ROAD_W, ROAD_H);
  assert.strictEqual(drawHudRoadBanner(roadCv, { road: '中环高架路' }), true, 'HUD road banner must render Chinese road names');
  let litPx = 0;
  for (let i = 3; i < roadCv.d.length; i += 4) if (roadCv.d[i] > 100) litPx++;
  assert.ok(litPx > 200, 'HUD Chinese road name must produce visible glyphs (got ' + litPx + ' px)');
}

function main() {
  const tests = [
    testAppRequiresAndSchema2Catalog,
    testOverlayRendererFullviewMapHost,
    testFullViewOwnershipAndSpeed,
    testFullViewRetry,
    testLightDuringRecovery,
    testStatusLoss,
    testClusterWidgetPlateToggles,
    testSimplifiedChineseLocaleAndPackage
  ];
  for (const fn of tests) {
    fn();
    console.log(`PASS ${fn.name}`);
  }
  console.log(`All ${tests.length} FullView & Schema 2 catalog tests passed.`);
}

main();

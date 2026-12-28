'use strict';
const { t: tr, getLanguage } = require('./kit/i18n');
const { readings } = require('./info_bar');
const names = ['info', 'lightCluster', 'lightHud'];
const clamp = (n, min, max) => Math.max(min, Math.min(n, max));
function intersects(a, b) {
    return a.x < b.x + b.w + 6 && b.x < a.x + a.w + 6 &&
        a.y < b.y + b.h + 6 && b.y < a.y + a.h + 6;
}
// Reserve the central panel and the upper HUD pocket only. Existing layers win.
function place(r, hud, occupied) {
    const left = hud ? 412 : 600, right = hud ? 680 : 1360;
    const top = hud ? 100 : (r.x >= 700 && r.x + r.w <= 1200 ? 12 : 18), bottom = hud ? 200 : 520;
    const x = clamp(Math.round(r.x), left, right - r.w);
    const y = clamp(Math.round(r.y), top, bottom - r.h);
    const rows = [y];
    occupied.forEach(b => rows.push(b.y + b.h + 6, b.y - r.h - 6));
    rows.sort((a, b) => Math.abs(a - y) - Math.abs(b - y));
    for (const row of rows) {
        const box = { x, y: row, w: r.w, h: r.h };
        if (row >= top && row + r.h <= bottom && !occupied.some(b => intersects(box, b))) return box;
    }
    return null;
}
function paint(cv, data, opacity, draw, go) {
    const w = cv.w, h = cv.h;
    cv.clear([0, 0, 0, 0]);
    if (opacity) cv.roundRect(0, 0, w, h, h * 0.28, [9, 16, 25, Math.round(255 * opacity / 100)]);
    function line(text, x, y, size, width, colour) {
        const opts = { font: 'bold', align: 'center', literal: true };
        let px = Math.round(size);
        while (px > 9 && cv.textWidth(text, px, opts) > width) px--;
        draw(cv, text, Math.round(x), Math.round(y), px, colour, opts);
    }
    if (Array.isArray(data)) {
        const step = w / data.length;
        data.forEach((cell, i) => {
            const x = step * (i + 0.5);
            if (i) cv.fillRect(Math.round(i * step), Math.round(h * 0.23), 1, Math.round(h * 0.54), [161, 192, 222, 130]);
            const tyres = Array.isArray(cell.text);
            const rows = tyres ? cell.text : [cell.text];
            rows.forEach((v, j) => line(v, x, h * (tyres ? 0.30 + j * 0.27 : 0.52),
                h * (tyres ? 0.23 : 0.34), step - 10, '#ffffff'));
            line(tr(cell.label), x, h * 0.83, h * 0.19, step - 10, '#a7d7ff');
        });
    } else {
        const rgb = { green: '#50ef99', red: '#ff5454', yellow: '#ffcb42', preview: '#50ef99' };
        const label = { green: 'Green light', red: 'Red light', yellow: 'Yellow light', preview: 'Preview' };
        cv.circle(h * 0.52, h / 2, h * 0.28, '#121d28');
        cv.circle(h * 0.52, h / 2, h * 0.21, rgb[data]);
        line(go ? 'GO' : tr(label[data]), w * 0.60, h * 0.64, h * 0.39, w * 0.69, '#ffffff');
    }
}
function renderWidgets(renderer, model, s, now, env) {
    const layers = renderer.layers;
    if (!s.infoEnabled && !s.lightEnabled && !model.infoPreview && !model.lightPreview && !names.some(k => layers[k])) return;
    const occupied = { panel: [
        { x: 1180, y: 170, w: 505, h: 412 }, // OEM media
        { x: 420, y: 340, w: 200, h: 88 }, // OEM speed
    ], hud: [] };
    Object.keys(layers).forEach(k => {
        const l = layers[k];
        if (occupied[l.target] && l.visible && names.indexOf(k) < 0) occupied[l.target].push(l.rect);
    });
    const speed = renderer._lastSpeedCtx;
    if (speed && speed.show) occupied.panel.push(speed.spRect);
    const t = model.telemetry;
    let light = s.lightEnabled && model.light;
    if ((light === 'red' && !s.lightRed) || (light === 'yellow' && !s.lightYellow)) light = null;
    if (model.lightPreview) light = 'preview';
    function show(name, data, allowed, enabled) {
        const hud = name === 'lightHud', info = name === 'info';
        const target = hud ? 'hud' : 'panel';
        const scale = env.scale(s[name + 'Scale']);
        const w = Math.round((info ? 100 * (data ? data.length : 0) : hud ? 168 : 210) * scale);
        const h = Math.round((info ? 76 : hud ? 44 : 54) * scale);
        const base = env.base;
        const x = (hud ? 546 : base.x + base.w / 2) - w / 2 + (Number(s[name + 'X']) || 0);
        const y = (hud ? 128 : base.y + (info ? 0 : 96)) + (Number(s[name + 'Y']) || 0);
        const box = enabled && allowed && data && w && place({ x, y, w, h }, hud, occupied[target]);
        if (!box) {
            renderer._setVisible(name, false);
            if (layers[name] && (!allowed || !enabled)) {
                if (renderer.cr && renderer.cr.drop) renderer.cr.drop(layers[name].ref);
                delete layers[name];
            }
            return;
        }
        const l = renderer._ensureOrLocal(name, Object.assign({ target, visible: true, contend: false, z: info ? 13 : 14 }, box));
        if (!l) return;
        occupied[target].push(box);
        const opacity = Number.isFinite(s[name + 'Opacity']) ? clamp(s[name + 'Opacity'], 0, 100) : 70;
        const go = data === 'green' && model.lightGo;
        const key = JSON.stringify([data, opacity, getLanguage(), go]);
        if (key !== l._renderedKey || (renderer.cr && !l.prevBuf)) {
            paint(l.cv, data, opacity, env.draw, go);
            renderer._upload(name);
            l._renderedKey = key;
        }
        renderer._setVisible(name, true);
    }
    const infoOn = s.infoEnabled || model.infoPreview;
    const cells = infoOn && env.panel ? readings(t, model.profile, model.units, s, now) : null;
    show('info', cells, env.panel, infoOn);
    show('lightCluster', light, env.panel || (env.nativeLight && !!light), model.lightPreview || (s.lightEnabled && s.lightClusterShow));
    show('lightHud', light, env.hud, model.lightPreview || (s.lightEnabled && s.lightHudShow));
}
module.exports = { renderWidgets, place, paint };

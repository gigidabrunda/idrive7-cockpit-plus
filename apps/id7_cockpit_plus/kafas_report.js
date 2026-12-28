'use strict';

// A frozen, local report. Only the fields assembled below can reach the QR.
const fs = require('fs');
const path = require('path');
const qr = require('./kit/qr');
const FILES = { recording: 'kafas-recording.json', export: 'kafas-diagnostics.json' };
const { explanation } = require('./kafas_diagnostics');
const TITLES = { previous: 'Previous Drive', camera: 'Last Active Camera Session',
    connection: 'Connection Diagnostics', live: 'Live snapshot', recording: 'Last recording', export: 'Last export' };
const num = v => Number.isFinite(v) ? String(v) : '--';
const codes = c => c ? [Array.isArray(c.red) ? c.red.map(num).join(',') : num(c.red), Array.isArray(c.yellow) ? c.yellow.map(num).join(',') || '--' : num(c.yellow), num(c.green)].join('/') : '--';
const label = v => typeof v === 'string' && /^[A-Za-z0-9 .-]{1,32}$/.test(v) ? v : '--';

function readReport(dir, kind) {
    const file = path.join(dir, FILES[kind]);
    return new Promise((resolve, reject) => {
        fs.stat(file, (err, stat) => {
            if (err) return reject(err);
            if (!stat.isFile() || stat.size > 4 * 1024 * 1024) return reject(Error('Invalid report size'));
            fs.readFile(file, 'utf8', (error, text) => {
                if (error) return reject(error);
                try {
                    const data = JSON.parse(text);
                    if (data.schema !== 1 || !Array.isArray(data.frames) || data.frames.length > 6000) throw Error('Invalid recording');
                    resolve(data);
                } catch (e) { reject(e); }
            });
        });
    });
}

function summarize(kind, data) {
    const s = data.summary, cam = s.sources.camera, bmw = s.sources.native;
    const frames = data.frames, samples = frames.filter(f => f.source === 'camera');
    const raw = {}, reasons = {};
    let example = null;
    for (const f of samples) {
        if (Number.isInteger(f.code) && f.code >= 0 && f.code < 15) {
            raw[f.code] = (raw[f.code] || 0) + 1;
            if (f.stage === 'D' && Number.isFinite(f.speed) && f.speed < 1) example = f;
        }
        // Parking at the end of a drive should not obscure the rejection at the light.
        if (f.result && f.result !== 'Drive required' && f.result !== 'Moving') {
            const k = label(f.result);
            reasons[k] = (reasons[k] || 0) + 1;
        }
    }
    if (!frames.length) {
        Object.keys(cam.raw || {}).forEach(k => {
            if (/^(?:[0-9]|1[0-5])$/.test(k) && Number.isSafeInteger(cam.raw[k])) raw[k] = cam.raw[k];
        });
        Object.assign(reasons, cam.reasons);
    }
    const top = obj => Object.keys(obj).sort((a, b) => obj[b] - obj[a]);
    const cause = top(reasons).find(k => k !== 'Drive required' && k !== 'Moving');
    const reject = cause ? label(cause) + ' x' + num(reasons[cause]) : label((cam.rejected || {}).result);
    const f = example || samples[samples.length - 1] || cam.valid || cam.last || {};
    const distance = v => Number.isFinite(v) ? v.toFixed(1) : '--';
    const sample = [num(f.id), num(f.code), distance(f.x), distance(f.y), num(f.arrow), num(f.quality)].join(' / ');
    const votes = s.votes.reduce((n, v) => n + v.count, 0);
    const candidate = s.lead > 0 && s.votes.length ? s.votes[0].codes : null;
    const stamp = new Date(s.at).toISOString().slice(0, 19).replace('T', ' ') + ' UTC';
    const status = src => label(explanation(src, s.at)) + ' / ' + num(src.count);
    const observed = top(raw).slice(0, 5).map(k => k + ' x' + raw[k]).join('   ') || '--';
    const transitions = s.transitions.slice(0, 5).map(v =>
        (v.source === 'camera' ? '#' + num(v.id) : 'BMW') + ' ' + num(v.from) + '>' + num(v.to));
    const mode = label(s.profile).toUpperCase() + ' / ' + label(s.learning);
    const mapping = codes(s.codes || candidate);
    const flag = v => v == null ? '?' : v ? '+' : '-';
    const flags = v => [v.config, v.proxy, v.subscribed, v.available].map(flag).join(' ') + '  ' + label(v.callback);
    const counts = v => [v.accepted, v.rejects, v.decode, v.retries].map(num).join('/');
    const error = v => label(v.lastError || v.subscriptionError || v.connectionError || v.readError);
    const link = (title, v) => [title, flags(v), counts(v), error(v)].join(' ');
    const info = [
        'Cockpit+ ' + label(data.version) + ' KAFAS ' + kind + ' ' + stamp,
        'Session camera ' + status(cam) + ', BMW ' + status(bmw),
        'Config Proxy Sub Provider Callback OK/Reject/Decode/Retry Error',
        link('Cam', cam), link('BMW', bmw),
        'Duration ' + num(s.duration) + 's Alerts ' + num(s.alerts),
        'Profile ' + mode + ', votes ' + votes + ', lead ' + num(s.lead),
        (s.codes ? 'R/Y/G ' : 'Candidate R/Y/G ') + mapping,
        'Camera rejection ' + reject,
        'Top codes ' + observed,
        'Changes ' + (transitions.slice(0, 3).join(', ') || '--'),
        'ID/code/Xm/Ym/arrow/Q ' + sample,
        'BMW rejection ' + label((bmw.rejected || {}).result),
        'Retained ' + frames.length + ', camera ' + samples.length + ', dropped ' + num(data.dropped),
    ];
    // Keep complete lines, at a readable module size even for long rejection labels.
    while (info.length && Buffer.byteLength(info.join('\n')) > qr.capacity(18, 'M')) info.pop();
    return { title: TITLES[kind], stamp, duration: num(s.duration), alerts: num(s.alerts),
        links: kind === 'connection' ? [cam, bmw].map(v => [flags(v), counts(v), error(v)]) : null, camera: status(cam), bmw: status(bmw), mode, mapping,
        candidate: !s.codes && Boolean(candidate), votes, lead: s.lead, sample, reject, observed,
        recent: transitions.slice(0, 3).join('    ') || '--', frames: frames.length, text: info.join('\n') };
}

function drawReport(cv, report, tr) {
    const white = '#f5f8ff', blue = '#8dc9ff', muted = '#adc1d5';
    cv.clear('#09121e');
    function line(str, x, y, size, width, color) {
        const opts = { font: 'bold', literal: true };
        while (size > 16 && cv.textWidth(str, size, opts) > width) size--;
        cv.text(str, x, y, size, color, opts);
    }
    line('KAFAS   /   ' + tr(report.title), 36, 52, 37, 612, white);
    if (!report.text) {
        line(tr(report.error), 36, 149, 34, 1480, blue);
        return;
    }
    line(report.stamp, 680, 50, 26, 380, muted);
    function cell(x, y, title, value, width) {
        line(tr(title), x, y, 22, width, blue);
        line(value, x, y + 39, 32, width, white);
    }
    cv.fillRect(36, 75, 1036, 2, '#2b455e');
    cell(36, 114, 'Front camera', report.camera, 480);
    cell(558, 114, 'BMW Foresight', report.bmw, 510);
    if (report.links) {
        report.links.forEach((values, i) => {
            const x = i ? 558 : 36;
            cell(x, 198, 'Config / Proxy / Subscription / Provider / Callback', values[0], 490);
            cell(x, 282, 'Accepted / Rejected / Decode errors / Retries', values[1], 490);
            cell(x, 366, 'Last error', values[2], 490);
        });
    } else {
        cell(36, 198, 'Profile / Learning', report.mode + (report.votes ? '   ' + tr('Lead') + ' ' + report.lead + '/2' : ''), 490);
        cell(558, 198, report.candidate ? 'Candidate red / Yellow / Green' : 'Red / Yellow / Green', report.mapping, 510);
        cell(36, 282, 'ID / Code / X / Y / Arrow / Quality', report.sample, 490);
        cell(558, 282, 'Camera rejection', report.reject, 510);
        cell(36, 366, 'Top raw codes', report.observed, 490);
        cell(558, 366, 'Latest changes', report.recent, 510);
    }
    cv.fillRect(36, 433, 1036, 2, '#2b455e');
    line(report.duration + ' s    /    ' + tr('Alerts') + ' ' + report.alerts + '    /    ' +
        (report.frames ? tr('Saved samples') + ' ' + report.frames : tr('Votes') + ' ' + report.votes),
        36, 483, 26, 585, muted);
    line(tr('Scan or photograph'), 680, 483, 27, 390, blue);
    const q = qr.encode(Buffer.from(report.text, 'utf8'), { ecl: 'M' });
    const scale = Math.floor(466 / (q.size + 8));
    const left = Math.round(1336 - q.size * scale / 2), top = Math.round(260 - q.size * scale / 2);
    cv.fillRect(1103, 27, 466, 466, '#ffffff');
    for (let y = 0; y < q.size; y++) {
        for (let x = 0; x < q.size;) {
            if (!q.get(x, y)) { x++; continue; }
            const start = x++;
            while (x < q.size && q.get(x, y)) x++;
            cv.fillRect(left + start * scale, top + y * scale, (x - start) * scale, scale, '#000000');
        }
    }
}

function installReport(ctx, diag, tr) {
    const ui = ctx.ui;
    let report = null, request = 0;
    function show() {
        if (!report || !ui.isVisible('KAFAS_REPORT')) return;
        const cv = ctx.canvas(1600, 520);
        drawReport(cv, report, tr);
        Promise.resolve(ui.image('KAFAS_REPORT_GFX', cv)).catch(e => ctx.log.warn('KAFAS image: ' + e));
    }
    ui.onVisible((name, visible) => {
        if (name !== 'KAFAS_REPORT') return;
        if (visible) show();
        else { request++; report = null; }
    });
    Object.keys(TITLES).forEach(kind => ui.onClick('BTN_REPORT_' + kind.toUpperCase(), async () => {
        const id = ++request;
        report = { title: TITLES[kind], error: 'Loading' };
        await ui.open('KAFAS_REPORT');
        try {
            if (diag.writing) await diag.writing;
            const saved = kind === 'previous' || kind === 'camera';
            const data = saved ? diag.history.data[kind] : kind === 'live' || kind === 'connection' ? { summary: diag.snapshot(Date.now()), version: ctx.spec.version,
                frames: [], dropped: 0 } : await readReport(ctx.dataDir, kind);
            if (id === request) report = data ? summarize(kind, data) : { title: TITLES[kind], error: 'No saved file yet' };
        } catch (err) {
            if (id === request) report = { title: TITLES[kind], error: err.code === 'ENOENT' ? 'No saved file yet' : 'Cannot read report' };
        }
        if (id === request) show();
    }));
}
module.exports = { installReport, summarize, drawReport, readReport };

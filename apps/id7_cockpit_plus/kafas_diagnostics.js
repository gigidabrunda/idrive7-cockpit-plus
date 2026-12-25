'use strict';
// Passive observer. No vehicle subscriptions, polling, timers or control actions.
const fs = require('fs');
const path = require('path');
const LIMIT = 6000;
const WINDOW_MS = 600000;
const fresh = (now, at) => Number.isFinite(at) && now >= at && now - at <= 1000;
const number = n => Number.isFinite(n) ? n : null;
const display = n => n === null || n === undefined ? '--' : String(n);
const source = status => ({ status, count: 0, last: null, rejected: null });

class KafasDiagnostics {
    constructor(ctx, hub) {
        this.ctx = ctx;
        this.hub = hub;
        this.detector = null;
        this.sources = { camera: source('Off'), native: source('Off') };
        this.objects = new Map();
        this.transitions = [];
        this.frames = [];
        this.total = 0;
        this.recording = false;
        this.fileStatus = '';
    }
    start(detector) {
        this.detector = detector;
        this.sources = { camera: source('Connecting'), native: source('Connecting') };
        this.objects.clear();
        this.transitions = [];
    }
    stop(t) {
        if (this.recording) this.finish(t);
        this.detector = null;
        this.sources.camera.status = this.sources.native.status = 'Off';
        this.objects.clear();
    }
    status(key, state) {
        this.sources[key].status = state;
        if (state === 'Unavailable' || state === 'Subscription error') {
            if (key === 'camera') this.objects.clear();
            this.sources[key].last = null;
        }
    }
    expire(t) {
        this.objects.forEach((f, id) => { if (!fresh(t, f.at)) this.objects.delete(id); });
        if (this.recording && t - this.started >= WINDOW_MS) this.finish(t);
    }
    receive(key, t, raw, result) {
        this.expire(t);
        const service = this.sources[key], d = this.detector;
        const stage = this.hub.live.stage;
        const speed = fresh(t, this.hub.sampleTimes.speedKmh) ? number(this.hub.live.speedKmh) : null;
        if (result === 'Speed unavailable' && stage !== 'D') result = 'Drive required';
        const frame = Object.assign({ at: t, source: key, stage: stage || null, speed, result,
            alert: d.shown, armed: d.armed }, raw);
        const camera = key === 'camera';
        const prev = camera ? this.objects.get(frame.id) : service.last;
        if (camera && Number.isInteger(frame.id) && frame.id >= 0 && frame.id < 255) {
            if (!Number.isInteger(frame.code) || frame.code < 0 || frame.code >= 15) this.objects.delete(frame.id);
            else this.objects.set(frame.id, frame);
        }
        // History records raw changes even before Auto has a mapping. Never join distinct IDs or stale reports.
        const valid = n => Number.isInteger(n) && (camera ? n >= 0 && n < 15 : n >= 12 && n <= 18);
        if (prev && fresh(t, prev.at) && valid(prev.code) && valid(frame.code) && prev.code !== frame.code) {
            this.transitions.unshift({ at: t, source: key, id: frame.id, from: prev.code, to: frame.code,
                fromColour: prev.colour, toColour: frame.colour });
            if (this.transitions.length > 10) this.transitions.pop();
        }
        service.status = 'Connected';
        service.count++;
        service.last = frame;
        if (result) service.rejected = frame;
        if (this.recording) this.frames[this.total++ % LIMIT] = frame;
    }
    snapshot(now) {
        const d = this.detector, s = this.ctx.settings;
        const votes = Object.keys(d ? d.votes : {}).map(k => ({ codes: JSON.parse(k), count: d.votes[k] }))
            .sort((a, b) => b.count - a.count);
        const lead = votes.length ? votes[0].count - (votes.length > 1 ? votes[1].count : 0) : 0;
        const profile = s.get('lightProfile') || 'auto';
        const saved = d ? d.learned : s.get('_lightCodes') || null;
        const codes = profile === 'a' ? { red: [1, 2], green: 3 } : profile === 'b' ? { red: 0, green: 2 } : saved;
        const track = d && d.track && fresh(now, d.track.at) ? d.track : null;
        let objects = 0;
        this.objects.forEach(f => { if (fresh(now, f.at)) objects++; });
        return {
            at: now, active: Boolean(d), sources: this.sources, objects, transitions: this.transitions,
            profile, codes, saved, votes, lead, learning: profile !== 'auto' ? 'Manual' : saved ? 'Learned' : d ? 'Learning' : 'Off',
            source: track ? (track.id === 'native' ? 'native' : 'camera') : null,
            colour: track && track.colour, confirmed: Boolean(track && track.confirmed),
            armed: Boolean(track && d.armed), alert: track && d.shown,
            recording: this.recording, started: this.started, stopped: this.stopped, total: this.total,
        };
    }
    toggle(t) {
        if (this.recording) return this.finish(t);
        if (!this.detector || this.writing) return;
        this.started = t;
        this.stopped = null;
        this.frames = [];
        this.total = 0;
        this.recording = true;
        this.fileStatus = '';
    }
    finish(t) {
        this.recording = false;
        this.stopped = t;
        return this.save(t, 'kafas-recording.json');
    }
    save(t, name) {
        const file = name === 'kafas-recording.json' ? name : 'kafas-diagnostics.json';
        if (this.writing && this.pendingFile === file) return this.writing;
        const previous = this.writing;
        this.pendingFile = file;
        const index = this.total > LIMIT ? this.total % LIMIT : 0;
        const frames = this.frames.slice(index).concat(this.frames.slice(0, index));
        const payload = JSON.stringify({ schema: 1, version: this.ctx.spec && this.ctx.spec.version,
            summary: this.snapshot(t), dropped: this.total - frames.length, frames });
        if (!this.ctx.dataDir) {
            this.fileStatus = 'Export failed';
            return Promise.resolve(false);
        }
        const dest = path.join(this.ctx.dataDir, file);
        this.fileStatus = 'Saving';
        const write = () => new Promise(resolve => {
            const done = err => {
                if (this.writing === task) this.writing = null;
                this.fileStatus = err ? 'Export failed' : file;
                if (err) this.ctx.log.warn('KAFAS export: ' + err.message);
                resolve(!err);
            };
            fs.writeFile(dest + '.tmp', payload, { mode: 0o600 }, err => {
                if (err) done(err);
                else fs.rename(dest + '.tmp', dest, done);
            });
        });
        const task = previous ? previous.then(write) : write();
        this.writing = task;
        return task;
    }
}

function drawDiagnostics(diag, now, row, tr) {
    const s = diag.snapshot(now);
    const cam = s.sources.camera, native = s.sources.native, f = cam.last || {};
    const age = v => !v || v.at > now ? '--' : (now - v.at) + ' ms' + (fresh(now, v.at) ? '' : ' ' + tr('Stale'));
    const status = v => tr(v.status) + ' | ' + v.count + ' ' + tr('messages') + ' | ' + age(v.last);
    const reject = v => v.rejected ? tr(v.rejected.result) + ' | ' +
        (Number.isInteger(v.rejected.id) ? '#' + v.rejected.id + ' ' : '') +
        tr('Code') + ' ' + display(v.rejected.code) + ' | ' + age(v.rejected) : '--';
    const put = (id, title, value) => row('KAFAS_' + id, tr(title), value);
    put('CAM', 'Front camera', status(cam));
    put('BMW', 'BMW Foresight', status(native) + ' | ' + tr('Code') + ' ' + display(native.last && native.last.code));
    put('OBJECT', 'Lights / Last ID / Raw code', s.objects + ' / ' + display(f.id) + ' / ' + display(f.code));
    put('POS', 'Last distance / Lateral / Arrow / Quality', [f.x, f.y, f.arrow, f.quality].map((v, i) =>
        i < 2 && Number.isFinite(v) ? v.toFixed(1) + ' m' : display(v)).join(' / '));
    const codes = s.codes || {};
    put('PROFILE', 'Profile / Red / Yellow / Green', [s.profile.toUpperCase(), codes.red, codes.yellow, codes.green].map(display).join(' / '));
    const votes = s.votes.reduce((n, v) => n + v.count, 0);
    put('LEARN', 'Learning progress', tr(s.learning) + (votes || s.learning === 'Learning' ?
        ' | ' + tr('Votes') + ' ' + votes + ' | ' + tr('Lead') + ' ' + s.lead + '/2' : ''));
    const best = s.votes.length && s.lead > 0 && s.votes[0].codes;
    put('BEST', 'Candidate red / Yellow / Green', best ? [best.red, best.yellow, best.green].map(display).join(' / ') : '--');
    const state = s.source ? tr(s.source) + ' | ' + tr(s.colour || 'Unknown') + ' | ' + tr(s.confirmed ? 'Confirmed' : 'Pending') : '--';
    put('STATE', 'Current signal', state);
    put('ALERT', 'Detector alert', !s.active ? tr('Enable Green Light Alert') :
        tr(s.alert || 'Idle') + ' | ' + tr(s.armed ? 'Armed' : 'Not armed'));
    put('REJECT', 'Last camera rejection', reject(cam));
    put('NATIVE_REJECT', 'Last BMW rejection', reject(native));
    const remaining = s.recording ? ' ' + Math.max(0, Math.ceil((WINDOW_MS - now + s.started) / 1000)) + ' s' : '';
    put('FILE', 'Signal recording', tr(s.recording ? 'Recording' : 'Stopped') + remaining + ' | ' + diag.frames.length +
        '/' + LIMIT + (diag.fileStatus ? ' | ' + tr(diag.fileStatus) : ''));
    for (let i = 0; i < 10; i++) {
        const item = s.transitions[i];
        const value = item ? new Date(item.at).toISOString().slice(11, 19) + ' UTC | ' + tr(item.source) +
            (item.source === 'camera' ? ' #' + item.id : '') + ' | ' + item.from + ' -> ' + item.to +
            (item.fromColour && item.toColour ? ' | ' + tr(item.fromColour) + ' -> ' + tr(item.toColour) : '') : '--';
        put('T' + i, tr('Last 10 transitions') + ' #' + (i + 1), value);
    }
}
module.exports = { KafasDiagnostics, drawDiagnostics };

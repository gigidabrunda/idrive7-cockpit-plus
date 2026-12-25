// SPDX-License-Identifier: GPL-3.0-or-later
'use strict';
// Adapted from TheoneLT83/Cluster-apps robertn_waze_cluster/app/green_light.js.
// Only consecutive reports from a single stopped approach can arm a transition.
const { KafasDiagnostics } = require('./kafas_diagnostics');
const FORESIGHT = 'de.bmw.dass.driverassistanceapplications.TrafficSignDisplayControl';
const CAMERA = 'de.bmw.environmentalmodel.TrafficLightRecognitionFrontCameraLegacy';
const GONG = 'de.bmw.infotainment.gp.gongplayer.IGPCommand';
const EVENTS = { AMPEL_ROT: 12, AMPEL_ROT_GELB: 13, AMPEL_GELB: 14, AMPEL_GRUEN: 15, AMPEL_GRUEN_PULSIEREND: 16,
    AMPEL_GRUEN_SCHILD_RECHTS_OBEN: 17, AMPEL_GRUEN_SCHILD_RECHTS_UNTEN: 18 };
const FRESH = 1000, CONFIRM = 300, QUIET = 10000;
function num(v) {
    if (v && typeof v === 'object') return num(v.value !== undefined ? v.value : v._value);
    if (typeof v === 'string' && v.trim()) return Object.prototype.hasOwnProperty.call(EVENTS, v) ? EVENTS[v] : Number(v);
    return Number.isFinite(v) ? v : NaN;
}
function recent(t, at) { return t >= at && t - at <= FRESH; }
function validProfile(p) {
    return p && (p.green === 2 || p.green === 3) && Number.isInteger(p.red) &&
        p.red >= 0 && p.red < 15 && p.red !== p.green && (p.green === 2 || p.red !== 0) &&
        (p.yellow === null || (Number.isInteger(p.yellow) && p.yellow > 0 && p.yellow < 15 &&
            p.yellow !== p.green && p.yellow !== p.red));
}

class Detector {
    constructor(settings, notify) {
        this.settings = settings;
        this.notify = notify;
        this.votes = {};
        this.lastGo = -Infinity;
        this.nativeAt = -Infinity;
        this.objects = new Map();
        this.clear();
    }
    get learned() {
        const codes = this.settings.get('_lightCodes');
        return validProfile(codes) ? codes : null;
    }
    clear() {
        this.departure = null;
        this.track = null;
        this.runs = [];
        this.armed = false;
        this.shown = null;
    }
    tick(t, speed) {
        if (this.track && !recent(t, this.track.at)) this.clear();
        if (!Number.isFinite(speed) || speed < 0 || speed >= 1) {
            // Keep only a learning candidate during a gradual departure. Never keep an armed alert.
            const runs = this.departure || this.runs;
            const fresh = runs.length && recent(t, runs[runs.length - 1].end);
            this.clear();
            if (speed > 3 && Number.isFinite(speed)) {
                this.moved = true;
                if (fresh) this.learn(runs);
            } else if (fresh && Number.isFinite(speed) && speed >= 1) this.departure = runs;
            this.objects.clear();
            return false;
        }
        this.departure = null;
        const duration = Math.max(1, Math.min(8, Number(this.settings.get('lightDuration')) || 4));
        if (this.shown === 'green' && t - this.lastGo >= duration * 1000) this.shown = null;
        return true;
    }
    learn(r) {
        if (this.settings.get('lightProfile') !== 'auto' || this.learned) return;
        const go = r[r.length - 1], red = r[0];
        if (r.length < 2 || r.length > 3 || red.end - red.start < 4000 || go.end - go.start < CONFIRM) return;
        if (r.length === 3 && (r[1].end - r[1].start > 3500 || r[1].end - r[1].start < CONFIRM)) return;
        const profile = { green: go.code, red: red.code, yellow: r.length === 3 ? r[1].code : null };
        if (!validProfile(profile)) return;
        const key = JSON.stringify(profile);
        this.votes[key] = (this.votes[key] || 0) + 1;
        const other = Object.keys(this.votes).reduce((m, k) => k === key ? m : Math.max(m, this.votes[k]), 0);
        if (this.votes[key] >= other + 2) this.settings.set('_lightCodes', profile);
    }
    decode(method, v) {
        if (method === 'native') {
            const code = num(v && v.dispForesightEvent);
            const colour = ({ 12: 'red', 13: 'yellow', 14: 'yellow', 15: 'green', 16: 'green' })[code];
            return { code: Number.isFinite(code) ? code : null, colour: colour || null };
        }
        const read = key => {
            const n = num(v && v[key]);
            return Number.isFinite(n) ? n : null;
        };
        const code = read('trafficLightColor'), mode = this.settings.get('lightProfile');
        const learned = this.learned;
        let colour = null;
        if (mode === 'auto' && learned) {
            colour = code === learned.green ? 'green' : code === learned.red ? 'red' : code !== null && code === learned.yellow ? 'yellow' : null;
        } else if (mode === 'a') colour = code === 3 ? 'green' : code === 1 || code === 2 ? 'red' : null;
        else if (mode === 'b') colour = code === 2 ? 'green' : code === 0 ? 'red' : null;
        return { id: read('trafficLightID'), code, colour, x: read('trafficLightPositionX'), y: read('trafficLightPositionY'),
            arrow: read('trafficLightArrow'), quality: read('qualityRecognitionTrafficLight') };
    }
    native(v, t, speed, frame) {
        if (!this.tick(t, speed)) return Number.isFinite(speed) ? 'Moving' : 'Speed unavailable';
        const { code, colour } = frame || this.decode('native', v);
        if (!colour) {
            if (code === 17 || code === 18 || (this.track && this.track.id === 'native')) this.clear();
            return 'Not a through signal';
        }
        this.nativeAt = t;
        return this.observe('native', colour, t);
    }
    camera(v, t, speed, frame) {
        if (!this.tick(t, speed)) return Number.isFinite(speed) ? 'Moving' : 'Speed unavailable';
        if (!this.moved) return 'Waiting for first drive';
        if (recent(t, this.nativeAt)) return 'BMW signal has priority';
        const { id, code, x, y, arrow, quality, colour } = frame || this.decode('camera', v);
        let reason = null;
        if (!Number.isInteger(id) || id < 0 || id >= 255) reason = 'Invalid ID';
        else if (!(x > 0.5 && x <= 80 && y !== null && Math.abs(y) <= 2.5)) reason = 'Missing or off-axis position';
        else if (arrow !== 0 && arrow !== 255) reason = 'Arrow or unknown direction';
        else if (!Number.isInteger(code) || code < 0 || code >= 15) reason = 'Invalid color code';
        else if (v.qualityRecognitionTrafficLight !== undefined && !(quality > 0)) reason = 'Insufficient quality';
        if (reason) { this.clear(); return reason; }
        this.objects.forEach((at, key) => { if (!recent(t, at)) this.objects.delete(key); });
        this.objects.set(id, t);
        if (this.objects.size !== 1) { this.clear(); return 'Multiple objects'; }
        const prev = this.track;
        if (prev && (prev.id !== id || Math.abs(x - prev.x) > 3 || Math.abs(y - prev.y) > 1)) {
            this.clear();
            reason = 'Object changed';
        }
        const mode = this.settings.get('lightProfile');
        if (mode === 'auto') {
            const last = this.runs[this.runs.length - 1];
            if (last && last.code === code) last.end = t;
            else this.runs.push({ code, start: t, end: t });
            if (this.runs.length > 3) this.runs.shift();
        }
        if (!colour && (mode !== 'auto' || this.learned)) {
            this.clear();
            return 'Unmapped color';
        }
        const result = this.observe(id, colour, t, x, y);
        return reason || result;
    }
    observe(id, colour, t, x, y) {
        if (this.track && this.track.id !== id) this.clear();
        const prev = this.track;
        if (!prev || prev.colour !== colour) {
            this.shown = null;
            this.track = { id, colour, x, y, start: t, at: t };
            return;
        }
        prev.at = t;
        if (colour === 'yellow' && t - prev.start > 3500) this.armed = false;
        if (!colour || t - prev.start < CONFIRM) return;
        prev.confirmed = true;
        if (colour === 'red') this.armed = true;
        if (colour !== 'green') this.shown = colour;
        else if (this.armed) {
            this.armed = false;
            if (t - this.lastGo < QUIET) return 'Repeat suppressed';
            this.shown = 'green';
            prev.alerted = true;
            this.lastGo = t;
            this.notify();
        } else if (!prev.alerted) return 'No confirmed red';
    }
}

function shutdown(p) {
    if (p && p.shutdown) Promise.resolve().then(() => p.shutdown()).catch(() => {});
}
class GreenLight {
    constructor(ctx, hub) {
        this.ctx = ctx;
        this.hub = hub;
        this.diagnostics = new KafasDiagnostics(ctx, hub);
        this.handle = 80;
        this.lastGo = -Infinity;
    }
    speed(t) {
        const l = this.hub.live;
        return !l.carLocked && l.stage === 'D' && recent(t, this.hub.sampleTimes.speedKmh) ? l.speedKmh : null;
    }
    async subscribe(detector, iface, field, method) {
        const signals = this.ctx.signals;
        try {
            const p = await signals.proxy(iface, '1');
            if (this.detector !== detector) return shutdown(p);
            this.proxies.push(p);
            this.diagnostics.status(method, 'Waiting for data');
            await signals.on(p, field, v => {
                if (this.detector !== detector) return;
                const now = Date.now();
                const frame = detector.decode(method, v);
                const reason = detector[method](v, now, this.speed(now));
                this.diagnostics.receive(method, now, frame, reason || null);
            }, this.ctx.log);
            if (signals.onAvailable && this.detector === detector) await signals.onAvailable(p, on => {
                if (this.detector !== detector) return;
                this.diagnostics.status(method, on ? 'Connected' : 'Unavailable');
                if (!on) detector.clear();
            });
        } catch (e) {
            if (this.detector === detector) this.diagnostics.status(method, 'Subscription error');
            this.ctx.log.warn(field + ': ' + e);
        }
    }
    update(t) {
        const s = this.ctx.settings;
        if (!s.get('lightEnabled') || s.get('enabled') === false || this.hub.live.carLocked || this.hub.stopped) {
            this.stop();
            return null;
        }
        if (!this.detector) {
            this.proxies = [];
            this.detector = new Detector(s, () => { if (s.get('lightGong')) this.gong(false); });
            this.detector.lastGo = this.lastGo;
            this.diagnostics.start(this.detector);
            this.subscribe(this.detector, FORESIGHT, 'displayForesight', 'native');
            this.subscribe(this.detector, CAMERA, 'RecognitionTrafficLightCamera', 'camera');
        }
        this.diagnostics.expire(t);
        this.detector.tick(t, this.speed(t));
        return this.detector.shown;
    }
    async gong(test) {
        const sig = this.ctx.signals, d = this.detector;
        if (!d || this.pending || this.hub.live.carLocked) return false;
        const started = Date.now();
        const allowed = () => d === this.detector && !this.hub.live.carLocked && (test ?
            this.hub.live.stage === 'P' && this.hub.live.speedKmh === 0 && recent(Date.now(), this.hub.sampleTimes.speedKmh) :
            d.shown === 'green' && d.track && recent(Date.now(), d.track.at) && this.ctx.settings.get('lightGong') && this.speed(Date.now()) === 0 && recent(Date.now(), started));
        if (!allowed()) return false;
        this.pending = true;
        let p;
        try {
            // Check the installed IGPCommand schema before sending symbolic enum names.
            const fields = sig.loadConfig(GONG).methods.requestGong.schema.e;
            const has = (name, key, value) => fields.some(f => f.n === name && f.t === 'Enum' && f.e && f.e[key] === value);
            if (!has('duration', 'SINGLE', 0) || !has('type', 'SAMPLE_GONG', 16)) throw Error('Unsupported gong enums');
            p = await sig.proxy(GONG, '1');
            if (p.isAvailable && !p.isAvailable() && sig.onAvailable) {
                await new Promise(resolve => {
                    const timer = setTimeout(resolve, 600);
                    Promise.resolve(sig.onAvailable(p, on => {
                        if (on) { clearTimeout(timer); resolve(); }
                    })).catch(() => { clearTimeout(timer); resolve(); });
                });
            }
            if (!allowed() || (p.isAvailable && !p.isAvailable())) return false;
            this.handle = (this.handle + 1) & 255;
            await sig.call(p, 'requestGong', { location: 0, identifier: 208, handle: this.handle,
                duration: 'SINGLE', type: 'SAMPLE_GONG', distance: 0, angle: 0 }, 2500);
            return true;
        } catch (e) {
            this.ctx.log.warn('Gong unavailable: ' + e);
            return false;
        } finally { shutdown(p); this.pending = false; }
    }
    stop() {
        if (!this.detector) return;
        this.diagnostics.stop(Date.now());
        this.lastGo = this.detector.lastGo;
        this.detector = null;
        this.proxies.forEach(shutdown);
        this.proxies = [];
    }
}
module.exports = { Detector, GreenLight };

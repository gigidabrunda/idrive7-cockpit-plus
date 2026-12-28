'use strict';
const { GreenLight: Upstream } = require('./green_light');
const { LightMap } = require('./light_map');
const { Connection } = require('./kafas_connection');
const { KafasDiagnostics } = require('./kafas_diagnostics');

// Capture actual return values, never re-run ahead() (it evicts old objects).
class ObservedLight extends Upstream {
    ahead(t) {
        this.selection = super.ahead(t);
        return this.selection;
    }
    light(colour, from) {
        if (colour) this.source = from || 'native';
        return super.light(colour, from);
    }
}

class GreenLight {
    constructor(ctx, hub) {
        this.ctx = ctx;
        this.hub = hub;
        this.diagnostics = new KafasDiagnostics(ctx, hub);
    }
    start() {
        const { settings, signals, log, dataDir } = this.ctx;
        const diag = this.diagnostics;
        const map = new LightMap({ signals, log, dataDir });
        const d = this.detector = new ObservedLight({
            log, map, speed: () => this.hub.isDemoActive && this.hub.isDemoActive() ? null : this.hub.live.speedKmh,
            codes: () => settings.get('lightProfile'),
            learned: {
                get() {
                    const learned = settings.get('_upstreamLightCodes');
                    if (learned !== undefined) return learned;
                    const v = settings.get('_lightCodes');
                    if (!v || Array.isArray(v.red)) return v;
                    return { green: v.green, red: [v.red], yellow: [v.yellow] };
                },
                set: v => settings.set('_upstreamLightCodes', v),
            },
        });
        diag.start(d);
        d.signals = new Connection(this.ctx, diag);
        d.on('show', state => {
            if (state && state.go) { diag.alerts++; diag.emitted = d.lastGo; }
            if (this.onShow) {
                try { this.onShow(); } catch (e) { log.warn('Light display: ' + e); }
            }
        });
        map.start();
        this.ready = d.start().catch(e => log.warn('Green light: ' + e));
        if (d.timer.unref) d.timer.unref();
    }
    reconnect() {
        if (this.detector) this.stop();
    }
    update(t) {
        const s = this.ctx.settings;
        if (!s.get('lightEnabled') || s.get('enabled') === false || this.hub.live.carLocked || this.hub.stopped) {
            this.stop();
            return null;
        }
        if (!this.detector && !this.closing) this.start();
        if (!this.detector) return null;
        const d = this.detector;
        this.diagnostics.checkpoint(t);
        this.diagnostics.expire(t);
        const state = d.shown();
        if (!state) return null;
        if (state.colour === 'redyellow') return 'yellow';
        return state.colour;
    }
    highlight(t) {
        const d = this.detector;
        return !!(d && d.state && d.state.colour === 'green' && d.goUntil &&
            t - d.lastGo < 1000 * (this.ctx.settings.get('lightDuration') || 4));
    }
    async gong() {
        const d = this.detector, live = this.hub.live;
        const age = Date.now() - this.hub.sampleTimes.speedKmh;
        if (!d || !d.gong || this.pending || live.carLocked || live.stage !== 'P' ||
            live.speedKmh !== 0 || !(age >= 0 && age <= 1000)) return false;
        this.pending = true;
        try {
            const sig = this.ctx.signals;
            const fields = sig.loadConfig('de.bmw.infotainment.gp.gongplayer.IGPCommand').methods.requestGong.schema.e;
            const has = (name, key, value) => fields.some(f => f.n === name && f.t === 'Enum' && f.e && f.e[key] === value);
            if (!has('duration', 'SINGLE', 0) || !has('type', 'SAMPLE_GONG', 16)) return false;
            d.gongHandle = (d.gongHandle + 1) & 255;
            await sig.call(d.gong, 'requestGong', { location: 0, identifier: 208, handle: d.gongHandle,
                duration: 'SINGLE', type: 'SAMPLE_GONG', distance: 0, angle: 0 }, 2500);
            return true;
        } catch (e) { this.ctx.log.warn('Gong unavailable: ' + e); return false; }
        finally { this.pending = false; }
    }
    stop() {
        const d = this.detector;
        if (!d) return;
        this.detector = null;
        d.stop();
        d.map.stop();
        this.closing = Promise.all([this.ready, d.signals.close()]).then(() => { this.closing = null; });
        this.diagnostics.stop(Date.now());
    }
}
module.exports = { GreenLight };

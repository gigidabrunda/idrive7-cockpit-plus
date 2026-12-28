'use strict';
// Observe the detector's own watch and proxy calls. No second listener or provider poll.
const CAMERA = 'de.bmw.environmentalmodel.TrafficLightRecognitionFrontCameraLegacy';
const FORESIGHT = 'de.bmw.dass.driverassistanceapplications.TrafficSignDisplayControl';

function provider(s, up) {
    if (s.available !== up) s.changed = Date.now();
    s.available = up;
    if (!s.subscriptionError) s.status = up ? 'Connected' : 'Unavailable';
    if (up) s.connected = Date.now();
}
function fail(s, key, e) {
    s.errors++;
    s[key] = String(e.message || e).slice(0, 120);
    s.status = key === 'subscriptionError' ? 'Subscription error' :
        /no SOME.IP config/.test(s[key]) ? 'Missing configuration' : 'Proxy failed';
    if (s.status === 'Missing configuration') s.config = false;
}
function subscribed(s) {
    s.subscribed = true;
    s.successes++;
    s.status = s.available == null ? 'Waiting for provider' : s.available ? 'Connected' : 'Unavailable';
}
function close(p) {
    if (p && p.shutdown) return Promise.resolve().then(() => p.shutdown()).catch(() => {});
}

class Connection {
    constructor(ctx, diag) {
        this.ctx = ctx;
        this.diag = diag;
        this.sources = diag.sources;
        this.handles = [];
    }
    receive(key, fn, v) {
        if (this.closed) return;
        const d = this.diag.detector;
        d.selection = undefined;
        const previousGo = d.lastGo;
        try { fn(v); }
        finally {
            try { this.diag.observe(key, d, v, previousGo !== d.lastGo); }
            catch (e) { this.ctx.log.warn('KAFAS observation: ' + e); }
        }
    }
    async watch(iface, instance, handlers, log) {
        const s = this.sources.native;
        s.attempts++;
        const observe = (event, value) => {
            if (this.closed) return;
            if (event === 'availability') provider(s, value);
            if (event === 'registered' && s.callback !== 'Failed') s.callback = 'Active';
            if (event === 'callback') s.callback = value ? 'Active' : 'Failed';
            if (event === 'subscription') fail(s, 'subscriptionError', value);
            if (event === 'readError') { s.errors++; s.readError = String(value).slice(0, 120); }
            if (event === 'initial') s.initial = s.last && s.last.code;
        };
        const watch = await this.ctx.signals.watch(iface, instance, {
            displayForesight: v => this.receive('native', handlers.displayForesight, v),
        }, log, { observe });
        if (this.closed) { await close(watch); return watch; }
        this.handles.push(watch);
        if (watch.error) fail(s, 'connectionError', watch.error);
        else {
            s.proxy = s.config = true;
            if (watch.available) provider(s, true);
            if (!s.subscriptionError) subscribed(s);
        }
        return watch;
    }
    async proxy(iface, instance) {
        if (this.closed) throw Error('Stopped');
        const s = iface === CAMERA && this.sources.camera;
        if (s) s.attempts++;
        try {
            const p = await this.ctx.signals.proxy(iface, instance);
            if (this.closed) { await close(p); return p; }
            this.handles.push(p);
            if (s) s.proxy = s.config = true;
            return p;
        } catch (e) {
            if (s) fail(s, 'connectionError', e);
            throw e;
        }
    }
    async on(p, name, fn, log) {
        if (this.closed) return;
        const s = this.sources.camera;
        try {
            await this.ctx.signals.on(p, name, v => this.receive('camera', fn, v), log);
            if (!this.closed) subscribed(s);
        } catch (e) { fail(s, 'subscriptionError', e); throw e; }
    }
    async onAvailable(p, fn) {
        if (this.closed) return;
        const s = this.sources.camera;
        try {
            await this.ctx.signals.onAvailable(p, up => {
                if (!this.closed) { fn(up); provider(s, up); }
            });
            s.callback = 'Active';
        } catch (e) { s.callback = 'Failed'; s.errors++; throw e; }
    }
    call(...args) {
        if (!this.closed && this.ctx.settings.get('lightGong')) return this.ctx.signals.call(...args);
    }
    close() {
        this.closed = true;
        return Promise.all(this.handles.map(close));
    }
}
module.exports = { Connection, CAMERA, FORESIGHT };

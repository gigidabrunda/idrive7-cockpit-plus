'use strict';
const FORESIGHT = 'de.bmw.dass.driverassistanceapplications.TrafficSignDisplayControl';
const CAMERA = 'de.bmw.environmentalmodel.TrafficLightRecognitionFrontCameraLegacy';

// Retain the kit's serialized native operations. watch() hides subscription
// errors and merges getter values with notifications, so keep the two apart.
function errorCode(e) {
    const text = String(e && (e.code || e.message) || '');
    return /timeout|timed out/i.test(text) ? 'Timeout' : /denied|permission/i.test(text) ? 'Denied' :
        /not available|absent/i.test(text) ? 'Unavailable' : 'Failed';
}
function dispose(p) {
    if (p && p.shutdown) {
        try { return Promise.resolve(p.shutdown()).catch(() => {}); }
        catch (_) { /* subscription epoch already invalid */ }
    }
}
class Connection {
    constructor(owner, key) {
        this.owner = owner;
        this.key = key;
        this.camera = key === 'camera';
        this.s = owner.diagnostics.sources[key];
        this.signal = owner.ctx.signals;
        this.failures = 0;
        this.due = 0;
        this.epoch = 0;
    }
    close() {
        this.epoch++;
        this.due = Infinity;
        this.ready = false;
        const closing = dispose(this.p);
        if (closing) this.owner.closing[this.key] = closing;
        this.p = null;
        this.s.proxy = this.s.subscribed = false;
    }
    restart() {
        this.close();
        this.due = 0;
        this.s.status = 'Reconnecting';
        this.owner.diagnostics.breakStream(this.key);
    }
    fail(stage, e) {
        const s = this.s;
        this.restart();
        s.status = stage;
        s.errors++;
        if (stage === 'Subscription error') s.subscriptionError = errorCode(e);
        else s.connectionError = stage + ' ' + errorCode(e);
        s.lastError = stage === 'Subscription error' ? 'Subscribe ' + s.subscriptionError : s.connectionError;
        const d = this.owner.detector;
        const source = d && d.track && d.track.id === 'native' ? 'native' : 'camera';
        if (d && source === this.key) d.clear();
        this.due = Date.now() + Math.min(120000, 2000 * Math.pow(2, Math.min(this.failures++, 6))) + (this.camera ? 0 : 750);
    }
    tick(t) {
        if (this.ready && this.s.available && t >= this.stableAt) this.failures = 0;
        if (t >= this.due) {
            this.due = Infinity;
            this.connect(++this.epoch);
        } else if (this.ready && t >= this.poll && this.p.isAvailable) {
            this.poll = t + 5000;
            try { this.availability(!!this.p.isAvailable()); }
            catch (e) { this.fail('Proxy failed', e); }
        }
    }
    availability(on) {
        const s = this.s;
        if (s.available === on) return;
        const lost = s.available === true && !on;
        s.available = on;
        s.changed = Date.now();
        if (lost) return this.fail('Unavailable', Error('absent'));
        if (!on || s.subscribed) s.status = on ? 'Connected' : 'Unavailable';
        if (on && this.ready) this.connected();
    }
    connected() {
        const s = this.s, epoch = this.epoch, count = s.count;
        s.connected = Date.now();
        this.stableAt = s.connected + 30000;
        if (!this.getter || count !== this.baseline) return;
        // An old field cache is useful evidence only. It cannot arm, confirm
        // or override an event, even if the reply races a newer notification.
        Promise.resolve().then(() => {
            if (epoch === this.epoch) return this.p.getValue(this.field, 3000);
        }).then(v => {
            if (epoch === this.epoch && count === s.count) s.initial = this.owner.detector.decode('native', v).code;
        }).catch(e => {
            if (epoch !== this.epoch) return;
            s.readError = errorCode(e);
            s.lastError = 'Read ' + s.readError;
            s.errors++;
        });
    }
    async connect(epoch) {
        const s = this.s, sig = this.signal, active = () => epoch === this.epoch;
        const field = this.field = this.camera ? 'RecognitionTrafficLightCamera' : 'displayForesight';
        const iface = s.iface;
        if (s.attempts) s.retries++;
        s.attempts++;
        s.status = s.retries ? 'Reconnecting' : 'Connecting';
        s.callback = 'Unknown';
        s.available = null;
        s.initial = null;
        s.current = false;
        this.baseline = s.count;
        let stage = 'Missing configuration';
        try {
            if (this.owner.closing[this.key]) await this.owner.closing[this.key];
            if (!active()) return;
            s.config = null;
            if (sig.loadConfig) {
                s.config = false;
                const cfg = sig.loadConfig(iface);
                const members = this.camera ? cfg.events : cfg.fields;
                if (members && !Array.isArray(members) && !members[field]) throw Error('Missing member');
                this.getter = !this.camera && members && members[field] && members[field].getter;
                s.config = true;
            }
            stage = 'Proxy failed';
            const p = await sig.proxy(iface, '1');
            if (!active()) return dispose(p);
            this.p = p;
            s.proxy = true;
            const listen = async () => {
                if (!sig.onAvailable) return;
                try {
                    await sig.onAvailable(p, on => { if (active()) this.availability(on); }, true);
                    if (active()) s.callback = 'Active';
                } catch (e) {
                    if (active()) {
                        s.callback = errorCode(e);
                        s.lastError = s.connectionError = 'Availability ' + s.callback;
                        s.errors++;
                    }
                }
            };
            if (!this.camera && sig.onAvailable) await listen();
            if (!active()) return;
            stage = 'Subscription error';
            await sig.on(p, field, v => { if (active()) this.receive(v); }, this.owner.ctx.log);
            if (!active()) return;
            s.subscribed = true;
            s.successes++;
            if (this.camera) await listen();
            if (!active()) return;
            this.poll = Date.now() + 5000;
            stage = 'Proxy failed';
            if (p.isAvailable) this.availability(!!p.isAvailable());
            if (!active()) return;
            this.ready = true;
            if (s.available) {
                s.status = 'Connected';
                this.connected();
            }
            else if (s.available === null) s.status = 'Waiting for data';
        } catch (e) { if (active()) this.fail(stage, e); }
    }
    receive(v) {
        const o = this.owner, d = o.detector, s = this.s, t = Date.now();
        s.count++;
        s.received = t;
        s.current = true;
        this.failures = 0;
        let frame = {}, reason;
        try {
            frame = d.decode(this.key, v);
            if (!v || typeof v !== 'object' || !Number.isInteger(frame.code)) throw Error('Invalid payload');
            reason = s.available === false ? 'Unavailable' : d[this.key](v, t, o.speed(t), frame);
        } catch (_) {
            s.decode++;
            reason = 'Decode error';
            if (!d.track || (d.track.id === 'native') !== this.camera) d.clear();
        }
        o.diagnostics.receive(this.key, t, frame, reason || null, true);
    }
}
module.exports = { Connection, CAMERA, FORESIGHT };

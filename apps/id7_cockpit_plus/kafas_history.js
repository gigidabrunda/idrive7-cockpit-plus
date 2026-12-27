'use strict';
const fs = require('fs');
const path = require('path');

const counters = ['count', 'accepted', 'rejects', 'decode', 'attempts', 'successes', 'errors', 'retries'];
function totals(s) {
    const out = { alerts: s.alerts || 0 };
    for (const key of ['camera', 'native']) {
        out[key] = {};
        for (const name of counters) out[key][name] = s.sources[key][name] || 0;
    }
    return out;
}
function valid(report) {
    if (report === null) return true;
    const s = report.summary;
    return s && Number.isFinite(s.at) && s.sources.camera && s.sources.native &&
        Array.isArray(s.transitions) && Array.isArray(s.votes);
}
class History {
    constructor(ctx) {
        this.ctx = ctx;
        this.reset();
        if (!ctx.dataDir) return;
        this.file = path.join(ctx.dataDir, 'kafas-history.json');
        try {
            if (fs.statSync(this.file).size > 262144) throw Error('size');
            const h = JSON.parse(fs.readFileSync(this.file, 'utf8'));
            if (h.schema !== 1 || !valid(h.previous) || !valid(h.camera) || !valid(h.current) ||
                !Number.isSafeInteger(h.total.alerts)) throw Error('schema');
            for (const k of ['camera', 'native']) {
                for (const n of counters) if (!Number.isSafeInteger(h.total[k][n])) throw Error('counter');
            }
            this.data = h;
            this.base = h.total;
            // A process that disappeared without stop left a checkpoint.
            if (h.current) this.complete(h.current);
        } catch (e) {
            if (e.code !== 'ENOENT') ctx.log.warn('KAFAS history unreadable');
        }
    }
    reset() {
        this.data = { schema: 1, current: null, previous: null, camera: null,
            total: totals({ sources: { camera: {}, native: {} } }) };
        this.base = this.data.total;
        this.write();
    }
    lifetime(s) {
        const total = totals(s);
        total.alerts += this.base.alerts;
        for (const k of ['camera', 'native']) {
            for (const n of counters) total[k][n] += this.base[k][n];
        }
        return total;
    }
    complete(r) {
        this.data.previous = r;
        if (r.summary.sources.camera.count) this.data.camera = r;
        this.data.current = null;
    }
    save(s, completed) {
        this.data.total = this.lifetime(s);
        if (s.drove || s.sources.camera.count || s.sources.native.count) {
            s.votes = s.votes.slice(0, 10);
            const report = { summary: JSON.parse(JSON.stringify(s)), version: (this.ctx.spec || {}).version, frames: [], dropped: 0 };
            if (completed) this.complete(report);
            else this.data.current = report;
        }
        this.write();
    }
    write() {
        if (!this.file) return;
        if (this.writing) { this.dirty = true; return; }
        const file = this.file, tmp = file + '.tmp';
        this.writing = new Promise(resolve => {
            const done = err => {
                this.writing = null;
                this.failed = !!err;
                if (err) this.ctx.log.warn('KAFAS history write failed');
                if (this.dirty) { this.dirty = false; this.write(); }
                resolve(this.writing);
            };
            fs.writeFile(tmp, JSON.stringify(this.data), { mode: 0o600 }, e => {
                if (e) done(e);
                else fs.rename(tmp, file, done);
            });
        });
    }
}
module.exports = { History };

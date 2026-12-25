'use strict';
// Cockpit+ adaptation of the four-cell Cluster-apps panel. No independent readers.
const { formatTemp, formatPress } = require('./units');
const labels = {
    oilTempC: 'Oil', coolantTempC: 'Coolant', gearboxOilC: 'Gearbox', boostBar: 'Boost',
    rpm: 'RPM', engineKw: 'Engine', torqueNm: 'Torque', iatC: 'Intake', v12: 'Battery',
    soc12: '12V SOC', frangeKm: 'Fuel range', tpms: 'Tires', soc: 'HV SOC', hvKw: 'HV power',
};
const iceOnly = ['oilTempC', 'coolantTempC', 'boostBar', 'rpm', 'engineKw', 'torqueNm', 'iatC', 'frangeKm'];
function slots(s) {
    return [1, 2, 3, 4].map(i => s['infoSlot' + i])
        .filter((k, i, a) => Object.prototype.hasOwnProperty.call(labels, k) && a.indexOf(k) === i);
}
function readings(t, profile, units, s, now) {
    const times = t.sampleTimes || {};
    const fresh = (key, ttl) => Number.isFinite(times[key]) && now >= times[key] && now - times[key] <= ttl;
    const value = key => {
        if (key === 'engineKw') {
            const rpm = t.rpm, torque = t.torqueNm;
            return Number.isFinite(rpm) && Number.isFinite(torque) &&
                fresh('rpm', 2000) && fresh('torqueNm', 2000) && Math.abs(times.rpm - times.torqueNm) <= 500
                ? Math.round(rpm * torque * Math.PI / 30000) + ' kW' : null;
        }
        if (key === 'tpms') {
            const wheels = ['FL', 'FR', 'RL', 'RR'].map(c => {
                const p = t.tpms && t.tpms[c] && t.tpms[c].pressureBar;
                if (!fresh(c, 120000) || !Number.isFinite(p)) return '--';
                return units.pressUnit === 'bar' ? p.toFixed(1) : String(Math.round(p * 14.5038));
            });
            return wheels.some(w => w !== '--') ? [wheels.slice(0, 2).join('  '), wheels.slice(2).join('  ')] : null;
        }
        const n = key === 'hvKw' && 'measuredHvKw' in t ? t.measuredHvKw : t[key];
        const fast = ['rpm', 'torqueNm', 'boostBar', 'hvKw'].indexOf(key) >= 0;
        if (!Number.isFinite(n) || !fresh(key, fast ? 2000 : 60000)) return null;
        if (key.endsWith('C')) return formatTemp(n, units).text;
        if (key === 'boostBar') return formatPress(n, false, units).text;
        if (key === 'frangeKm') return units.distUnit === 'mi' ? Math.round(n / 1.609344) + ' mi' : Math.round(n) + ' km';
        if (key === 'v12') return n.toFixed(1) + ' V';
        return Math.round(n) + ({ rpm: '', torqueNm: ' Nm', hvKw: ' kW', soc: '%', soc12: '%' })[key];
    };
    const keys = slots(s);
    if (s.infoAuto) {
        const first = profile.isCold ? ['oilTempC', 'coolantTempC'] :
            (profile.isEv || profile.vehicleType === 'bev' ? ['hvKw', 'soc'] : ['rpm', 'boostBar', 'engineKw']);
        first.reverse().forEach(k => { if (keys.indexOf(k) >= 0) keys.unshift(keys.splice(keys.indexOf(k), 1)[0]); });
    }
    return keys.map(k => {
        const unsupported = (profile.vehicleType === 'bev' && iceOnly.indexOf(k) >= 0) ||
            (profile.vehicleType === 'ice' && (k === 'soc' || k === 'hvKw'));
        const v = unsupported ? null : value(k);
        return v === null && s.infoAuto ? null : {
            label: labels[k] + (k === 'tpms' ? ' ' + units.pressUnit : ''), text: v === null ? '--' : v,
        };
    }).filter(Boolean);
}
module.exports = { readings, slots };

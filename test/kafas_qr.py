"""After build:stub, run with Pillow and zxing-cpp installed on the host."""
import json
import pathlib
import subprocess
import sys
import tempfile

from PIL import Image
import zxingcpp

render = """
const base = './dist/id7_cockpit_plus/source/javascript/';
const { summarize, drawReport } = require(base + 'kafas_report');
const { Canvas } = require(base + 'kit/canvas');
const { Recorder, play } = require(base + 'kit/record');
const { KafasDiagnostics } = require(base + 'kafas_diagnostics');
const { Detector } = require(base + 'green_light');
const settings = { get: k => k === 'lightProfile' ? 'auto' : null };
const d = new KafasDiagnostics({ settings }, { live: { stage: 'D' }, sampleTimes: {} });
d.start(new Detector(settings, () => {}));
const t = d.since + 600000;
const c = d.sources.camera;
Object.assign(c, { subscribed: true, proxy: true, config: true, available: true, callback: 'Active',
    received: t, current: true, count: 1520, accepted: 1420, rejects: 100, retries: 2 });
Object.assign(d.sources.native, { config: false, status: 'Missing configuration', retries: 7 });
const frames = [0, 2].map((code, i) => {
    d.receive('camera', t - 500 + i * 400, { code, id: 34, x: 20, y: 1, arrow: 0, quality: 85 }, null);
    return c.last;
});
const summary = d.snapshot(t);
summary.votes = [{ count: 1, codes: { red: 0, green: 2 } }];
summary.lead = 1;
const out = {};
for (const kind of ['live', 'previous', 'camera', 'connection', 'recording', 'export']) {
    const report = summarize(kind, { summary, frames: ['recording','export'].includes(kind) ? frames : [],
        dropped: 0, version: require(base + 'kit/app-spec.json').version });
    const cv = new Canvas(1600, 520), rec = new Recorder(1600, 520, { textScale: 1 });
    drawReport(rec, report, x => x);
    play(rec.words(), cv);
    require('fs').writeFileSync(process.argv[1] + '/' + kind + '.png', cv.png());
    out[kind] = report.text;
}
console.log(JSON.stringify(out));
"""
with tempfile.TemporaryDirectory() as tmp:
    dest = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else tmp)
    dest.mkdir(exist_ok=True)
    for kind, text in json.loads(subprocess.check_output(['node', '-e', render, str(dest)])).items():
        image = Image.open(dest / (kind + '.png')).convert('RGB')
        assert zxingcpp.read_barcode(image).text == text
        assert 'Missing configuration' in text and 'Candidate R/Y/G 0/--/2' in text
        assert len(text.encode()) <= 560
        print(kind, len(text), 'bytes OK')

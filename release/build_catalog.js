#!/usr/bin/env node
// Build the standalone Cockpit+ app and its MGU Store catalog.
'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const zlib = require('zlib');
const childProcess = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const APP_DIR = path.join(ROOT, 'apps', 'id7_cockpit_plus');
const BUILD_PY = path.join(ROOT, 'vendor', 'cauliflowermossgrape-idrive7-apps', 'kit', 'tools', 'build.py');
const DIST_DIR = path.join(ROOT, 'dist');

function parseArgs(argv) {
  const opts = {
    repo: process.env.GITHUB_REPOSITORY || 'gigidabrunda/idrive7-cockpit-plus',
    tag: '',
    language: 'en',
    dryRun: false
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--repo' && argv[i + 1]) opts.repo = argv[++i];
    else if (a === '--tag' && argv[i + 1]) opts.tag = argv[++i];
    else if (a === '--language' && argv[i + 1]) opts.language = argv[++i];
    else if (a === '--dry-run') opts.dryRun = true;
  }
  return opts;
}

function sha256Buffer(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function sha256File(filePath) {
  return sha256Buffer(fs.readFileSync(filePath));
}

function findPython() {
  const candidates = [];
  if (process.env.PYTHON) candidates.push({ cmd: process.env.PYTHON, args: [] });
  if (process.platform === 'win32') {
    if (process.env.LOCALAPPDATA) {
      const localBin = path.join(process.env.LOCALAPPDATA, 'Python', 'bin', 'python.exe');
      if (fs.existsSync(localBin)) candidates.push({ cmd: localBin, args: [] });
    }
    candidates.push({ cmd: 'python', args: [] });
    candidates.push({ cmd: 'py', args: ['-3'] });
  } else {
    candidates.push({ cmd: 'python3', args: [] });
    candidates.push({ cmd: 'python', args: [] });
  }
  for (const c of candidates) {
    const res = childProcess.spawnSync(c.cmd, [...c.args, '--version'], { encoding: 'utf8' });
    if (res.status === 0 && /Python 3\./.test((res.stdout || '') + (res.stderr || ''))) {
      return c;
    }
  }
  throw new Error('Python 3 executable not found (set PYTHON env var or add python3 to PATH)');
}

function readTarEntries(tgzPath) {
  const gz = fs.readFileSync(tgzPath);
  const raw = zlib.gunzipSync(gz);
  const entries = new Map();
  let off = 0;
  while (off + 512 <= raw.length) {
    const hdr = raw.subarray(off, off + 512);
    off += 512;
    if (hdr.every((b) => b === 0)) break;
    const nameRaw = hdr.subarray(0, 100).toString('utf8').replace(/\0.*$/, '');
    const prefix = hdr.subarray(345, 500).toString('utf8').replace(/\0.*$/, '');
    const fullName = (prefix ? prefix + '/' + nameRaw : nameRaw).replace(/^\.\//, '');
    const sizeStr = hdr.subarray(124, 136).toString('utf8').replace(/\0.*$/, '').trim();
    const size = sizeStr ? parseInt(sizeStr, 8) : 0;
    const typeFlag = String.fromCharCode(hdr[156] || 48);
    const data = size > 0 ? raw.subarray(off, off + size) : Buffer.alloc(0);
    if (size > 0) {
      off += Math.ceil(size / 512) * 512;
    }
    if (typeFlag === '0' || typeFlag === '\0') {
      entries.set(fullName, Buffer.from(data));
    }
  }
  return entries;
}

function verifyPackage(stageDir, tgzPath, appSpec, production) {
  const entries = readTarEntries(tgzPath);
  const names = Array.from(entries.keys());
  const required = [
    'package/package.json',
    'package/manifest.json',
    'package/javascript/app.js'
  ];
  for (const r of required) {
    if (!names.includes(r)) {
      throw new Error(`Missing required file in OAP app package: ${r} (got ${names.slice(0, 8).join(', ')})`);
    }
  }
  if (production) {
    const layout = JSON.parse(entries.get('package/cluster-map-layouts.json')).layouts[0];
    const { host } = require('../apps/id7_cockpit_plus/fullview_mask');
    if (!entries.has('package/javascript/fullview_mask.js') ||
        host.layout !== appSpec.id + '/' + layout.name || host.w !== layout.w || host.h !== layout.h)
      throw Error('Missing or inconsistent FullView layout');
    const { CAMERA, FORESIGHT } = require('../apps/id7_cockpit_plus/kafas_connection');
    const spec = JSON.parse(entries.get('package/javascript/kit/app-spec.json'));
    const proxies = JSON.parse(entries.get('package/manifest.json')).proxies;
    if (spec.version !== appSpec.version || !spec.optional[CAMERA] || !spec.optional[FORESIGHT] ||
        proxies[CAMERA].instances !== '1' || proxies[FORESIGHT].instances !== '1' ||
        !proxies[CAMERA].broadcasts.includes('RecognitionTrafficLightCamera') ||
        proxies[FORESIGHT].attributes.displayForesight !== 's') throw Error('Invalid KAFAS signal manifest');
    const pkg = JSON.parse(entries.get('package/package.json'));
    if (pkg.name !== appSpec.id || pkg.version !== appSpec.version || pkg.mguAppStartType !== 'autostart' ||
        pkg.oapAppSettings.someipManifest !== 'manifest.json' ||
        proxies['de.bmw.infotainment.vehicle.Vehicle2'].attributes.statusCarSpeed2 !== 'rs')
      throw Error('Invalid background app settings or speed subscription');
    const kit = path.dirname(path.dirname(BUILD_PY));
    if (!fs.readFileSync(path.join(kit, 'platform/permissions.json')).equals(entries.get('package/permissions.json')))
      throw Error('Incorrect platform permissions');
    for (const [iface, fields] of Object.entries(appSpec.signals)) {
      if (!/^Green Light Alert/.test(fields._optional)) continue;
      const proxy = proxies[iface];
      if (!spec.optional[iface] || !proxy || proxy.instances !== (fields._instances || '1'))
        throw Error('Missing Green Light service ' + iface);
      for (const [field, access] of Object.entries(fields)) {
        if (!field.startsWith('_') && proxy.attributes[field] !== access) throw Error('Missing ' + field);
      }
      for (const method of fields._methods || []) {
        if (!proxy.methods.includes(method)) throw Error('Missing ' + method);
      }
    }
    const files = ['green_light.js', 'light_service.js', 'light_map.js', 'LICENSE-road-sight.txt',
      'kafas_connection.js', 'kafas_history.js', 'kafas_diagnostics.js', 'kafas_report.js',
      'road_services.js', 'road_collector.js', 'road_flatten.js', 'road_mapstore.js', 'road_osm.js', 'road_position.js'];
    for (const file of files) {
      if (!fs.readFileSync(path.join(APP_DIR, file)).equals(entries.get('package/javascript/' + file)))
        throw Error('Missing or changed ' + file);
    }
    if (!entries.get('package/javascript/app.js').includes("require('./light_service')") ||
        !fs.readFileSync(path.join(kit, 'runtime/signals.js')).equals(entries.get('package/javascript/kit/signals.js')))
      throw Error('Unexpected Green Light startup or runtime');
  }
  const hasSdk = names.some((f) => f.includes('oap-sdk'));
  if (hasSdk) {
    throw new Error('Release package must not bundle @oap/sdk (check --omit-sdk)');
  }
  const sourcePkgPath = path.join(stageDir, 'source', 'package.json');
  if (fs.existsSync(sourcePkgPath) && appSpec && appSpec.id) {
    const pkg = JSON.parse(fs.readFileSync(sourcePkgPath, 'utf8'));
    if (pkg.name !== appSpec.id) {
      throw new Error(`Package name mismatch: ${pkg.name} !== ${appSpec.id}`);
    }
  }
  return {
    size: fs.statSync(tgzPath).size,
    entryCount: names.length,
    entries: names
  };
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  const appManifest = JSON.parse(fs.readFileSync(path.join(APP_DIR, 'app.json'), 'utf8'));
  const tag = opts.tag || `v${appManifest.version}`;
  const py = findPython();

  fs.mkdirSync(DIST_DIR, { recursive: true });

  // Build an OAP app without the head unit SDK.
  const buildArgs = [...py.args, BUILD_PY, '--app-root', ROOT, '--language', opts.language, '--omit-sdk', appManifest.id];
  const buildRes = childProcess.spawnSync(py.cmd, buildArgs, { cwd: ROOT, encoding: 'utf8' });
  if (buildRes.status !== 0) {
    throw new Error(`build.py failed:\n${buildRes.stdout || ''}\n${buildRes.stderr || ''}`);
  }

  const appStageDir = path.join(DIST_DIR, appManifest.id);
  const appTgzName = `${appManifest.id}@${appManifest.version}.tgz`;
  const appTgzPath = path.join(DIST_DIR, appTgzName);
  if (!fs.existsSync(appTgzPath)) {
    throw new Error(`Expected tarball not produced: ${appTgzPath}`);
  }
  const appVerified = verifyPackage(appStageDir, appTgzPath, appManifest, true);

  const iconName = `${appManifest.id}.png`;
  const iconSrc = path.join(APP_DIR, 'icon.png');
  const iconDest = path.join(DIST_DIR, iconName);
  fs.copyFileSync(iconSrc, iconDest);

  const iconSha = sha256File(iconDest);
  const appTgzSha = sha256File(appTgzPath);
  const appTgzSize = fs.statSync(appTgzPath).size;
  const baseReleaseUrl = opts.tag ? `https://github.com/${opts.repo}/releases/download/${tag}` : '.';

  const allComponents = [
    {
      id: appManifest.id,
      kind: 'app',
      title: appManifest.title,
      description: appManifest.description,
      texts: {
        'zh-CN': {
          title: 'Cockpit+ 驾驶舱增强',
          description: 'BMW iDrive 7 全开源仪表全屏导航与驾驶舱套件：原生托管 1632x720 CarPlay/高德/百度全屏地图，内置 5AU 顶部车道引导、居中转向卡、底部 ETA 胶囊、运动数字车速、右侧媒体/行程/胎压卡片与 HUD 导航（简/繁体中文与英文界面）'
        },
        'zh-TW': {
          title: 'Cockpit+ 駕駛艙增強',
          description: 'BMW iDrive 7 全開源儀錶全螢幕導航與駕駛艙套件：原生託管 1632x720 CarPlay/高德/百度全螢幕地圖，內建 5AU 頂部車道引導、居中轉向卡、底部 ETA 膠囊、運動數字車速、右側媒體/行程/胎壓卡片與 HUD 導航（簡/繁體中文與英文介面）'
        }
      },
      author: appManifest.author,
      version: appManifest.version,
      artifact: {
        name: appTgzName,
        size: appTgzSize,
        sha256: appTgzSha,
        url: `${baseReleaseUrl}/${appTgzName}`
      },
      uninstallable: true,
      mguHmi: appManifest.mguHmi || ['ID7'],
      requires: appManifest.requires || {},
      icon: iconName,
      iconSha256: iconSha
    }
  ];

  const catalog = {
    schema: 2,
    components: allComponents
  };

  const mguStoreMeta = {
    apps: {
      [appManifest.id]: {
        title: appManifest.title,
        description: appManifest.description,
        author: appManifest.author,
        icon: iconName,
        iconSha256: iconSha
      }
    }
  };

  fs.writeFileSync(path.join(DIST_DIR, 'catalog.json'), JSON.stringify(catalog, null, 2) + '\n', 'utf8');
  fs.writeFileSync(path.join(DIST_DIR, 'mgu-store.json'), JSON.stringify(mguStoreMeta, null, 2) + '\n', 'utf8');

  console.log(`[build_catalog] Built ${appTgzName} (${appTgzSize} B, ${appVerified.entryCount} files, sha256=${appTgzSha.slice(0, 12)}...)`);
  console.log(`[build_catalog] Schema 2 catalog.json (${allComponents.length} components) & mgu-store.json written for ${opts.repo} @ ${tag}${opts.dryRun ? ' (dry-run)' : ''}`);
}

if (require.main === module) {
  main();
}

module.exports = {
  readTarEntries,
  verifyPackage,
};

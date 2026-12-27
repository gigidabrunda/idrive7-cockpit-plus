<img src="apps/id7_cockpit_plus/icon.png" width="76" align="right" alt="Cockpit+">

# Cockpit+ for BMW iDrive 7 (`id7_cockpit_plus`)

**BMW iDrive 7 (MGU / KOMBI4 + HUD) FullView Navigation & Digital Cockpit Suite**

> [!NOTE]
> **Real-Vehicle Verified (`v0.9.30` / upstream `v0.9.29`)**: Transparency-feathered FullView map projection, OEM-style Center Small Map (`0x100` map + Cockpit+ right BC widgets), zoomed Pure Stock mode, GPU-accelerated speedometer (sport fonts + optional speed offset), hardware-verified `0x40` BC stalk detection (100% immune to flash-to-pass high-beam and turn signals), adaptive BEV/PHEV/ICE & anti-blackbox protection, BDC sleep guard, and `zh-CN` / `zh-TW` / `en` localization have been verified on **BMW iDrive 7 (MGU + KOMBI4 + CarPlay)**. Always back up your configuration and **never uninstall `mgu-store` or `mgu-deploy`**.

**Cockpit+** is an open-source, read-only UDS **BMW iDrive 7 (MGU / KOMBI4 + HUD)** FullView navigation and digital cockpit suite packaged for **MGU Store (Releases feed)**. Adding **`gigidabrunda/idrive7-cockpit-plus`** delivers `1632px` CarPlay / Android Auto cluster projection alongside calibrated KOMBI4 & HUD widgets.

### KAFAS Live Diagnostics in v0.9.34

Enable **Green Light Alert** and choose **Auto**. For a silent test, switch off the Gong and both displays. Drive normally, shift to Park and open **Green Light Alert → KAFAS Live Diagnostics → Previous Drive + QR**. No recording or JSON extraction is required. **Connection Diagnostics + QR** distinguishes configuration, proxy, subscription, availability and reception. See the [M440i field guide](docs/kafas.md) and [upstream audit](docs/kafas-upstream-audit.md). Vehicle signal availability remains unverified.

### Optional widgets in v0.9.31

**Cluster Info Bar** and **Green Light Alert** are off by default. Open either from the main menu. Pick up to four readings in display order or enable the light indicator independently on the cluster and HUD. Each widget has its own size, position and background opacity. The Turn Card keeps priority. Pure Stock releases the cluster panel.

These additions have only been tested in software. The light indicator can miss or misidentify a signal. Always check the actual traffic light and road. See the [configuration, verification results and G23 checklist](docs/optional-widgets.md).

### Fork Changes (`gigidabrunda/idrive7-cockpit-plus` v0.9.30)

- **FullView Startup Host-Anchor Fix (upstream #34)**: Keeps a 2×2 fully transparent (`alpha = 0`) anchor layer on `panel` (`0x203`) whenever `fullview_dials` is active, so FullView initializes automatically on startup even when all optional widgets and alerts are disabled.
- **Reliable Post-Call FullView Recovery (upstream #31)**: Hardens `ConnectivityAggregator` call-state decoding (`decodeCallState`) for negative/terminal strings and out-of-range enum codes, adds 5-second state polling, and restores FullView cleanly after a call ends.
- **`Yield cluster during phone calls` Toggle (`phoneCallYield`)**: Added under **General** (`true` by default) so users can choose whether Cockpit+ yields the cluster to the native BMW call card or keeps FullView visible during phone calls.
- **One-Click Upstream Sync (`Sync from Upstream & Release`)**: GitHub Actions workflow to merge updates from `Hyperionism/idrive7-cockpit-plus`, run the full verification suite, and rebuild all 5 MGU Store release artifacts.

### Key Features

- **Three Streamlined Map Modes** (single unified selector, no redundant slot toggle):
  1. **`FullView Map (fullview_dials`, default)**: Uses `cluster-render 2.9.11`'s **transparency-first analytic KOMBI4 bezel SDF shader** for smooth, natural dial blending and gentle bottom clearance, with preset and custom **`28..160 px`** feather widths, auto-enabling the GPU speedometer, right-wing BC cards, turn card, ETA pill, and outer vitals.
  2. **`Center Small Map (center_panel)`**: Unhosts the map cleanly to BMW's native `0x100` trapezoid slot with the native OEM digital speed readout while keeping **Cockpit+'s self-drawn right BC cards, top turn card, bottom ETA pill, and outer vitals** active on `0x203`.
  3. **`Pure Stock Map (native)`**: Releases `panel 0x203` completely for genuine stock `0x100` map (with `waze-on-cluster 2.9.8`'s ~1.33x centered zoom crop) and stock `0x200` BC card, while HUD (`0x323`) remains active.
- **GPU-Accelerated Speedometer**:
  - Uses `cluster-render`'s native GPU text layer (4-byte aligned R8 glyph atlas) + event-driven `statusCarSpeed2` updates for crisp, low-latency speed readouts.
  - Configurable **Sport Italic / Sport Bold / OEM** fonts, **4 size scales**, and optional **speed display offset compensation** (OEM curve or manual ±km/h).
- **Rock-Solid Right-Wing BC Widget**:
  - Media card (album art & continuous lyrics), trip/powertrain, 4-wheel TPMS with smart anomaly alerts, and PHEV charging finish prognosis.
  - Strict hardware-verified **bit `0x40` (64)** BC stalk edge detection completely eliminates false triggers from flash-to-pass (`0x04`), turn indicators, steady high beam, HBA, and long-press trip resets, paired with a 5-second anti-flicker hold for transient CarPlay voice/packet drops.
- **Customizable Glass Plates, Sizing & Position Studio**:
  - Multiple translucent glass / minimal backdrop plate styles across all widgets; independent turn-card text and backdrop toggles; scalable ETA and turn cards; in-car **Widget Position Studio (`LAYOUT_POS`, `2 / 10 / 30 px`)**.
- **Adaptive Vehicle & Anti-Blackbox Protection**:
  - Auto-detects **BEV / PHEV / ICE** and cluster variants (including coded M-cluster) to protect `GEAR_WIN` automatically, alongside oil/coolant temps, `D1–D8` gear, HVAC-colored cabin temp, read-only DSC brake/regen bar, and 12V/HV SoC.
- **HUD (`0x323`) & Apple Maps Pure Map-Only Mode**:
  - CJK street & highway exit banner, lead-car headway, 3-line vitals, vector HUD navigation that yields on OEM junction mini-maps, and pure map-only Apple Maps routing without duplicate grey cards.

### Components

| Component | Kind | Version | Purpose |
| :--- | :--- | :--- | :--- |
| **`cluster-render`** | Tool | `2.9.11` | RAMSES 19 + Dcsm2 cluster/HUD compositor with `1632x720`, `host_layers`, native GPU text layers & transparency-feathered KOMBI4 bezel SDF shader |
| **`waze-on-cluster`** | Tool | `2.9.8` | FullView CarPlay / AA H.264 decoder (`1632x720`, `--safe 560x500+536+110`, standby keep-alive, centered `0x100` zoom crop) + HUD projection |
| **`robertn_waze_cluster`** | App | `0.7.1` | *Maps on Cluster* iDrive UI (recognizes `1632x720` FullView patching) |
| **`cockpit-fullview`** | Tool | `1.1.0` | Reversibly repairs conflicting `cluster-render.local.conf` overrides and disables overlapping native C++ pods |
| **`id7_cockpit_plus`** | App | `0.9.34` | **Cockpit+**: alpha-feathered FullView, OEM-style `0x100` Center Small Map + BC cards, GPU speedometer + offset, `0x40` BC cycling, Efficiency & Vehicle Health BC widgets, adaptive vehicle/anti-blackbox, `zh-CN`/`zh-TW`/`en`, HUD nav, Position Studio, startup/call recovery fixes & `phoneCallYield` toggle |

### Install via MGU Store (Releases Feed)

1. Connect the head unit to Wi-Fi / hotspot and open **MGU Store → Sources**.
2. Add a **Releases** source:
   ```text
   gigidabrunda/idrive7-cockpit-plus
   ```
3. Install **`Cockpit+` (`id7_cockpit_plus`)** (auto-resolves `cluster-render`, `waze-on-cluster`, and `cockpit-fullview`) and **`Maps on cluster` (`robertn_waze_cluster`)**.
4. Reboot iDrive once (hold the volume knob for ~30 seconds).

> [!IMPORTANT]
> - **Never uninstall `mgu-store` or `mgu-deploy`.**
> - **Before installing or updating**, if you previously added `Hyperionism/idrive7-cockpit-plus` or any other source that provides `cluster-render` or `waze-on-cluster`, please **remove those other sources in MGU Store → Sources and keep only `gigidabrunda/idrive7-cockpit-plus`** (among sources carrying those components), then install/update cleanly without version conflicts.

### Local Build & Test

```sh
python3 vendor/cauliflowermossgrape-idrive7-apps/kit/tools/build.py --app-root . --stub-sdk id7_cockpit_plus
REQUIRE_DIST=1 node test/run_tests.js
node test/fullview_companion_test.js
npm run bench
```

---

## Credits & License

- Forked from [`Hyperionism/idrive7-cockpit-plus`](https://github.com/Hyperionism/idrive7-cockpit-plus).
- Built upon [`chyiz/idrive7-cluster-plus`](https://github.com/chyiz/idrive7-cluster-plus), [`cauliflowermossgrape/idrive7-apps`](https://github.com/cauliflowermossgrape/idrive7-apps), and [`robertnisipeanu/idrive-apps`](https://github.com/robertnisipeanu/idrive-apps).
- `id7_cockpit_plus`, `waze-on-cluster`, `robertn_waze_cluster`: **GPL-3.0-only / GPL-3.0-or-later**
- `cluster-render` client/protocol/kit: **MPL-2.0**; service: **GPL-3.0-or-later**

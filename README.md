<img src="apps/id7_cockpit_plus/icon.png" width="76" align="right" alt="Cockpit+">

# Cockpit+ for BMW iDrive 7 (`id7_cockpit_plus`)

**BMW iDrive 7 (MGU / KOMBI4 + HUD) FullView Navigation & Digital Cockpit Suite**

> [!WARNING]
> Experimental **0.9.35** on `experiment/upstream-fullview`. The new mask has only been tested in software. Verify the speed display, dials and warning visibility while parked before driving. Use Pure Stock if the panel looks wrong.

This branch builds one Cockpit+ app. It uses the original [idrive-apps](https://github.com/robertnisipeanu/idrive-apps/tree/fde3b8c19a9be1e347c74876f7919c2b3504c736) components. The bundled MPL-2.0 JavaScript client is copied from that revision. No native patch or companion tool is installed by Cockpit+.

### KAFAS Live Diagnostics in v0.9.34

Enable **Green Light Alert** and choose **Auto**. For a silent test, switch off the Gong and both displays. Drive normally, shift to Park and open **Green Light Alert → KAFAS Live Diagnostics → Previous Drive + QR**. No recording or JSON extraction is required. **Connection Diagnostics + QR** distinguishes configuration, proxy, subscription, availability and reception. See the [M440i field guide](docs/kafas.md) and [upstream audit](docs/kafas-upstream-audit.md). Vehicle signal availability remains unverified.

### Optional widgets in v0.9.31

**Cluster Info Bar** and **Green Light Alert** are off by default. Open either from the main menu. Pick up to four readings in display order or enable the light indicator independently on the cluster and HUD. Each widget has its own size, position and background opacity. The Turn Card keeps priority. Pure Stock releases the cluster panel.

These additions have only been tested in software. The light indicator can miss or misidentify a signal. Always check the actual traffic light and road. See the [configuration, verification results and G23 checklist](docs/optional-widgets.md).

### Key Features

- **Three Streamlined Map Modes** (single unified selector, no redundant slot toggle):
  1. **FullView Map** requests `id7_cockpit_plus/fullview` at 1632×720, offset 144,0 on panel 0x203. A non-exclusive overlay at z = -1000 multiplies underlying RGBA by the KOMBI4 aperture, beneath the widgets. The renderer must advertise host layers, host layouts and custom blending, then report the effect shown before the app hosts the map. The 28–160 px fade uses fixed geometry because the effect cannot read the video's brightness. It affects lower layers in the same rectangle. Check for unintended clipping with other panel apps disabled first.
  2. **`Center Small Map (center_panel)`**: Unhosts the map cleanly to BMW's native `0x100` trapezoid slot with the native OEM digital speed readout while keeping **Cockpit+'s self-drawn right BC cards, top turn card, bottom ETA pill, and outer vitals** active on `0x203`.
  3. **`Pure Stock Map (native)`**: Releases `panel 0x203` completely for genuine stock `0x100` map and stock `0x200` BC card, while HUD (`0x323`) remains active.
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

### Switching from 0.9.34

1. Park, save screenshots of settings and keep a separate copy of the previous release. Removing an app deletes its local data. Leave Store, updater and mgu-deploy installed. The original tools require mgu-deploy 0.8.35 or newer.
2. Under Installed, remove old Cockpit+, its FullView Companion, the old Maps on cluster app, then waze-on-cluster 2.9.8 and cluster-render 2.9.11. Stop if another app depends on either tool. Follow any restart prompts. The old versions satisfy numeric minimums but lack the upstream layout protocol.
3. Use the test USB only. Copy the extracted mgu-repo folder to the stick root. Under Sources check for the USB catalogs, select All sources, then install Maps on cluster 0.11.7 from robertnisipeanu/idrive-apps. Check cluster-render 0.11.5 and waze-on-cluster 0.21.5. Install Cockpit+ 0.9.35 from USB. The [Store guide](https://github.com/robertnisipeanu/mgu-store#offline-usb-stick) covers USB discovery.
4. Restart the head unit, select Instrument cluster → Central display area → Map view and reconnect the phone. Select FullView Map. The layout is negotiated on phone connection. Check both edges, day/night modes, call recovery, Center and Pure Stock. Stock zoom and standby now follow upstream defaults. On Android Auto use 5 GHz for this layout.
5. To roll back, unplug the test USB. Remove Cockpit+, Maps on cluster, waze-on-cluster and cluster-render in that order, respecting dependency checks. Use the separate rollback USB or the previous release source to install Cockpit+ 0.9.34 with the companion and 2.x tools, then Maps on cluster 0.7.1. Restart and reconnect. Settings must be restored separately.

### Build and test

```sh
npm run build:stub
REQUIRE_DIST=1 npm test
node release/build_catalog.js
# Optional integration checks with upstream checkouts
make -C "$IDRIVE_APPS/native/cluster-render" build/host/host_service
node test/upstream_host.js "$IDRIVE_APPS/native/cluster-render/build/host/host_service"
node test/check_mask.js > dist/check-mask.html
# Open dist/check-mask.html in a WebGL browser.
node "$MGU_STORE/deploy/mgu-install.js" usb-repo /Volumes/STICK "$PWD/dist" github:robertnisipeanu/idrive-apps
```

The catalog lists only the production app. Avoid copying the entire dist directory, which may also contain older builds. The branch workflow uploads a build artifact without publishing to the production Store feed.

## Credits & License

- Forked from [`Hyperionism/idrive7-cockpit-plus`](https://github.com/Hyperionism/idrive7-cockpit-plus).
- Built upon [`chyiz/idrive7-cluster-plus`](https://github.com/chyiz/idrive7-cluster-plus), [`cauliflowermossgrape/idrive7-apps`](https://github.com/cauliflowermossgrape/idrive7-apps), and [`robertnisipeanu/idrive-apps`](https://github.com/robertnisipeanu/idrive-apps).
- `id7_cockpit_plus`, `waze-on-cluster`, `robertn_waze_cluster`: **GPL-3.0-only / GPL-3.0-or-later**
- `cluster-render` client/protocol/kit: **MPL-2.0**; service: **GPL-3.0-or-later**

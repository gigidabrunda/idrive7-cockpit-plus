# Optional Cockpit+ widgets

Cockpit+ 0.9.31 adds two optional widgets to the 0.9.30 fork. Both features default to off. No separate Cluster Functions app, map host, renderer or coding change is required.

## Configuration

Open **Cluster Info Bar** or **Green Light Alert** on the main screen. The master switch and General display target still apply. For precise adjustments, use the Position Studio shortcut in either screen, choose a step, then move or cycle size. Stored offsets can be clamped or shifted at render time to keep space for existing widgets. Position reset clears offsets. Defaults reset the corresponding section only. Light defaults also clear learning.

**Info Bar** uses Value 1 through Value 4 in order. Off and repeated selections leave no extra cells. Auto Mode prioritizes selected warm-up temperatures when cold, battery power and charge in EV operation, and RPM, boost and power otherwise. It drops missing readings. Manual mode shows `--` when a reading is missing or expired. A missing wheel also shows `--`. Tire pressures are front over rear with left and right columns. Temperature, pressure and distance use the existing vehicle/unit settings.

| Reading | Input and freshness |
| --- | --- |
| Oil, coolant, gearbox, intake | SignalHub temperatures, up to 60 s |
| RPM, torque, boost | Crankshaft and display data, up to 2 s |
| Engine power | kW from RPM × crank torque × π / 30000, both fresh and within 500 ms |
| 12 V voltage and charge, fuel range, HV charge | Vehicle, diagnostic or IPC readings, up to 60 s |
| HV power | Measured IPC or UDS kW, up to 2 s. Needle estimates excluded |
| Tires | Per-wheel pressure, up to 120 s |

The bar shares the existing polling schedule. Selecting voltage, intake or transmission temperature may activate the corresponding demand flag. No additional UDS loop is used. Some change-only sources can expire while steady. EV-only readings generally remain empty on an ICE car.

The default four-cell bar starts at the Turn Card reference (760, 18 on the standard layout). Toggle the Turn Card separately in **Cluster Nav & Speed Layout**. Existing visible layers, including Turn Card and ETA, take priority. The new widgets move vertically or hide if the reserved space is occupied. Native mode allows the enabled light or preview while keeping the Info Bar off. The HUD light uses only the upper right pocket with no active route, mini-map, Waze HUD or HUD yield. Existing smart alerts take priority. Opacity changes the plate only.

**Green Light Alert** uses the Cluster Functions 0.14.1 detector. A steady green shows the current color. GO highlights a qualifying transition. The visual timer, display switches and optional Gong do not change detector state. The Park preview and schema-checked Test Gong are separate. Check the [field guide](kafas.md) and [detection limits](kafas-upstream-audit.md). Verify the actual signal yourself.

## Implementation and upstream sync

| Changed files | Purpose |
| --- | --- |
| `apps/id7_cockpit_plus/app.json`, `main.js` | Optional manifest entries, settings, screens, Studio, lifecycle and previews |
| `signals.js`, `info_bar.js` in the same directory | Timestamp existing readings, share demand and format cells |
| `media_tracker.js` | Keep a fresh accepted cover when the first player metadata repeats the same HMI title and artist. CI exposed a timing-dependent failure in the existing cover test. |
| `green_light.js` | Detector, learning and Gong |
| `light_service.js`, `kafas_connection.js` | Lifecycle, presentation and subscription diagnostics |
| `kafas_history.js` | Automatic local summaries and lifetime counters |
| `overlay_renderer.js`, `optional_widgets.js` | Single render hook after existing layers, placement, drawing, cached uploads and cleanup |
| `vendor/cauliflowermossgrape-idrive7-apps/kit/runtime/locales/zh-CN.json` and `zh-TW.json` | Simplified and Traditional Chinese strings |
| `bench/run-app.js`, `bench/ui.html` | Preview buttons routed through the actual RHMI actions |
| `test/run_tests.js`, `test/optional_widgets_test.js` | Built settings checks and regression cases |
| `README.md`, `CHANGELOG.md`, `docs/optional-widgets.md` | Usage and validation |

The experimental branch requires cluster-render 0.11.17 and waze-on-cluster 0.21.17. See the [upstream audit](kafas-upstream-audit.md) for source and license details. The following bench notes cover the earlier widget rollout.

## Verification

Baseline after the stub build was 44 application tests plus 9 companion tests. Version 0.9.34 passed 64 application tests plus 9 companion tests locally on Node 24. With Pillow and zxing-cpp installed, run `python3 test/kafas_qr.py` after building to render and decode the six report types. The suite checks Node 8 syntax restrictions. Actual MGU Node 8.16.2 execution is pending.

```sh
npm run build:stub
REQUIRE_DIST=1 npm test
npm run build:release
node release/build_catalog.js --repo gigidabrunda/idrive7-cockpit-plus --dry-run
```

Both builds and the Schema 2 package/catalog verification passed. The bench used simulated manual telemetry in Park. Its RGBA layers showed the Turn Card at y=18, the bar at y=120 and the light at y=202 with navigation. Without navigation the 130% bar returned to y=18. Checked transparent and partial plates, all four tire positions, compact cluster and enlarged HUD previews, and Pure Stock panel release. No protocol errors were reported. Detection and Gong calls were tested with fixtures. The bench has no native SOME/IP or vehicle audio.

## 2021 BMW M440i G23, USDM iDrive 7

After review and approval, use a passenger or recorded diagnostics for any observations while driving. Never rely on the alert to decide when to move.

- [ ] In Park, record the software level and existing preferences. Verify upgrade persistence and startup with both features off.
- [ ] Compare oil, coolant, transmission, boost, RPM, tire pressures and range with available vehicle data. Verify US units and missing HV readings. Confirm the gearbox and gear window remain legible.
- [ ] Preview each display in daylight and darkness. Check all sizes, plate opacity, Studio movement, resets, BC cycling, TPMS, media, Redline and Speed Limit coexistence.
- [ ] Check three map modes, 5AU guidance, ETA, phone-call yield and recovery, HUD ownership and native warnings. Confirm no panel claim in Pure Stock.
- [ ] Check whether either optional service actually provides frequent data. Leave sound off while verifying Auto learning and observed red-to-green changes. Check multiple lights, arrows, cross traffic, missing data, movement and duplicate suppression. Disable on any false positive.
- [ ] In Park, verify the installed Gong schema and test playback once. Check that sound can be disabled independently.
- [ ] Verify renderer recovery, restart persistence, lock, sleep and wake. Confirm no extra diagnostic activity while locked. Recheck original behavior after disabling both features.

See the [0.13.0 comparison](kafas-upstream-audit.md) and [automatic previous-drive reporting guide](kafas.md). Manual recording is optional.

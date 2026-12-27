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

The default four-cell bar starts at the Turn Card reference (760, 18 on the standard layout). Toggle the Turn Card separately in **Cluster Nav & Speed Layout**. Existing visible layers, including Turn Card and ETA, take priority. The new widgets move vertically or hide if the reserved space is occupied. Both panel widgets are suppressed in Pure Stock. The HUD light uses only the upper right pocket with no active route, mini-map, Waze HUD or HUD yield. Existing smart alerts take priority. Opacity changes the plate only.

**Green Light Alert** requires fresh speed, Drive and less than 1 km/h. Visual outputs, optional red and yellow states, and automatic Gong are separate. Alert duration is a maximum of 1–8 seconds. Loss of fresh input or departure cancels it early. The displayed label describes a light and gives no instruction to proceed. A 15-second preview in Park at zero speed shows a labeled sample without sound. Test Gong requires the feature enabled, fresh zero speed and Park. A successful request does not prove audible playback.

### Detection and limits

- BMW display events use repeated red, yellow and green indications. Right-turn sign variants cannot trigger a green alert. Fresh BMW light indications take priority over raw objects. A transition cannot combine sources.
- Raw camera recognition starts after driving above 3 km/h. It requires a single consistent ID, a plain lamp, usable position (0.5–80 m ahead, within 2.5 m laterally), and repeated observations at least 300 ms apart. Missing speed, report gaps over 1 s, competing plausible objects, jumps and unknown manual colors cancel tracking. A different ID clearly over 12 m to the side is ignored within upstream placement bounds. Repeat alerts are suppressed for 10 s.
- Auto learns only after a stable red for at least 4 s, optional intermediate color, confirmed change and departure. A matching sequence must lead alternatives by two votes. Only the winning mapping persists under `_lightCodes`. Manual A uses red 1 or 2 and green 3. Manual B uses red 0 and green 2. Use manual profiles only with verified vehicle codes. Reset learning after camera or software changes.
- The original Road page checks downloaded OpenStreetMap squares when available. Cockpit+ has no such tile store. Map validation is unavailable here. There is no last-object fallback when position is unknown. Geometry cannot establish lane relevance with certainty. Cross traffic, camera errors and undocumented firmware differences remain risks. An absent service or change-only report stream can leave the feature silent.
- The optional IGPCommand proxy checks the installed requestGong schema for SINGLE (0) and SAMPLE_GONG (16), then sends symbolic enums and sample identifier 208. Incompatible schemas fail closed. No vehicle control or location modification is involved.

## Implementation and upstream sync

| Changed files | Purpose |
| --- | --- |
| `apps/id7_cockpit_plus/app.json`, `main.js` | Optional manifest entries, settings, screens, Studio, lifecycle and previews |
| `signals.js`, `info_bar.js` in the same directory | Timestamp existing readings, share demand and format cells |
| `media_tracker.js` | Keep a fresh accepted cover when the first player metadata repeats the same HMI title and artist. CI exposed a timing-dependent failure in the existing cover test. |
| `green_light.js` | Detector, learning and Gong |
| `kafas_connection.js` | Per-source subscriptions, availability and retry |
| `kafas_history.js` | Automatic local summaries and lifetime counters |
| `overlay_renderer.js`, `optional_widgets.js` | Single render hook after existing layers, placement, drawing, cached uploads and cleanup |
| `vendor/cauliflowermossgrape-idrive7-apps/kit/runtime/locales/zh-CN.json` and `zh-TW.json` | Simplified and Traditional Chinese strings |
| `bench/run-app.js`, `bench/ui.html` | Preview buttons routed through the actual RHMI actions |
| `test/run_tests.js`, `test/optional_widgets_test.js` | Built settings checks and regression cases |
| `README.md`, `CHANGELOG.md`, `docs/optional-widgets.md` | Usage and validation |

Keep the three new modules and recheck the render hook, manifest entries, settings prefixes, timestamp sources and translations when syncing. No workflow changes. The current upstream head `9d4670e` has a README conflict handled by the sync workflow's existing keep-fork rule. No sync or release action was dispatched. Renderer dependencies remain cluster-render 2.9.11, waze-on-cluster 2.9.8 and cockpit-fullview 1.1.0.

Adapted from Robert Nisipeanu's [Cluster Functions 0.10.4](https://github.com/TheoneLT83/Cluster-apps/tree/5e570618c54e7533aba48476cd5510a1ecc3d260/apps/robertn_waze_cluster/app) (GPL-3.0-or-later, used under GPLv3). Protocol references include [alexp50's Gong request](https://github.com/alexp50/bmw-apps/blob/fa86a68652bbb6460ecd0482e66a8d9a4759ca5b/apps/green_light_alert/controller.js) and [schema checks](https://github.com/alexp50/bmw-apps/blob/fa86a68652bbb6460ecd0482e66a8d9a4759ca5b/components/cluster-light-keeper-helper/files/keeper.js) (MIT).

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

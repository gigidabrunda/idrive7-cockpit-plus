# Green Light Alert audit for experimental 0.9.37

Compared [Cockpit+ 0.9.36](https://github.com/gigidabrunda/idrive7-cockpit-plus/commit/0652d1786b2db073d86d869ea22617e3c031a33b) with [Cluster Functions 0.14.1](https://github.com/TheoneLT83/Cluster-apps/tree/97f1a1dbafda240d0a634e6a395228147c339dad/apps/robertn_waze_cluster). The older audit below describes 0.9.34 and does not define the new behavior.

## Source and integration

The port copies Robert Nisipeanu’s green_light.js and light_map.js under GPL-3.0-or-later, using the GPLv3 option for this GPL-3.0-only app. The six Road Sight modules (collector, flatten, mapstore, osm, position and services) retain Raslin777’s MIT headers and LICENSE-road-sight.txt. The package includes these notices and OpenStreetMap attribution. No map tiles ship with the app.

| Area | 0.9.36 | 0.9.37 |
| --- | --- | --- |
| Speed | Drive, fresh speed under 1 km/h, zero for automatic Gong | Real Vehicle2.statusCarSpeed2 at 1/64 km/h per unit, invalid 65535 ignored, shared with SignalHub. No gear or one-second timeout. Known speed at most 10 km/h for display and GO. Camera requires prior movement above 3 km/h. Ten seconds over threshold or without speed forgets the light. |
| Geometry | Stable integer ID 0–254, one candidate, no jumps over 3 m longitudinal or 1 m lateral, 0.5–80 m ahead and 2.5 m lateral | One-second object cache, missing ID keyed as −1. Placed when X is over 0.5 through 150 m and absolute Y at most 60 m. Within 12 m laterally minimize absolute Y plus 0.02 X plus 100 for arrows. Plain includes missing, 0 and 255. No quality gate. Without placed objects prefer the latest lit report, then latest report. Unplaced green resists mixed reports for 1.5 s. |
| BMW | Prefer fresh BMW, disallow mixed sources, repeat reports, discard 17/18, disarm on long yellow | 12 red, 13 red-yellow, 14 yellow, 15–18 green. Immediate, shared memory in arrival order. Red and red-yellow arm for 120 s. Green can display without GO. |
| Timing | One-second track freshness, confirmation on both sources, display duration used in detector | Camera confirmation after at least 300 ms with reports no more than 5 s apart. Hold camera 5 s and BMW 120 s. GO lasts 4 s with 10 s quiet. Upstream 500 ms timer plus event handling. Visual duration is independent. |
| Mapping | Hardcoded red lists, whole-sequence votes and restricted green codes | A green 3 and off 0/15, B green 2 and off 15. Other lit codes infer red. Unknown Auto excludes 0/2/3/15. Code 15 removes an object. Eight recent runs, up to 2 s between matching reports, 4 s stop below 1 km/h, departure above 3, latest run within 1.5 s, optional intermediate up to 3.5 s. Independent two-vote leads persist. |
| Map | No local collector | Upstream held position members and local map store. Explicit false vetoes camera confirmation and learning. Missing position, heading or tile gives unknown. Position expires after 5 s, answer reused for 4 s. No Road page or online tile downloader. Equivalent data includes identical map coverage. |

The two light interfaces remain instance 1. The previous connection manager opened independent proxies, treated a getter as diagnostic only, polled availability and rebuilt connections on loss or gaps. The detector now awaits TrafficSignDisplayControl.watch for displayForesight (s), registers availability before subscription, and processes installed getter results with a 3000 ms timeout. An initial availability callback and isAvailable can each cause a read. Next come TrafficLightRecognitionFrontCameraLegacy proxy, RecognitionTrafficLightCamera broadcast and availability, then IGPCommand.requestGong. No camera getter, second listener or independent retry clock. Provider transitions keep the same watchers. Opt-in watch observations expose swallowed failures.

Cockpit+ keeps its shared native queue, master and feature switches, lock cleanup, manual reconnect, optional sound and silent diagnostics. Disabling releases proxies and a subsequent enable opens a fresh session. Upstream stops the timer and retains watches. Profile changes use the dynamic code selector. The Park-only Gong test keeps symbolic schema checks. Automatic Gong uses upstream numeric arguments when enabled. Upstream HUD and map alert layers are replaced by Cockpit+ panel and HUD layers at z 14, separate from the FullView mask socket at z −1000. Display target, call, navigation, priority alert and placement rules still apply. Native allows the enabled light without requesting a map host.

## Verification

Run from the project root with CLUSTER_REF pointing to a checkout of the pinned reference.

```sh
npm run build:stub
REQUIRE_DIST=1 npm test
node test/upstream_green_light.js "$CLUSTER_REF"
node test/green_differential.js "$CLUSTER_REF"
node test/store_branch.js
node test/upstream_contract.js /path/to/idrive-apps
node test/upstream_host.js /path/to/idrive-apps/native/cluster-render/build/host/host_service
python3 test/kafas_qr.py
```

The 54 upstream checks use original HUD and Roads fixtures and local detector and map files. The differential runner compares the packaged adapter with a separate reference instance at every step. Offline CI pins the detector digest. Former tests expecting single-ID rejection, a gear gate, isolated getter results, timer-based retries, per-source red memory and mandatory Native light suppression now check upstream outcomes or the explicit Native overlay exception. The host without a SOME/IP module reports proxy failure before config lookup. The packaged binding test injects getter, provider and subscription failures separately.

A unit catalog can trim optional signals. The build now rejects a partial light manifest. Check the reported service if a Store build fails. Platform permissions match the reference. BMW generates per-unit interface JSON during installation. Only vehicle tests can confirm catalog support, availability, callback cadence, actual light selection, sound, sleep behavior and physical layer visibility. See [the field guide](kafas.md).

---

## Historical KAFAS source and package audit for 0.9.34

## Evidence

Compared Cockpit+ main aa31475 (0.9.33) against [Cluster Functions 0.10.4](https://github.com/TheoneLT83/Cluster-apps/tree/5e570618c54e7533aba48476cd5510a1ecc3d260/apps/robertn_waze_cluster) and [0.13.0](https://github.com/TheoneLT83/Cluster-apps/tree/3296876cb35e5c57d585bbbf046a3d97c8f17ec8/apps/robertn_waze_cluster). Remote HEAD still resolved to 3296876cb35e5c57d585bbbf046a3d97c8f17ec8 at review. The latest repository release by time was for Drive Recorder. Checked both robertn_waze_cluster release tarballs, their manifest, package settings and JavaScript against the source diff. Also checked [alexp50's controller](https://github.com/alexp50/bmw-apps/blob/a49a27e0641c06c4f0dfb6739166e917dcd328b1/apps/green_light_alert/controller.js) and its app.json. It uses the same two members, with different source priority.

The two upstream releases have identical green_light.js, light_map.js and kit/runtime/signals.js. The packaged files under javascript/ have matching SHA-1 fingerprints across both downloads, respectively 73343af1bb0f417fe65f1010b220c45365f6883c, 6678c20d980759d9d987b97d0091a0db97210a14 and 1b4176bf584f8993cb68d5ab64d64a7a6a8de7e4. The test change adds blink_clock.js to the staging list. Running tools/test_green_light.js from the new checkout passed 54 checks. No later upstream KAFAS algorithm fix emerged.

## Acquisition path

| Item | Upstream and local findings |
| --- | --- |
| BMW display | de.bmw.dass.driverassistanceapplications.TrafficSignDisplayControl, instance "1", field displayForesight, attribute "s". The new upstream also requests displayDriverAssistanceLongitudinal for unrelated assistance UI. |
| Front camera | de.bmw.environmentalmodel.TrafficLightRecognitionFrontCameraLegacy, instance "1", broadcast RecognitionTrafficLightCamera. No getter. |
| Configuration | Both optional in source. kit/tools/build.py converts signals to manifest.json proxies. With a local catalog it can prune optional entries. The Store archive carries the manifest and permissions.json, with optional reasons now also copied into kit/app-spec.json because the outer .mgu meta.json is outside the Store archive. The release verifier checks both subscriptions and versions. |
| Installation | The host kit expects BMW-generated per-interface JSON in the installed app's someipInterfaces directory, with a someipdefs fallback. Dots become underscores. These installed files and the unit's master catalog are unavailable here. A packaged declaration cannot confirm installation or provider presence. No permission or instance guesses were added. |
| Startup | Both packages autostart. kit/runtime/mgu.js calls background before the RHMI screen path, including screenless starts. Upstream main.js starts LightMap and GreenLight when a display wants them. Cockpit+ starts SignalHub and runs lights.update on the background model tick (250 ms plus immediate updates). Its switches allow silent diagnostics. No second UI subscription. |
| SDK | Upstream has no separate app/signals.js for these lights. Both kits use fresh setImmediate ticks for serialized native setup. Cockpit+ retains its priority queues and variadic broadcast forwarding. Local app signals.js owns speed, stage and lock. The lamp handler consumes the first struct, as upstream does. Enum wrappers value and _value, strings and numbers are supported. |

Upstream awaits watch for Foresight before camera proxy/on/onAvailable. watch registers availability first, fetches getter-enabled fields when up and subscribes to notifications. It swallows individual subscribe rejections after logging, merges reads with events and may fetch twice. In 0.9.33 both sources used proxy/on followed by availability. There was no initial read, staged error reporting or recovery inside a detector session. A failed subscribe could leave a proxy until stop. Errors in decoding or the detector prevented the counter from incrementing. Ordinary rejected frames already counted. Session resets could erase all evidence. These are confirmed software defects. None identifies the physical reason for the reported zeroes.

0.9.34 keeps independent setup with explicit proxy handles. Foresight follows watch ordering and checks installed fields.displayForesight.getter before one getValue with a 3000 ms timeout. The manifest only requests notifications. An initial cached code is diagnostic only and a newer event wins. Camera uses upstream order. An opt-in strict availability registration exposes failures, while a five-second local isAvailable check can observe a missed provider transition. Failed native init releases its partial proxy. A registered subscription remains useful if the availability callback fails. Availability and events are separate observations.

The existing background tick runs independent retries from 2 s doubling to 120 s, offset by 750 ms for BMW. Stable availability or data resets backoff. Known provider loss invalidates the affected epoch. A delayed initial provider can come up on its existing subscription. Manual reconnect or a tick gap over 30 s rebuilds both. Lock, disable and cleanup invalidate callbacks and cancel retries. A running native call that never settles could still stall the shared SDK queue. Reissuing concurrent native calls would be unsafe. No retry follows silence alone. [Drive Recorder d350df0](https://github.com/TheoneLT83/Cluster-apps/commit/d350df0d5cdafc7612e489eece220ab7f8dfb7fa) informed the gap check, retry spacing and epoch handling. Its camera cookies and ECU operations do not apply here.

## Signal decisions

| Case | Cluster Functions | Cockpit+ 0.9.34 |
| --- | --- | --- |
| Camera | 1 s object cache, X over 0.5 through 150 m, lateral limit 12 m, score absolute Y + 0.02 X with arrow penalty 100. Falls back to recent unplaced objects and a 1.5 s green hold against mixed reports. | A separate placed ID more than 12 m aside and within upstream position bounds can no longer interrupt the central track. It cannot refresh the winner. No scoring tie-break among plausible candidates. Keep a single stable ID 0–254, X over 0.5 through 80 m, absolute Y at most 2.5 m, plain 0/255, positive quality if supplied. Reject missing geometry, arrows, jumps and competing central IDs. |
| Foresight | 12 red, 13 red-yellow, 14 yellow, 15–18 green. | Fresh BMW takes priority. Treat 13/14 as intermediate yellow. Exclude right-sign variants 17/18. Never join sources. |
| Timing | Camera confirmation 300 ms, camera hold 5 s, slow threshold 10 km/h, red memory 120 s, GO 4 s and quiet 10 s. | Both sources require repeated observations 300 ms apart, fresh within 1 s, Drive below 1 km/h and confirmed red before green. Intermediate over 3.5 s disarms. Maximum display 1–8 s, quiet 10 s. Camera needs prior motion above 3 km/h. |
| Codes | A green 3, B green 2, broader non-green inference. Learns per-color votes from eight recent runs, 4 s stop, intermediate up to 3.5 s and two-vote margin. | Manual A red 1/2, B red 0. Auto votes for a complete compatible sequence after departure above 3 km/h with the same stop and margin. Unknown or unconfirmed colors cannot alert. Existing saved profile format retained. |

The local observer records before filtering, separates decode errors and rejections, and retains session evidence across reconnects. Prior-drive storage uses the settings data directory. Reports use the existing local canvas and byte-mode QR encoder. No vehicle movement commands or new Gong operations.

## Map decision

Upstream light_map.js depends on road_services, road_collector, road_position, road_mapstore and road_osm. Road Sight downloads 0.05-degree OpenStreetMap squares via Overpass. A bounding box discloses an area even without exact coordinates. Cached tiles work offline. Missing position, direction or local square yields unknown. The check covers 150 m ahead, 15 m behind and 18 m sideways with 5 s position expiry, 4 s reuse and up to 16 cached light lists. The store budgets up to 12 MiB of a 20 MiB allowance before other constraints. Memory varies with node density. Neither US nor Georgia is excluded by the geometry. Actual coverage and lamp completeness on either road network are unverified.

Cockpit+ lacks this store, positioning pipeline and a privacy-preserving tile distribution channel. No download, position collection or Road Sight code was imported. Detector.map.ahead(t) is an optional veto for future offline data. Only explicit false rejects a camera candidate. Any distribution would need review of the upstream GPL and MIT notices, OpenStreetMap attribution and ODbL obligations. Existing GPL attribution remains in optional-widgets.md.

## Other changes reviewed separately

0.10.5 removed extendedLaneGuiding for installation compatibility. Cockpit+ already omits it. Later releases changed HUD detection, blink timing, display pages, renderer versions and stale phone-call handling. 0.13.0 lowers the Info Bar for the M layout, caches shading and skips repeated drawing. These depend on different layouts and renderers. Existing local call recovery, Info Bar placement, cached layers and FullView dependency pins are retained. No logo, dashboard or map redesign is included.

## Remaining checks

Verify installed config, provider offers, payload shape, callback cadence and sleep recovery on the specific US M440i. A change-only stream may never confirm a color. Reception without learning may reflect geometry, missing telemetry or camera codes. A silent connection alone cannot establish market restrictions or equipment support. See [field procedure](kafas.md).

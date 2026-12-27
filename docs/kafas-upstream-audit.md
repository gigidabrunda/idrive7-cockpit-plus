# KAFAS source and package audit for 0.9.34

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

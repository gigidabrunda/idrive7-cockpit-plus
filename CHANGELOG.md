# Changelog

## 0.9.38 (experimental)

- Require cluster-render 0.11.17 and waze-on-cluster 0.21.17. Updated the bundled renderer client to the same upstream revision.

## 0.9.37 (experimental)

- Ported Cluster Functions 0.14.1 Green Light Alert, including BMW getter handling, camera scoring, shared red memory, per-color learning and the local map check. See [the comparison](docs/kafas-upstream-audit.md).
- Kept the cluster and HUD controls, preview, optional Gong and offline reports. GO highlights a transition. A steady green alone can appear without a previous red.
- Added candidate, map and renderer diagnostics. Enabled the light overlay in Native mode without starting a map host. FullView and its native versions are unchanged.
- The Store build reports an error if a unit catalog would remove a Green Light Alert interface. Hardware support remains unverified.

## 0.9.36 (experimental)

- FullView retries rejected mask and map requests after 1 second, doubling the delay up to 30 seconds. The main screen shows a temporary warning until recovery. Switching out of FullView clears the delay.
- Auto speed checks the producer status on every draw and speed update. Where filesystem notifications are available, it also hides the overlay when status disappears or stops confirming panel video between draws.
- Updated the required cluster-render and waze-on-cluster versions to 0.11.6 and 0.21.6 for the iDrive 7 map colour fix.

## 0.9.34

- Added independent camera and BMW Foresight recovery, manual reconnect, guarded initial field reads and callback counts before decoding.
- Added automatic session summaries, lifetime counts, separate diagnostic reset and three offline QR reports. Existing recordings, exports and saved camera profiles remain compatible.
- Prevented clearly distant lateral objects from interrupting a valid central lamp. Ambiguous signals still suppress alerts.
- Added production signal manifest checks. Application ID, native dependencies, autostart and Store feed remain unchanged. [US M440i test procedure](docs/kafas.md) and [upstream comparison](docs/kafas-upstream-audit.md).

## 0.9.33

- Added frozen KAFAS reports for a live snapshot, the last recording and the last diagnostic export. Each report includes an offline QR code with a plain-text summary.

## 0.9.32

- Added KAFAS Live Diagnostics to the Green Light Alert and Diagnostics menus, with separate camera and BMW Foresight counters, report age, raw object data and last rejection reasons.
- Exposed Auto learning votes, leading and saved codes, detector state and the last ten raw transitions.
- Added a bounded ten-minute signal recorder and local JSON export. No new subscriptions or dependency versions.

## 0.9.31

- Added an opt-in Cluster Info Bar with four ordered telemetry slots and vehicle-aware Auto Mode.
- Added an opt-in Green Light Alert with independent cluster and HUD indicators, guarded BMW Gong requests and camera profile learning.
- Added three Widget Position Studio targets, parked previews, resets and Chinese UI translations. Existing settings and dependency versions remain in place.
- Fixed a timing issue with fresh album artwork when HMI and CarPlay both report the same song.

See [validation and equipment limits](docs/optional-widgets.md) before evaluating on a vehicle. Earlier fork changes are recorded in the [README](README.md).

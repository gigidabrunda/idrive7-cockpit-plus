# Changelog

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

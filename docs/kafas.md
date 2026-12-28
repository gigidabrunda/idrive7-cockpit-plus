# KAFAS Live Diagnostics · Cockpit+ 0.9.37 experimental

## First drive on a USDM M440i

1. While parked, enable Cockpit+ and **Green Light Alert**. Select **Auto**. Leave **BMW Gong**, **Show on Cluster** and **Show on HUD** off for silent observation. The detector still runs. No coding or extra app is needed.
2. Drive normally through several intersections. The background service counts both sources even with the screen closed. Recording is optional. Let a passenger observe or wait until parked. Never use the display to decide when to move.
3. Shift to Park after driving. Open **Green Light Alert → KAFAS Live Diagnostics → Previous Drive + QR**. Check the UTC timestamp. Photograph the complete screen straight on, including the white border. Also capture **Connection Diagnostics + QR** before any manual reconnect.
4. If both counters stay at zero, open **Connection Diagnostics → Reconnect KAFAS Services** once while parked. Wait for setup, then capture the connection report again. This ends the session and reopens the light, position and Gong connections on the background tick. Check again after normal locking and unlocking. Include **Last Active Camera Session + QR** if available. State whether the car was freshly started or waking up and whether you saw the BMW traffic light display.
5. For extra detail, optionally select **Start / stop signal recording** before a drive and again in Park. **Export diagnostics** saves a separate file. Neither action is required to share a report.

## Automatic history

The session starts with the detector. A shift to Park after Drive makes the session available immediately as **Previous Drive + QR**. Returning to Drive in the same detector session continues its counters. Stop or lock finalizes it. A startup without Drive or callbacks cannot replace a useful report. **Last Active Camera Session + QR** keeps the last completed session with camera callbacks, including rejected data. **Lifetime Statistics** includes the current run. Decode errors are a subset of rejections. Alerts count detector transitions, independent of audible playback.

The app saves bounded summaries in data/kafas-history.json by temporary file and rename approximately once a minute during use, at Park and on stop. A restart can recover the last checkpoint. Abrupt power loss can lose recent activity. Invalid history is ignored. History follows the settings directory through updates that preserve app data. **Lifetime Statistics → Reset Diagnostic Statistics → Confirm statistics reset** clears automatic summaries and counters and restarts an enabled detector. It preserves learned profiles and separate recordings and exports.

## Connection Diagnostics

Read camera and BMW separately. The signs in order show configuration, proxy, subscription and provider. Plus means yes, minus means no, question mark means unknown. Callback describes availability registration. Times are UTC. Errors remain available through the current session. Save a report before reconnecting.

| Status | Interpretation |
| --- | --- |
| Off / Connecting / Reconnecting | Check the master and alert switches and lock state. The BMW watch starts before camera setup. |
| Missing configuration | The installed interface configuration or expected member could not be loaded. Check installation and the unit's catalog. |
| Proxy failed / Subscription error | The native client failed to initialize or the member subscription failed. Check the error and reconnect manually after correcting the problem. |
| Unavailable / Waiting for provider / Provider unknown | A negative availability observation, no answer yet, or no reliable availability evidence, respectively. |
| Connected, waiting for data | Provider and subscription are up. No callbacks observed on this connection yet. |
| Receiving data / All reports rejected | Callbacks arrived. Check decode errors, rejection reasons and learning. Accepted includes pending observations. |
| Previously receiving, now silent | No new callback for over ten seconds. Silence alone does not restart a healthy subscription. |

If camera counts increase, check raw codes and **Learning progress**. Look for a rising vote count after qualifying stops and a lead of two. Compare saved codes with independent observations of the through signal, including after restart. If the counters remain zero across drives, the installed configuration, firmware, equipment, regional behavior and provider cadence need vehicle-specific investigation. The interface name alone cannot establish support.

## Sharing a report while parked

Photograph the frozen screen or scan the QR with a phone reader that supports plain text. Copy the result into a message. No network or file access is needed. Press Back and reopen to refresh.

**Live snapshot + QR** captures current session counters and learning without saving a file. **Last recording + QR** reads the last completed recording. **Last export + QR** reads the latest diagnostic export. Saved reports include the most frequent raw camera codes and a sample from a stop in Drive when available. Session counts and recent changes can include events before recording started. The QR contains a summary in English. Full frame history stays in the local JSON files.

## Reading the screen

| Field | What it tells you |
| --- | --- |
| Front camera | Raw KAFAS reports. A rising message count confirms receipt. Connected with zero messages only indicates service availability. |
| BMW Foresight | Separate BMW display events. These feed the same red memory as the camera. A getter response also counts when the installed field supports it. Foresight alone cannot establish raw camera support. |
| Lights, ID and code | Distinct camera IDs with a valid raw code within one second, then the last reported ID and color code. The detector scores competing objects, including arrows. |
| Distance, lateral offset, arrow, quality | Last camera report, including rejected objects. Positions are in meters. Raw arrow 0 and 255 are treated as plain lamps. Missing fields display as `--`. |
| Profile and learning | Effective red, yellow and green codes. Votes count qualifying departures in this session. Lead compares the top two green codes. Red and intermediate votes are tallied independently. A two-vote lead selects each code. |
| Current signal and detector alert | Selected source, interpreted color, confirmation and armed state. A confirmed green without a prior confirmed red does not trigger an alert. Display settings, HUD yield and Gong availability are independent. |
| Selected code / Score / Map | The actual winner returned by the detector. A blank score can indicate unplaced fallback. Map + means a nearby light, − means a veto and ? means unknown. |
| GO / Cluster / HUD / Map mode | Last GO time in UTC, current renderer layer states and active host mode. Hidden can mean disabled, yielded or no free space. Submitted awaits renderer feedback. Only shown confirms a layer acknowledgment. |
| Last rejection | Most recent rejected report per source, including the code and age. Later accepted reports do not clear this historical row. Check the age before interpreting it. |
| Last 10 transitions | Newest first in UTC. Raw changes within one second for the same camera ID or the same BMW source. These include unconfirmed and rejected changes. Colors appear only when both endpoints had mappings at receipt. |

The screen refreshes about twice per second while open. Reports older than one second are marked stale. An unavailable provider, missing speed, or a change-only signal stream can prevent detection. Subscription error means the app could not set up the interface. It does not prove that the car lacks a camera.

**Learned** means a mapping was saved. Verify it against the actual through light at several intersections, including independent observations after a restart. A blank yellow value is possible when the camera never reported a qualifying intermediate code. If mapping is incorrect, disable alerts and use **Reset learned camera profile** while parked. Resetting learning, disabling the detector, locking the car or restarting ends the session. Saved codes survive normal restarts. See [detector limits](optional-widgets.md).

## Separating detection and display

GO is a change indication. Always check the actual light, lane and road. The upstream detector can combine sources, accept arrows and show green without GO. The duration setting controls the visual emphasis. Red-yellow uses the yellow presentation option. The underlying GO window is four seconds. A light remains visible until the detector clears or replaces its color.

In a JSON export, compare `summary.emitted` with `summary.rendered` for the latest GO. A missing or older rendered time means there was no observed acknowledgment while highlighted. Check `output.clusterStatus`, `hudStatus`, `requestedMode`, `mode`, `hosted`, `retrying` and `fullViewOverlay`. Acknowledgment cannot prove physical visibility. Each recorded frame includes decoded fields, a result and GO status. Camera frames also include the selection and latest map answer. The summary includes the upstream state, last color, confirmation window and individual vote totals.

The original scalar profile in `_lightCodes` seeds the first run. New profiles and explicit resets use `_upstreamLightCodes` so a rollback retains the original. The map check uses local Road Sight squares under `data/map`. Cockpit+ does not download them or share the Cluster Functions app directory. With no square the detector proceeds on camera evidence.

## Local files

- `data/kafas-recording.json` is written on stop, after ten minutes, or when the detector stops. Stop manually before shutting down so the asynchronous write can finish.
- `data/kafas-diagnostics.json` is written by **Export diagnostics** without ending an active recording. Without a recording, the export still includes the summary and recent history.
- Each filename is replaced on its next successful save. An interrupted write can leave the previous file in place. Check the timestamp and the on-screen result. No automatic upload or USB transfer occurs.
- The app retains the most recent 6,000 reports from both sources combined. The JSON includes a dropped count, session summary, votes, history and ordered frames. Times are Unix milliseconds. Speed is in km/h. A null result indicates no explicit rejection, including pending or learning observations. It does not mean permission to proceed.
- The recording contains timestamps, vehicle speed, gear stage, relative object positions and signal values. It excludes GPS coordinates, images, VIN and media metadata. Review the file before sharing.

# KAFAS Live Diagnostics · Cockpit+ 0.9.33

## First drive on a USDM M440i

1. While parked, enable Cockpit+ and **Green Light Alert**. Select **Auto**. Leave **BMW Gong**, **Show on Cluster** and **Show on HUD** off for silent observation. The detector still runs. No coding or extra app is needed.
2. Open **Green Light Alert → KAFAS Live Diagnostics**. The same screen is under **Live Telemetry & Diagnostics**. Select **Start / stop signal recording** once. Check that the status changes to **Recording**. You can leave the screen.
3. Drive normally. Have a passenger observe the page or review the recording afterwards. Never use an indicated color to decide when to move. A signal can belong to a different lane.
4. In Park, select **Start / stop signal recording** again if still recording. Wait for the saved filename. Choose **Export diagnostics** to save a snapshot with the latest learning state. Select **Last recording + QR** or **Last export + QR** to review the corresponding file directly on the display.

## Sharing a report while parked

Photograph the frozen screen or scan the QR with a phone reader that supports plain text. Copy the result into a message. No network or file access is needed. Press Back and reopen to refresh.

**Live snapshot + QR** captures current session counters and learning without saving a file. **Last recording + QR** reads the last completed recording. **Last export + QR** reads the latest diagnostic export. Saved reports include the most frequent raw camera codes and a sample from a stop in Drive when available. Session counts and recent changes can include events before recording started. The QR contains a summary in English. Full frame history stays in the local JSON files.

## Reading the screen

| Field | What it tells you |
| --- | --- |
| Front camera | Raw KAFAS reports. A rising message count confirms receipt. Connected with zero messages only indicates service availability. |
| BMW Foresight | Separate BMW display events. These take priority when fresh. Foresight alone cannot establish raw camera support. |
| Lights, ID and code | Distinct camera IDs with a valid raw code within one second, then the last reported ID and color code. More than one ID can prevent recognition. |
| Distance, lateral offset, arrow, quality | Last camera report, including rejected objects. Positions are in meters. Raw arrow 0 and 255 are treated as plain lamps. Missing fields display as `--`. |
| Profile and learning | Effective red, yellow and green codes. Votes count qualifying departures in this session. Lead is the best sequence's advantage over its nearest competitor. A lead of two stores the mapping. A tie has no leading candidate. |
| Current signal and detector alert | Selected source, interpreted color, confirmation and armed state. A confirmed green without a prior confirmed red does not trigger an alert. Display settings, HUD yield and Gong availability are independent. |
| Last rejection | Most recent rejected report per source, including the code and age. Later accepted reports do not clear this historical row. Check the age before interpreting it. |
| Last 10 transitions | Newest first in UTC. Raw changes within one second for the same camera ID or the same BMW source. These include unconfirmed and rejected changes. Colors appear only when both endpoints had mappings at receipt. |

The screen refreshes about twice per second while open. Reports older than one second are marked stale. An unavailable provider, missing speed, or a change-only signal stream can prevent detection. Subscription error means the app could not set up the interface. It does not prove that the car lacks a camera.

**Learned** means a mapping was saved. Verify it against the actual through light at several intersections, including independent observations after a restart. A blank yellow value is possible when the camera never reported a qualifying intermediate code. If mapping is incorrect, disable alerts and use **Reset learned camera profile** while parked. Changing profile, resetting learning, disabling the detector, locking the car or restarting ends the session. Saved codes survive normal restarts. See [detector limits](optional-widgets.md).

## Local files

- `data/kafas-recording.json` is written on stop, after ten minutes, or when the detector stops. Stop manually before shutting down so the asynchronous write can finish.
- `data/kafas-diagnostics.json` is written by **Export diagnostics** without ending an active recording. Without a recording, the export still includes the summary and recent history.
- Each filename is replaced on its next successful save. An interrupted write can leave the previous file in place. Check the timestamp and the on-screen result. No automatic upload or USB transfer occurs.
- The app retains the most recent 6,000 reports from both sources combined. The JSON includes a dropped count, session summary, votes, history and ordered frames. Times are Unix milliseconds. Speed is in km/h. A null result indicates no explicit rejection, including pending or learning observations. It does not mean permission to proceed.
- The recording contains timestamps, vehicle speed, gear stage, relative object positions and signal values. It excludes GPS coordinates, images, VIN and media metadata. Review the file before sharing.

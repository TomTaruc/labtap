# LabPilot User Guide

## Interface Overview

LabPilot opens in Chrome's native Side Panel so it stays visible beside your laboratory without permanently covering the Skillable instructions pane. Whenever opening or resizing the Side Panel changes the browser viewport, LabPilot automatically detects the layout change and recalibrates desktop coordinates.

### Sections in the Side Panel

1. **Header**: Shows `LabPilot`, live laboratory detection status (`Lab Detected` / `No Lab Tab`), and the **Settings** button.
2. **Lab Information**: Displays current laboratory title, active VM & visual screen state, current instruction page (`Page X of Y`), remaining lab timer, and the **Automation Mode** selector.
3. **Current Task**: Shows the active instruction, intended action, expected result, and live verification evidence.
4. **Controls**:
   - **Start**: Starts an automation session from the *current* instruction page (works on partially completed labs).
   - **Pause / Resume**: Pauses between actions and resumes from the saved checkpoint.
   - **Stop**: Immediately cancels in-flight actions, releases held keys/buttons, detaches `chrome.debugger`, and generates a completion report.
   - **Next Step**: Executes and verifies a single planned step.
   - **Retry**: Retries a failed or needs-review task after you adjust state.
   - **Reanalyze Screen**: Re-captures DOM instructions and guest desktop OCR/vision state and rebuilds the current page plan.
   - **Recalibrate Desktop**: Recomputes virtual desktop bounds, DPR, zoom, and letterboxing, flashing a brief diagnostic overlay.
   - **Review Progress**: Opens the Completion & Verification Report modal with JSON export.
   - **Return Control**: Immediately detaches the debugger and clears overlays so you have uninterrupted manual control.
5. **Progress**: Verified, Remaining, Failed, and Review counts plus percentage bar.
6. **System & Backend Status**: Real health status (never displays `Connected` unless `GET /health` succeeded), OCR engine, Vision provider, CDP attachment status, virtual desktop renderer, and calibration status.
7. **Activity Log**: Timestamped, credential-redacted trace of actions, targets, verification outcomes, and error details.

## Automation Modes

- **Mode 1 — Full Automation**: Automatically reads instructions, executes authorized DOM and guest VM steps, verifies outcomes, and advances pages. Automatically pauses when confirmation is required (such as `End Lab`, final assessed submissions, or after 3 failed recovery attempts).
- **Mode 2 — Assisted Automation** (default): Displays an **Action Approval Required** banner before each step showing the exact action, target, machine, and expected result. Click **Approve & Execute** to proceed or **Pause** to hold.
- **Mode 3 — Observation & Review**: Analyzes instructions and guest state, populates the task list and progress report, and performs **zero** mouse or keyboard actions.

## Emergency Stop

Press **`Ctrl+Shift+X`** at any time to immediately trigger an emergency stop:
- Cancels all pending backend requests.
- Releases any held modifier keys or mouse buttons via CDP.
- Detaches `chrome.debugger` from the lab tab.
- Clears calibration overlays and switches state to `STOPPED`.

## Starting Mid-Lab

LabPilot never assumes a lab starts on Page 1. Open any page (e.g., Page 3 of 11), click **Reanalyze Screen** or **Start**, and LabPilot reads the active page number, skips already-checked checkboxes, and plans only remaining steps for that page.

# Known Limitations

1. **Live Cengage / Skillable Compatibility Not Yet Executed Against a Live Session**:
   - All extension, backend, CV/OCR, and CDP canvas automation workflows have been verified against the local Skillable / Cengage simulator (`simulator/`) using real Chromium, real `chrome.debugger`, and real RapidOCR/OpenCV.
   - Because no live authenticated Cengage MindTap / `labclient.labondemand.com` session was available in this build environment, **Live Compatibility Tests (Section 13E) are explicitly marked `Not tested`**. Minor CSS selector tuning for live Skillable DOM classes may be needed on first live run (LabPilot includes multi-selector fallbacks and `Reanalyze Screen` / `Recalibrate Desktop` to accommodate layout variations).
2. **Cross-Origin Iframe Canvas Capture**:
   - If a live Skillable lab embeds the VM canvas inside a strict cross-origin iframe, direct `canvas.toDataURL()` is blocked by browser same-origin policy. LabPilot automatically falls back to CDP `Page.captureScreenshot` (full-tab capture + coordinate scaling), which requires `chrome.debugger` attachment.
3. **Branded Chrome CLI Automation Flag**:
   - Chrome 137+ disables `--load-extension` from CLI in branded Google Chrome builds. Users load the unpacked extension normally via `chrome://extensions` → **Load unpacked** (works normally), while automated Playwright E2E tests launch Playwright's Chromium binary.
4. **Complex Graphical Guest Applications Without Clear Text Labels**:
   - Offline deterministic mode relies on RapidOCR text matching, OpenCV contour/layout heuristics, and optional template matching. Unlabeled custom icons inside guest OS applications may require Assisted Automation approval or enabling a local/external multimodal vision provider in Settings.
5. **External AI Provider Credentials**:
   - Antigravity credentials are not shared with the generated extension. External Gemini-compatible API reasoning is disabled by default and requires explicit user opt-in and user-supplied API key in LabPilot Settings.
6. **Non-US Keyboard Layouts on Guest OS**:
   - CDP `Input.dispatchKeyEvent` maps standard US-QWERTY virtual key codes. Unusual guest keyboard layouts may shift special punctuation characters; LabPilot mitigates this by preferring Skillable's built-in **Type Text** controls whenever present.

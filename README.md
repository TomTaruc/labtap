# LabPilot

**LabPilot** is a locally installed Google Chrome Extension (Manifest V3) paired with an authenticated local Python FastAPI computer-vision and OCR backend (`127.0.0.1:8765`) built to automate authorized **Cengage MindTap** virtual laboratory activities running in the **Skillable / Lab on Demand** (`labclient.labondemand.com`) environment.

## Key Capabilities

- **Dual-Side Understanding**: Reads and operates both the right-side Skillable Instructions/Resources/Settings DOM pane (including scrollable text, checkboxes, Type Text controls, and Settings dialogs) and the left-side streamed virtual desktop (`<canvas>`, `<video>`, or nested iframe) for Windows and Linux guest VMs.
- **Chrome DevTools Protocol (CDP) Guest Input**: Uses `chrome.debugger` (`Input.dispatchMouseEvent`, `Input.dispatchKeyEvent`) strictly scoped to the selected laboratory tab, with dynamic coordinate mapping across DPR, browser zoom, viewport resizing, letterboxing, and iframe offsets.
- **Offline Computer Vision & Local OCR**: Powered by OpenCV, Pillow, and RapidOCR (`rapidocr-onnxruntime`) — detects black/loading screens, login screens, UI controls, terminal windows, and verifies every action via visual change diffing and OCR evidence.
- **Three Automation Modes**:
  1. **Full Automation**: Executes authorized routine steps, verifies outcomes, navigates pages, and pauses when human input is required.
  2. **Assisted Automation**: Proposes each step, highlights the target, and waits for user approval before executing.
  3. **Observation & Review**: Reads instructions, inspects guest VM state, and reports remaining tasks without sending mouse or keyboard input.
- **Safety & Scope Controls**: Minimum required permissions, strict `127.0.0.1` backend binding, Bearer token authentication, automatic credential redaction in logs/reports/SQLite/AI payloads, bounded retry with backoff, emergency stop (`Ctrl+Shift+X`), and explicit confirmation before ending a lab or submitting assessed work.

## Quick Start (Windows 11)

1. Extract `LabPilot-v1.0.0.zip` (or open the project directory).
2. Double-click `scripts\install.bat` (or run `powershell -ExecutionPolicy Bypass -File scripts\install.ps1`).
3. Double-click `scripts\start-backend.bat` to start the local CV/OCR backend on `http://127.0.0.1:8765`.
4. Open `chrome://extensions` in Google Chrome.
5. Enable **Developer mode** (top right).
6. Click **Load unpacked** and select `extension\dist`.
7. Open your authorized Cengage / Skillable laboratory tab (or test locally with `scripts\run-simulator.ps1` at `http://127.0.0.1:4173/?page=3`).
8. Click the **LabPilot** toolbar icon to open the Side Panel.
9. Click the gear icon (**Settings**), paste the local token from `backend\.labpilot_token`, click **Test Provider Connection**, and click **Save Settings**.
10. Click **Recalibrate Desktop** and **Start** to run automation.

## Documentation

- [Installation Guide](docs/INSTALLATION.md)
- [User Guide](docs/USER_GUIDE.md)
- [Architecture](docs/ARCHITECTURE.md)
- [Security and Permissions](docs/SECURITY_AND_PERMISSIONS.md)
- [Troubleshooting](docs/TROUBLESHOOTING.md)
- [Known Limitations](docs/KNOWN_LIMITATIONS.md)
- [Test Results](docs/TEST_RESULTS.md)
- [Implementation Audit](docs/IMPLEMENTATION_AUDIT.md)

# LabPilot Installation Guide (Windows 11)

## Prerequisites

- **OS**: Windows 11 (x64)
- **Browser**: Google Chrome (latest stable)
- **Node.js**: v20+ (verified on v24.12.0 / npm 11.6.2)
- **Python**: 3.11+ (verified on Python 3.11.9)
- **External system binaries**: None required (RapidOCR runs locally via ONNX Runtime wheels; no separate Tesseract binary needed).

## Step-by-Step Installation

1. **Extract the project**
   - Extract `LabPilot-v1.0.0.zip` to a local folder such as `C:\LabPilot`.

2. **Run the Windows installation script**
   - Double-click `scripts\install.bat` or run in PowerShell:
     ```powershell
     powershell -ExecutionPolicy Bypass -File .\scripts\install.ps1
     ```
   - This creates `backend\.venv`, installs pinned Python packages (`requirements.txt`), installs extension npm packages, builds the production unpacked bundle into `extension\dist`, and validates `manifest.json`.

3. **Start the local backend**
   - Double-click `scripts\start-backend.bat` (or run `.\scripts\start-backend.ps1`).
   - Verify the console prints: `Starting LabPilot backend v1.0.0 on http://127.0.0.1:8765`.
   - On first run, a cryptographically random local authentication token is automatically generated and saved to `backend\.labpilot_token`.

4. **Load the unpacked Chrome extension**
   - Open Google Chrome and navigate to `chrome://extensions`.
   - Toggle **Developer mode** ON (upper-right corner).
   - Click **Load unpacked**.
   - Browse to and select the production folder: `<project>\extension\dist`.
   - Pin **LabPilot** to the Chrome toolbar if desired.

5. **Configure LabPilot**
   - Open your authorized Cengage MindTap / Skillable lab tab (or run `.\scripts\run-simulator.ps1` and open `http://127.0.0.1:4173/?page=3` to verify locally without consuming a lab timer).
   - Click the **LabPilot** icon to open the Side Panel.
   - Click the **Settings** gear button in the LabPilot header.
   - Paste the token from `backend\.labpilot_token` into **Backend Auth Token**.
   - Click **Test Provider Connection** and confirm **Connected**.
   - Click **Save Settings**.

6. **Verify calibration and start**
   - Confirm **System & Backend Status** shows:
     - `Local Backend: Connected (v1.0.0)`
     - `Local OCR: rapidocr-onnxruntime`
     - `Virtual Desktop: canvas ...`
   - Click **Recalibrate Desktop** to preview the virtual desktop highlight box.
   - Choose your Automation Mode and click **Start**.

## Clean Backend Shutdown

- Double-click `scripts\stop-backend.bat` (or run `.\scripts\stop-backend.ps1`), which calls the authenticated `POST http://127.0.0.1:8765/shutdown` endpoint.

## Optional External AI Provider Configuration

- By default, LabPilot runs **100% locally** (`local_deterministic` + OpenCV + RapidOCR).
- To optionally enable a local Ollama vision server (`local_vision_http`) or a Gemini-compatible multimodal API (`gemini_compatible`), open **Settings** in the Side Panel, select the provider, explicitly check **Explicitly enable external AI requests**, provide your API key/model, and click **Test Provider Connection**.
- Configuration template without real secrets: `backend\.env.example`.

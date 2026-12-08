# LabPilot Troubleshooting Guide

## Local Backend Shows "Offline"
- Confirm you ran `scripts\start-backend.bat` and the terminal shows `Uvicorn running on http://127.0.0.1:8765`.
- Click **Recheck** in the **System & Backend Status** section.
- Check if another process is using port `8765`; if needed, change `LABPILOT_PORT` in `backend\.env` and update **Local Backend URL** in LabPilot Settings.

## HTTP 401 Unauthorized on Backend Calls
- Open `backend\.labpilot_token`, copy the entire token (`lp_...`), open LabPilot **Settings**, paste it into **Backend Auth Token**, and click **Save Settings**.

## Yellow Chrome Infobar ("LabPilot started debugging this browser")
- This banner is a standard Chrome security indicator whenever `chrome.debugger` is attached to send CDP mouse/keyboard input to a streamed `<canvas>` desktop.
- Do not open Chrome DevTools (`F12`) on the same tab while CDP is attached, as Chrome only allows one debugger client per tab. If detached, LabPilot safely transitions to `PAUSED` and you can click **Resume**.

## Clicks Miss Target Inside the Virtual Desktop
- Click **Recalibrate Desktop** after resizing the Chrome window, changing browser zoom, or toggling the Side Panel.
- Enable **Highlight target location before guest click** in Settings to visually verify the blue target reticle before execution.
- Ensure the Skillable virtual desktop is not minimized or obscured by a popup.

## Text Typed Into VM Is Missing Characters
- Remote desktop streams can drop fast keystrokes when guest autocomplete is active.
- LabPilot automatically prefers Skillable's built-in **Type Text / Type Password** controls when present, and otherwise paces CDP key events character-by-character without relying on host clipboard paste.
- If a guest OS input field still drops characters, pause automation, click **Return Control**, verify guest keyboard layout is US-English, and resume.

## Login Halted ("Login halted after 2 failed attempts")
- LabPilot enforces a strict lockout guard (max 2 failed logins per VM) and never invents passwords.
- Verify the active VM's credentials in the Skillable **Resources** tab, sign in manually if the password changed, and click **Reanalyze Screen**.

## Service Worker Restarted Mid-Lab
- Manifest V3 service workers can sleep during long idle periods. LabPilot persists non-sensitive checkpoints to `chrome.storage.local` and restores safely into `PAUSED` state rather than blindly repeating in-flight actions. Click **Resume** to continue.

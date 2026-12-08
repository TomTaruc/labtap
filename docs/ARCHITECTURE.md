# LabPilot Architecture

## High-Level System Overview

LabPilot consists of two loosely coupled local tiers:

1. **Chrome Extension (Manifest V3 — TypeScript + React + Vite)**
   - **Content Script (`extension/src/content/`)**:
     - `labDetector.ts`: Detects authorized Cengage/Skillable domains, extracts lab title, current page/total pages, remaining timer, connection state, active tab, active VM, and Settings dialog DOM state.
     - `instructionReader.ts`: Extracts accessible DOM and permitted same-origin iframe instructions (headings, paragraphs, lists, tables, code blocks, Skillable Type Text controls, checkboxes) across the full scrollable document height, plus Resources tab VM metadata. Lab-supplied passwords are read only transiently on demand and never serialized into snapshots or logs.
     - `desktopSurface.ts`: Inspects the virtual desktop rendering surface (`<canvas>`, `<video>`, or nested `<iframe>`), captures intrinsic resolution, viewport rectangle, DPR, zoom, and aspect-ratio letterboxing.
     - `calibrationOverlay.ts`: Renders non-interactive (`pointer-events: none`) diagnostic overlays highlighting desktop bounds and target click coordinates.
   - **Background Service Worker (`extension/src/background/`)**:
     - `cdpController.ts`: Wraps `chrome.debugger` (`Input.dispatchMouseEvent`, `Input.dispatchKeyEvent`, `Page.captureScreenshot`) scoped strictly to `boundTabId`, tracking held keys/buttons for instant release during emergency stop.
     - `vmManager.ts`: Tracks multi-VM state (`unknown`, `login_screen`, `logged_in`, `locked`) and enforces failed-login lockout protection.
     - `automationEngine.ts`: Runs the 7-stage `OBSERVE → UNDERSTAND → PLAN → EXECUTE → VERIFY → RECOVER → CONTINUE` loop backed by a 13-state finite state machine (`stateMachine.ts`), action safety validator (`actionValidator.ts`), bounded exponential backoff retries, and `chrome.storage.local` checkpoints.
   - **Side Panel UI (`extension/src/sidepanel/`)**:
     - Compact React UI communicating via `chrome.runtime` messaging with live state pushes.

2. **Local Companion Backend (`backend/app/` — Python 3.11+ + FastAPI)**
   - Strictly bound to `127.0.0.1:8765` with Bearer token auth (`security.py`) and strict origin validation (`chrome-extension://` and loopback only).
   - `ocr.py`: Offline OCR using RapidOCR (`rapidocr-onnxruntime`) returning text + bounding boxes + confidence scores with automatic credential redaction.
   - `vision.py`: OpenCV + Pillow frame analyzer detecting black/loading/login screens, frozen frames via pixel diff ratio, rectangular UI controls, taskbar/Start heuristics, template matching, and semantic target resolution.
   - `parser.py`: Deterministic Skillable instruction parser, task planner (including the Page 3 Settings display workflow that explicitly avoids unnecessary VM login), and DOM/visual verifier.
   - `ai_provider.py`: Provider abstraction supporting `local_deterministic`, `local_vision_http` (e.g., local Ollama), and opt-in `gemini_compatible` multimodal reasoning with strict `ActionProposal` Pydantic validation and mandatory pre-flight redaction.
   - `session_manager.py` & `database.py`: Real session tracking, SQLite storage for non-sensitive execution checkpoints/events, and `/ws/status` WebSocket updates.

## Coordinate Mapping Pipeline

Guest coordinates are never hardcoded. Every target point flows through `coordinates.ts`:

```
Guest Bitmap Pixel (x, y)
  → Normalize by image (width, height)
  → Apply aspect-ratio letterbox/pillarbox content rect
  → Add viewport surface rect + nested iframe offsets
  → Clamp strictly inside detected virtual desktop bounds
  → Dispatch CSS viewport (x, y) via CDP Input.dispatchMouseEvent
```

When full-tab screenshots are used, HiDPI scaling (`devicePixelRatio` / `viewportWidth / screenshotWidth`) is inverted before clamping. Any window resize or side-panel width change triggers automatic recalibration.

## 13-State Execution Machine

`IDLE` → `CONNECTING` → `ANALYZING` → `PLANNING` → `EXECUTING` → `WAITING` → `VERIFYING` → (`ANALYZING` / `RETRYING` / `COMPLETED` / `PAUSED` / `NEEDS_USER_INPUT` / `FAILED` / `STOPPED`).

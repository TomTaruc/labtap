# LabPilot Actual Test Results

**Test Date**: 2026-12-08  
**Host Environment**: Windows 11 x64, Node.js v24.12.0, npm 11.6.2, Python 3.11.9, Playwright Chromium + Google Chrome installed.

## Summary Matrix

| Category | Suite / Check | Status | Details |
|---|---|---|---|
| A. Static Quality | TypeScript type check (`tsc --noEmit`) | **Passed** | 0 errors across `extension/src` and `extension/tests` |
| A. Static Quality | ESLint (`eslint src tests --max-warnings=0`) | **Passed** | 0 errors, 0 warnings |
| A. Static Quality | Production MV3 Build (`npm run build`) | **Passed** | Built `sidepanel.html`, `background.js`, `content.js`, `manifest.json`, `icons/` in `extension/dist` |
| A. Static Quality | Manifest V3 & Security Scope Validation (`npm run validate:manifest`) | **Passed** | Confirmed MV3 schema, all referenced assets exist, no `<all_urls>` or wildcard host permissions |
| A. Static Quality | Python Syntax Compilation (`python -m compileall -q app tests`) | **Passed** | 0 syntax/import errors |
| B. Unit Tests (Extension) | `coordinates.test.ts` (5 tests) | **Passed** | Letterboxing, pillarboxing, iframe offsets, HiDPI/DPR scaling, surface clamping, layout drift detection |
| B. Unit Tests (Extension) | `stateMachine.test.ts` (4 tests) | **Passed** | All 13 states, legal/illegal transitions, force emergency stop, bounded exponential backoff & 3-retry escalation |
| B. Unit Tests (Extension) | `validatorAndRedaction.test.ts` (3 tests) | **Passed** | Password/API-key/token redaction, host target & out-of-bounds blocking, destructive confirmation enforcement |
| B. Unit Tests (Extension) | `parserAndPlanner.test.ts` (2 tests) | **Passed** | Section 11 Page 3 Settings scenario (including negated VM clause `"without logging into the virtual machine"`), exact command/path casing, multi-VM switch, destructive flags |
| C. Integration Tests (Extension) | `engineAndMessaging.test.ts` (2 tests) | **Passed** | Sequential 4-step Page 3 Settings workflow without CDP attach; safe restoration into `PAUSED` after simulated MV3 service worker restart |
| B & C. Backend Pytest | `backend/tests/test_backend.py` (9 tests) | **Passed** | Loopback-only enforcement, credential redaction, `/health` & Bearer 401 & Origin 403 guards, session start/pause/resume/stop + `/ws/status` WebSocket, black-screen & visual diff, real RapidOCR extraction, Page 3 Settings acceptance scenario, multi-VM + destructive flags, AI provider opt-in guard |
| D. End-to-End Tests (Simulator) | `e2e/labpilot.e2e.spec.ts` (1 comprehensive real-browser flow) | **Passed** | Real unpacked `extension/dist` loaded in Playwright Chromium against live FastAPI backend (`127.0.0.1:8765`) and Skillable simulator (`127.0.0.1:4173`). Verified: Settings modal + auth token + provider test, Page 3 Settings dialog open/verify/close/Next without VM login (`SRV-01.loggedIn === false`), Page 4 OpenCV+RapidOCR login detection + real CDP canvas click/login + PowerShell launch + `hostname` typing via CDP + output verification + checkbox + Next, Page 5 Resources tab switch to `LINUX-02`, Emergency Stop debugger detach, completion report generation, and zero credential leakage |
| E. Live Compatibility Tests | Live Cengage MindTap / `labclient.labondemand.com` session (15 checklist items) | **Not tested** | No live authenticated Cengage/Skillable virtual lab session was available in this environment. Must be executed by the user against an authorized live lab following `docs/INSTALLATION.md` |

## Defects Caught and Fixed During Verification

1. **Pytest module resolution**: Added `backend/pytest.ini` (`pythonpath = .`, `asyncio_default_fixture_loop_scope = function`) so `pytest` resolves `app.*` cleanly without extra environment variables.
2. **OCR bitmap spacing tolerance**: RapidOCR split pixelated bitmap text (`"Ad ministrator"`). Updated `backend/app/vision.py` to normalize whitespace during login keyword detection and updated the OCR test to render TrueType text via Pillow 11 (`ImageFont.load_default(size=42)`).
3. **Branded Chrome 137+ CLI `--load-extension` restriction**: Updated Playwright E2E runner to launch Playwright Chromium for automated CLI extension loading (manual `chrome://extensions` → **Load unpacked** works normally in Google Chrome).
4. **Negated VM phrase in Page 3 instructions**: Real E2E testing caught that `"without logging into the virtual machine"` triggered VM keyword detection. Updated `extension/src/shared/instructionParser.ts` and `backend/app/parser.py` to strip explicitly negated clauses before scanning VM action keywords, added task deduplication in `taskPlanner.ts`, and preserved inline `<code>` backticks in `instructionReader.ts`. Re-ran full suite — all tests passed.

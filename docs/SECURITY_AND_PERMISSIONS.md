# Security, Privacy, and Permissions

## Chrome Extension Permissions Justification

LabPilot requests only the minimum Manifest V3 permissions required to function:

| Permission | Purpose | Scope Restriction |
|---|---|---|
| `activeTab` | Access the explicitly active laboratory tab when the user invokes LabPilot. | Active tab only. |
| `scripting` | Inject `content.js` into an already-open authorized lab tab if opened prior to extension load. | Restricted by `host_permissions`. |
| `storage` | Persist non-sensitive execution checkpoints and user settings across MV3 service worker restarts. | Local extension storage only; passwords are never stored. |
| `sidePanel` | Host the LabPilot control interface cleanly beside the lab without covering instructions. | Extension UI only. |
| `debugger` | Dispatch real CDP mouse/keyboard events (`Input.dispatchMouseEvent`, `Input.dispatchKeyEvent`) into streamed `<canvas>` / remote desktop VMs. | Attaches **only** to the explicitly bound laboratory tab; Chrome displays its native debugging banner; detached immediately on Stop or Return Control. |
| `alarms` | Periodic local backend health checks (every 1 minute). | Extension internal only. |
| `notifications` | Confirm Emergency Stop (`Ctrl+Shift+X`) activation. | Local desktop notification only. |

### Host Permissions

Restricted strictly to approved laboratory and local loopback origins — **never** `<all_urls>`:
- `https://*.labondemand.com/*`
- `https://*.skillable.com/*`
- `https://*.cengage.com/*`
- `http://127.0.0.1:8765/*` (local LabPilot CV/OCR backend)
- `http://127.0.0.1:4173/*` (local LabPilot test simulator)

LabPilot never inspects unrelated tabs, personal accounts, email, browser history, or browser-saved passwords.

## Local Backend Hardening

- **Loopback-Only Binding**: `config.py` explicitly rejects any host other than `127.0.0.1` or `localhost`.
- **Token Authentication**: Every operational endpoint (and `/ws/status`) requires a cryptographically random Bearer token generated locally in `backend/.labpilot_token`.
- **Origin Validation**: Middleware and CORS allow only `chrome-extension://<32-char-id>` and loopback origins; all external web origins receive HTTP `403`.
- **No Arbitrary Code Execution**: The backend exposes only strictly typed Pydantic endpoints for vision, OCR, parsing, planning, verification, and session tracking. Language model outputs are validated against `ActionProposal` and can never invoke shell commands on the host OS.
- **Credential Protection & Redaction**:
  - Passwords in the Resources tab are read transiently in memory solely when executing a verified `login_vm` step, and never logged, saved to SQLite, stored in `chrome.storage`, or sent to AI providers.
  - `redaction.ts` and `security.py` strip passwords, API keys (`AIza...`), and local tokens (`lp_...`) from logs, reports, error messages, and outbound AI requests.
  - Failed login attempts are capped at 2 per VM to prevent account lockout.
- **Irreversible & Assessed Actions**: `actionValidator.ts` forces explicit user confirmation before `End Lab`, final assessed submissions, VM resets, or destructive commands, and blocks any target referencing host OS surfaces or coordinates outside the virtual desktop surface.
- **Platform Integrity**: LabPilot does not bypass authentication, CAPTCHAs, lab timers, grading mechanisms, or access controls, and never writes to undocumented Cengage/Skillable backend APIs.

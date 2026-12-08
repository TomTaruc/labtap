from __future__ import annotations

import re
from typing import Any
from fastapi import Header, HTTPException, Request, status

# Patterns for sensitive values that must never enter logs, SQLite, reports, or external AI calls
SENSITIVE_PATTERNS: list[tuple[re.Pattern[str], str]] = [
    (
        re.compile(r"(?i)(password|passwd|pwd|passcode|secret|api[_-]?key|token|bearer)\s*[:=]\s*(['\"]?)([^\s'\",;}{]+)\2"),
        r"\1: [REDACTED]",
    ),
    (
        re.compile(r"(?i)(Pa\$\$w0rd[^\s]*|P@ssw0rd[^\s]*|Admin123[^\s]*|Passw0rd[^\s]*)"),
        "[REDACTED_CREDENTIAL]",
    ),
    (
        re.compile(r"\bAIza[0-9A-Za-z\-_]{20,}\b"),
        "[REDACTED_API_KEY]",
    ),
    (
        re.compile(r"\blp_[0-9A-Za-z\-_]{20,}\b"),
        "[REDACTED_LOCAL_TOKEN]",
    ),
]

ALLOWED_ORIGIN_PATTERNS: list[re.Pattern[str]] = [
    re.compile(r"^chrome-extension://[a-p]{32}$"),
    re.compile(r"^http://127\.0\.0\.1(:\d+)?$"),
    re.compile(r"^http://localhost(:\d+)?$"),
]


def redact_text(text: str, extra_secrets: list[str] | None = None) -> str:
    if not text:
        return text
    result = text
    for pattern, replacement in SENSITIVE_PATTERNS:
        result = pattern.sub(replacement, result)
    if extra_secrets:
        for secret in extra_secrets:
            if secret and len(secret) >= 3:
                result = result.replace(secret, "[REDACTED]")
    return result


def redact_structure(data: Any, extra_secrets: list[str] | None = None) -> Any:
    if isinstance(data, str):
        return redact_text(data, extra_secrets)
    if isinstance(data, list):
        return [redact_structure(item, extra_secrets) for item in data]
    if isinstance(data, dict):
        cleaned: dict[str, Any] = {}
        for k, v in data.items():
            lower_k = str(k).lower()
            if any(tok in lower_k for tok in ("password", "passwd", "secret", "api_key", "apikey", "token")):
                cleaned[k] = "[REDACTED]"
            else:
                cleaned[k] = redact_structure(v, extra_secrets)
        return cleaned
    return data


def is_origin_allowed(origin: str | None) -> bool:
    if not origin:
        # Direct local clients (e.g., curl / Python test client) may not send Origin
        return True
    return any(p.match(origin) for p in ALLOWED_ORIGIN_PATTERNS)


def verify_bearer_token(
    request: Request,
    authorization: str | None = Header(default=None),
    x_labpilot_token: str | None = Header(default=None),
) -> str:
    expected: str = request.app.state.auth_token
    provided: str | None = None
    if authorization and authorization.lower().startswith("bearer "):
        provided = authorization[7:].strip()
    elif x_labpilot_token:
        provided = x_labpilot_token.strip()

    if not provided or provided != expected:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or missing LabPilot authentication token.",
        )
    return provided

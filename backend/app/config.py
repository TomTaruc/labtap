from __future__ import annotations

import os
import secrets
from pathlib import Path
from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND_VERSION = "1.0.0"
MIN_EXTENSION_VERSION = "1.0.0"

BASE_DIR = Path(__file__).resolve().parent.parent
DATA_DIR = BASE_DIR / "data"
TOKEN_FILE = BASE_DIR / ".labpilot_token"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_prefix="LABPILOT_",
        env_file=str(BASE_DIR / ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    host: str = "127.0.0.1"
    port: int = 8765
    auth_token: str = ""
    log_level: str = "INFO"
    db_path: str = str(DATA_DIR / "labpilot.sqlite3")

    ai_provider: str = "local_deterministic"
    external_ai_enabled: bool = False
    local_vision_url: str = "http://127.0.0.1:11434/api/chat"
    local_vision_model: str = "qwen2.5vl:3b"
    gemini_api_base: str = "https://generativelanguage.googleapis.com/v1beta"
    gemini_model: str = "gemini-2.5-flash"
    gemini_api_key: str = ""
    openai_api_base: str = "https://api.openai.com/v1"
    openai_model: str = "gpt-4o-mini"
    openai_api_key: str = ""
    ai_timeout_seconds: float = 30.0

    def ensure_runtime_token(self) -> str:
        """Load or generate a local-only authentication token for extension-to-backend calls."""
        if self.auth_token.strip():
            return self.auth_token.strip()
        if TOKEN_FILE.exists():
            existing = TOKEN_FILE.read_text(encoding="utf-8").strip()
            if existing:
                self.auth_token = existing
                return existing
        token = f"lp_{secrets.token_urlsafe(32)}"
        TOKEN_FILE.write_text(token, encoding="utf-8")
        self.auth_token = token
        return token

    def ensure_host_is_loopback(self) -> None:
        if self.host not in ("127.0.0.1", "localhost"):
            raise ValueError(
                f"Security policy violation: LabPilot backend may only bind to 127.0.0.1, got '{self.host}'"
            )


def get_settings() -> Settings:
    settings = Settings()
    settings.ensure_host_is_loopback()
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    settings.ensure_runtime_token()
    return settings

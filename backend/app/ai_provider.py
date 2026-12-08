from __future__ import annotations

import json
import time
from typing import Any
import httpx

from .config import Settings
from .models import ActionProposal, ActionType, AiProviderConfigRequest, AiProviderTestResponse
from .security import redact_text


class AiProviderManager:
    """
    Manages AI reasoning providers with strict safety rules:
    - Defaults to local deterministic + OCR processing (zero external network calls).
    - External providers (Gemini-compatible) require explicit user opt-in (`external_ai_enabled=True`).
    - All text sent externally is redacted before transmission.
    - All model responses are strictly schema-validated against ActionProposal.
    """

    def __init__(self, settings: Settings) -> None:
        self.provider = settings.ai_provider
        self.external_ai_enabled = settings.external_ai_enabled
        self.local_vision_url = settings.local_vision_url
        self.local_vision_model = settings.local_vision_model
        self.gemini_api_base = settings.gemini_api_base
        self.gemini_model = settings.gemini_model
        self.gemini_api_key = settings.gemini_api_key
        self.timeout_seconds = settings.ai_timeout_seconds

    def get_public_status(self) -> dict[str, Any]:
        return {
            "provider": self.provider,
            "external_ai_enabled": self.external_ai_enabled,
            "model": self.active_model,
            "timeout_seconds": self.timeout_seconds,
            "api_key_configured": bool(self.gemini_api_key),
            "capabilities": self.detect_capabilities(),
        }

    @property
    def active_model(self) -> str:
        if self.provider == "gemini_compatible":
            return self.gemini_model
        if self.provider == "local_vision_http":
            return self.local_vision_model
        return "deterministic-opencv-rapidocr"

    def detect_capabilities(self) -> list[str]:
        if self.provider == "gemini_compatible":
            return ["multimodal_vision", "structured_action_json", "instruction_reasoning"]
        if self.provider == "local_vision_http":
            return ["local_multimodal_vision", "structured_action_json", "offline"]
        return ["deterministic_rules", "local_ocr", "opencv_layout", "offline"]

    def configure(self, cfg: AiProviderConfigRequest) -> dict[str, Any]:
        self.provider = cfg.provider
        self.external_ai_enabled = cfg.external_ai_enabled
        self.timeout_seconds = cfg.timeout_seconds
        if cfg.provider == "gemini_compatible":
            if cfg.model:
                self.gemini_model = cfg.model
            if cfg.api_base:
                self.gemini_api_base = cfg.api_base.rstrip("/")
            if cfg.api_key:
                self.gemini_api_key = cfg.api_key
        elif cfg.provider == "local_vision_http":
            if cfg.model:
                self.local_vision_model = cfg.model
            if cfg.api_base:
                self.local_vision_url = cfg.api_base
        return self.get_public_status()

    async def test_connection(self, cfg: AiProviderConfigRequest | None = None) -> AiProviderTestResponse:
        t0 = time.perf_counter()
        provider = cfg.provider if cfg else self.provider
        external_ok = cfg.external_ai_enabled if cfg else self.external_ai_enabled
        timeout = cfg.timeout_seconds if cfg else self.timeout_seconds

        if provider == "local_deterministic":
            return AiProviderTestResponse(
                ok=True,
                provider="local_deterministic",
                model="deterministic-opencv-rapidocr",
                capabilities=["deterministic_rules", "local_ocr", "opencv_layout", "offline"],
                message="Local deterministic engine and offline CV/OCR are active.",
                latency_ms=round((time.perf_counter() - t0) * 1000, 2),
            )

        if provider == "local_vision_http":
            url = (cfg.api_base if cfg and cfg.api_base else self.local_vision_url).rstrip("/")
            model = cfg.model if cfg and cfg.model else self.local_vision_model
            tags_url = url.replace("/api/generate", "/api/tags")
            try:
                async with httpx.AsyncClient(timeout=timeout) as client:
                    resp = await client.get(tags_url)
                ok = resp.status_code == 200
                return AiProviderTestResponse(
                    ok=ok,
                    provider="local_vision_http",
                    model=model,
                    capabilities=["local_multimodal_vision", "offline"] if ok else [],
                    message=f"Local vision server responded HTTP {resp.status_code}."
                    if ok
                    else f"Local vision server returned HTTP {resp.status_code}.",
                    latency_ms=round((time.perf_counter() - t0) * 1000, 2),
                )
            except Exception as exc:
                return AiProviderTestResponse(
                    ok=False,
                    provider="local_vision_http",
                    model=model,
                    capabilities=[],
                    message=f"Local vision endpoint unreachable: {redact_text(str(exc))}",
                    latency_ms=round((time.perf_counter() - t0) * 1000, 2),
                )

        # Gemini-compatible provider
        model = cfg.model if cfg and cfg.model else self.gemini_model
        api_base = (cfg.api_base if cfg and cfg.api_base else self.gemini_api_base).rstrip("/")
        api_key = cfg.api_key if cfg and cfg.api_key else self.gemini_api_key

        if not external_ok:
            return AiProviderTestResponse(
                ok=False,
                provider="gemini_compatible",
                model=model,
                capabilities=[],
                message="External AI processing is disabled. Enable external AI explicitly to test.",
                latency_ms=round((time.perf_counter() - t0) * 1000, 2),
            )
        if not api_key:
            return AiProviderTestResponse(
                ok=False,
                provider="gemini_compatible",
                model=model,
                capabilities=[],
                message="No Gemini-compatible API key configured.",
                latency_ms=round((time.perf_counter() - t0) * 1000, 2),
            )

        try:
            url = f"{api_base}/models/{model}"
            async with httpx.AsyncClient(timeout=timeout) as client:
                resp = await client.get(url, params={"key": api_key})
            ok = resp.status_code == 200
            return AiProviderTestResponse(
                ok=ok,
                provider="gemini_compatible",
                model=model,
                capabilities=["multimodal_vision", "structured_action_json"] if ok else [],
                message="Connected to Gemini-compatible model endpoint."
                if ok
                else f"Provider returned HTTP {resp.status_code}.",
                latency_ms=round((time.perf_counter() - t0) * 1000, 2),
            )
        except Exception as exc:
            return AiProviderTestResponse(
                ok=False,
                provider="gemini_compatible",
                model=model,
                capabilities=[],
                message=f"Connection failed: {redact_text(str(exc))}",
                latency_ms=round((time.perf_counter() - t0) * 1000, 2),
            )

    async def propose_action(
        self,
        instruction_summary: str,
        ocr_text: str,
        screenshot_base64: str | None = None,
    ) -> ActionProposal | None:
        """Optionally request a structured action proposal from an enabled AI model."""
        if self.provider == "local_deterministic":
            return None
        if self.provider == "gemini_compatible" and (not self.external_ai_enabled or not self.gemini_api_key):
            return None

        safe_instruction = redact_text(instruction_summary)
        safe_ocr = redact_text(ocr_text)[:2000]
        prompt = (
            "You are LabPilot. Return ONLY a JSON object with keys: "
            "action, target, machine, input_value, expected_result, confidence, requires_confirmation, rationale. "
            f"Allowed actions: {[a.value for a in ActionType]}.\n"
            f"Instruction: {safe_instruction}\n"
            f"Observed screen OCR (redacted): {safe_ocr}\n"
        )

        try:
            if self.provider == "gemini_compatible":
                parts: list[dict[str, Any]] = [{"text": prompt}]
                if screenshot_base64:
                    clean_b64 = screenshot_base64.split(",", 1)[1] if "," in screenshot_base64 else screenshot_base64
                    parts.append({"inline_data": {"mime_type": "image/png", "data": clean_b64}})
                url = f"{self.gemini_api_base}/models/{self.gemini_model}:generateContent"
                async with httpx.AsyncClient(timeout=self.timeout_seconds) as client:
                    resp = await client.post(
                        url,
                        params={"key": self.gemini_api_key},
                        json={
                            "contents": [{"parts": parts}],
                            "generationConfig": {"responseMimeType": "application/json"},
                        },
                    )
                if resp.status_code != 200:
                    return None
                data = resp.json()
                text_out = data["candidates"][0]["content"]["parts"][0]["text"]
                parsed = json.loads(text_out)
                return ActionProposal.model_validate(parsed)

            if self.provider == "local_vision_http":
                payload: dict[str, Any] = {
                    "model": self.local_vision_model,
                    "prompt": prompt,
                    "format": "json",
                    "stream": False,
                }
                if screenshot_base64:
                    clean_b64 = screenshot_base64.split(",", 1)[1] if "," in screenshot_base64 else screenshot_base64
                    payload["images"] = [clean_b64]
                async with httpx.AsyncClient(timeout=self.timeout_seconds) as client:
                    resp = await client.post(self.local_vision_url, json=payload)
                if resp.status_code != 200:
                    return None
                parsed = json.loads(resp.json().get("response", "{}"))
                return ActionProposal.model_validate(parsed)
        except Exception:
            return None

        return None

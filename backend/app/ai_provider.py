from __future__ import annotations

import json
import re
import time
from typing import Any
import httpx

from .config import Settings
from .models import (
    ActionProposal,
    ActionType,
    AgentActionKind,
    AgentNextActionRequest,
    AgentNextActionResponse,
    AiProviderConfigRequest,
    AiProviderTestResponse,
)
from .security import redact_text

COMPACT_LOCAL_SYSTEM_PROMPT = """You are LabPilot automating a Cengage/Skillable virtual lab.
Choose ONE exact next action as valid JSON only:
{"action":"click_guest|double_click_guest|type_guest|key_combo_guest|scroll_guest|scroll_instructions|select_vm|fill_instruction_input|click_dom|click_verify|navigate_next|wait|done_page|pause_for_user","reasoning":"short reason","target":"target name","machine":"vm name","norm_x":0.5,"norm_y":0.5,"text":null,"press_enter":true,"keys":[],"delta_y":null,"vm_name":null,"dom_selector":null,"semantic_target":null,"native_type_button_selector":null,"wait_ms":1500,"expected_result":"expected change","confidence":0.9,"requires_confirmation":false}
Rules:
- LabPilot already scrolled and read the entire instructions page from top to bottom.
- If a needed button, menu item, or field is off-screen inside the VM (e.g. further down a browser page or wizard), use `scroll_guest` with `delta_y: 450` (down) or `-450` (up) at `norm_x: 0.5, norm_y: 0.5` to inspect the rest of the VM screen!
- Execute code_blocks in exact ascending order! NEVER send a password before running `sudo su` first (only send password if OCR shows `[sudo] password` or `Password:`).
- If VM_SCREEN_OCR already shows `root@` or `#`, skip `sudo su` and password and run the next unexecuted code_block.
- Always include `native_type_button_selector` from code_blocks when available.
- Switch VM via select_vm before running another VM's commands.
- Never fabricate textbox values; read from OCR or run `hostname -I` / `ipconfig` first.
- Never navigate_next while check_your_work has passed < total; call click_verify first.
- Set requires_confirmation=true for End Lab or destructive actions."""

AGENT_SYSTEM_PROMPT = """You are LabPilot, an expert computer-use agent operating authorized Cengage MindTap / Skillable virtual laboratories.

You receive:
1. The complete visible laboratory instructions (including expanded hints, code blocks with optional native_type_button_selector, textboxes to fill, and Check Your Work status).
2. A live screenshot of ONLY the active Virtual Machine desktop (cropped to the VM frame) plus exact local OCR text read from that VM screen.
3. Recent action history and outcomes so you never repeat completed steps or get stuck in loops.

STRICT RULES:
- Read ALL instructions carefully and verify what has ALREADY succeeded on the live VM screen before choosing the next action.
- If the terminal is ALREADY at a root prompt (e.g., `root@kali:~#`), do NOT re-run `sudo su` or type a sudo password.
- If a command in `code_blocks` has a `native_type_button_selector`, prefer setting `action: "type_guest"`, `native_type_button_selector` to that selector, and `text` to the exact command text (with `press_enter: true` if it needs Enter).
- If an instruction requires switching to another VM (e.g., `Linux01`, `WinSecVM`, `KaliLinux`) and `active_vm` does not match, return `action: "select_vm"` with `vm_name` BEFORE running commands for that VM.
- For GUI clicks inside the VM screenshot, output normalized coordinates `norm_x` and `norm_y` in [0.0, 1.0] relative to the cropped VM screenshot (0,0 = top-left of VM, 1,1 = bottom-right of VM).
- If a required button, wizard option, dialog control, or form field is NOT visible in the current VM screenshot (e.g., further down a browser page or settings window), return `action: "scroll_guest"` with `delta_y: 450` (scroll down) or `delta_y: -450` (scroll up) at `norm_x: 0.5, norm_y: 0.5` so you inspect the ENTIRE screen before acting!
- When filling an instruction textbox (`fill_instruction_input`), NEVER fabricate values — read the exact observed value (such as IPv4 address or hostname) from the live VM screenshot/OCR, or run a discovery command (like `hostname -I` or `ipconfig`) first if it is not yet visible.
- NEVER click `navigate_next` if `check_your_work.has_verify_button` is true and any requirement is still unchecked (`passed < total`). Complete the missing requirements first, then return `action: "click_verify"` to evaluate them!
- Only return `action: "navigate_next"` when ALL instructions AND all `check_your_work` items on this page are verified complete (and `has_next_page` is true).
- If an action is `End Lab`, final graded submission, or irreversible destructive action, set `requires_confirmation: true` or return `pause_for_user`.
- If a command/install/boot is still visibly running on screen, return `action: "wait"` with `wait_ms` (1500-5000).

Return ONLY a valid JSON object matching this schema (no markdown fences, no commentary outside JSON):
{
  "action": "click_guest|double_click_guest|right_click_guest|type_guest|key_combo_guest|scroll_guest|select_vm|fill_instruction_input|click_dom|click_verify|navigate_next|wait|done_page|pause_for_user",
  "reasoning": "Concise 1-2 sentence explanation of what you see on the VM and why this is the exact next step.",
  "target": "Human-readable target name",
  "machine": "Target VM name or instructions_pane",
  "norm_x": 0.5,
  "norm_y": 0.5,
  "text": "Exact command or text to type or fill (null if unused)",
  "press_enter": true,
  "keys": [],
  "delta_y": null,
  "vm_name": null,
  "dom_selector": null,
  "semantic_target": null,
  "native_type_button_selector": null,
  "wait_ms": 1500,
  "expected_result": "What should be visible after this action succeeds",
  "confidence": 0.92,
  "requires_confirmation": false
}
"""


def _extract_json_object(raw_text: str) -> dict[str, Any]:
    """Robustly extract a JSON object even if a local LLM wraps it in markdown fences."""
    cleaned = raw_text.strip()
    fence = re.search(r"```(?:json)?\s*(\{[\s\S]*\})\s*```", cleaned, re.IGNORECASE)
    if fence:
        cleaned = fence.group(1).strip()
    else:
        first_brace = cleaned.find("{")
        last_brace = cleaned.rfind("}")
        if first_brace != -1 and last_brace > first_brace:
            cleaned = cleaned[first_brace : last_brace + 1]
    return json.loads(cleaned)


class AiProviderManager:
    """
    Manages multimodal AI reasoning providers with strict safety rules:
    - Defaults to local deterministic + OCR processing (zero external network calls).
    - Supports Gemini-compatible, OpenAI-compatible (GPT-4o / OpenRouter / LM Studio / vLLM), and Local Ollama Vision.
    - External providers require explicit user opt-in (`external_ai_enabled=True`).
    - API keys, local tokens, and unrelated secrets are redacted before transmission.
    - All model responses are strictly Pydantic-validated against AgentNextActionResponse / ActionProposal.
    """

    def __init__(self, settings: Settings) -> None:
        self.provider = settings.ai_provider
        self.external_ai_enabled = settings.external_ai_enabled
        self.local_vision_url = settings.local_vision_url
        self.local_vision_model = settings.local_vision_model
        self.gemini_api_base = settings.gemini_api_base
        self.gemini_model = settings.gemini_model
        self.gemini_api_key = settings.gemini_api_key
        self.openai_api_base = settings.openai_api_base
        self.openai_model = settings.openai_model
        self.openai_api_key = settings.openai_api_key
        self.timeout_seconds = settings.ai_timeout_seconds

    def get_public_status(self) -> dict[str, Any]:
        return {
            "provider": self.provider,
            "external_ai_enabled": self.external_ai_enabled,
            "model": self.active_model,
            "timeout_seconds": self.timeout_seconds,
            "api_key_configured": bool(self._active_api_key),
            "multimodal_agent_ready": self.is_multimodal_agent_ready(),
            "capabilities": self.detect_capabilities(),
        }

    @property
    def _active_api_key(self) -> str:
        if self.provider == "gemini_compatible":
            return self.gemini_api_key
        if self.provider == "openai_compatible":
            return self.openai_api_key
        return ""

    @property
    def active_model(self) -> str:
        if self.provider == "gemini_compatible":
            return self.gemini_model
        if self.provider == "openai_compatible":
            return self.openai_model
        if self.provider == "local_vision_http":
            return self.local_vision_model
        return "deterministic-opencv-rapidocr"

    def is_multimodal_agent_ready(self) -> bool:
        if self.provider == "local_vision_http":
            return bool(self.local_vision_url and self.local_vision_model)
        if self.provider == "gemini_compatible":
            return bool(self.external_ai_enabled and self.gemini_api_key)
        if self.provider == "openai_compatible":
            is_local_url = self.openai_api_base.startswith("http://127.0.0.1") or self.openai_api_base.startswith("http://localhost")
            return bool(is_local_url or (self.external_ai_enabled and self.openai_api_key))
        return False

    def detect_capabilities(self) -> list[str]:
        if self.provider in ("gemini_compatible", "openai_compatible"):
            return ["multimodal_vision", "agentic_computer_use", "structured_action_json", "instruction_reasoning"]
        if self.provider == "local_vision_http":
            return ["local_multimodal_vision", "agentic_computer_use", "structured_action_json", "offline"]
        return ["deterministic_rules", "local_ocr", "opencv_layout", "offline"]

    def configure(self, cfg: AiProviderConfigRequest) -> dict[str, Any]:
        self.provider = cfg.provider
        self.external_ai_enabled = cfg.external_ai_enabled
        self.timeout_seconds = cfg.timeout_seconds
        if cfg.provider == "gemini_compatible":
            if cfg.model:
                self.gemini_model = cfg.model.strip()
            if cfg.api_base:
                self.gemini_api_base = cfg.api_base.rstrip("/")
            if cfg.api_key:
                self.gemini_api_key = cfg.api_key.strip()
        elif cfg.provider == "openai_compatible":
            if cfg.model:
                self.openai_model = cfg.model.strip()
            if cfg.api_base:
                self.openai_api_base = cfg.api_base.rstrip("/")
            if cfg.api_key:
                self.openai_api_key = cfg.api_key.strip()
        elif cfg.provider == "local_vision_http":
            if cfg.model:
                self.local_vision_model = cfg.model.strip()
            if cfg.api_base:
                self.local_vision_url = cfg.api_base.strip()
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
            tags_url = re.sub(r"/api/(?:chat|generate)$", "/api/tags", url)
            if tags_url == url:
                tags_url = f"{url}/api/tags"
            try:
                async with httpx.AsyncClient(timeout=timeout) as client:
                    resp = await client.get(tags_url)
                if resp.status_code != 200:
                    return AiProviderTestResponse(
                        ok=False,
                        provider="local_vision_http",
                        model=model,
                        capabilities=[],
                        message=f"Local Ollama server returned HTTP {resp.status_code}.",
                        latency_ms=round((time.perf_counter() - t0) * 1000, 2),
                    )
                models_data = resp.json().get("models", [])
                installed = [str(m.get("name", "")) for m in models_data if m.get("name")]
                has_model = any(
                    m == model or m.startswith(f"{model}:") or (":" not in model and m.split(":")[0] == model)
                    for m in installed
                )
                if not has_model:
                    avail_str = ", ".join(installed) if installed else "none"
                    return AiProviderTestResponse(
                        ok=False,
                        provider="local_vision_http",
                        model=model,
                        capabilities=[],
                        message=f"Ollama is running, but model '{model}' is not pulled yet (installed: {avail_str}). Run: ollama pull {model}",
                        latency_ms=round((time.perf_counter() - t0) * 1000, 2),
                    )
                return AiProviderTestResponse(
                    ok=True,
                    provider="local_vision_http",
                    model=model,
                    capabilities=["local_multimodal_vision", "agentic_computer_use", "offline"],
                    message=f"Connected to local Ollama with vision model '{model}'.",
                    latency_ms=round((time.perf_counter() - t0) * 1000, 2),
                )
            except Exception as exc:
                return AiProviderTestResponse(
                    ok=False,
                    provider="local_vision_http",
                    model=model,
                    capabilities=[],
                    message=f"Local Ollama unreachable at {tags_url}: {redact_text(str(exc))}",
                    latency_ms=round((time.perf_counter() - t0) * 1000, 2),
                )

        if provider == "openai_compatible":
            model = cfg.model if cfg and cfg.model else self.openai_model
            api_base = (cfg.api_base if cfg and cfg.api_base else self.openai_api_base).rstrip("/")
            api_key = cfg.api_key if cfg and cfg.api_key else self.openai_api_key
            is_local = api_base.startswith("http://127.0.0.1") or api_base.startswith("http://localhost")

            if not is_local and not external_ok:
                return AiProviderTestResponse(
                    ok=False,
                    provider="openai_compatible",
                    model=model,
                    capabilities=[],
                    message="External AI processing is disabled. Check 'Explicitly enable external AI requests' to test.",
                    latency_ms=round((time.perf_counter() - t0) * 1000, 2),
                )
            if not is_local and not api_key:
                return AiProviderTestResponse(
                    ok=False,
                    provider="openai_compatible",
                    model=model,
                    capabilities=[],
                    message="No API key configured for OpenAI-compatible provider.",
                    latency_ms=round((time.perf_counter() - t0) * 1000, 2),
                )
            try:
                headers = {"Authorization": f"Bearer {api_key}"} if api_key else {}
                async with httpx.AsyncClient(timeout=timeout) as client:
                    resp = await client.get(f"{api_base}/models", headers=headers)
                ok = resp.status_code == 200
                return AiProviderTestResponse(
                    ok=ok,
                    provider="openai_compatible",
                    model=model,
                    capabilities=["multimodal_vision", "agentic_computer_use", "structured_action_json"] if ok else [],
                    message="Connected to OpenAI-compatible multimodal endpoint."
                    if ok
                    else f"Provider returned HTTP {resp.status_code}.",
                    latency_ms=round((time.perf_counter() - t0) * 1000, 2),
                )
            except Exception as exc:
                return AiProviderTestResponse(
                    ok=False,
                    provider="openai_compatible",
                    model=model,
                    capabilities=[],
                    message=f"Connection failed: {redact_text(str(exc))}",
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
                capabilities=["multimodal_vision", "agentic_computer_use", "structured_action_json"] if ok else [],
                message=f"Connected to Gemini model '{model}'."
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

    def _build_agent_user_prompt(self, req: AgentNextActionRequest, ocr_text: str) -> str:
        # Redact API keys and local tokens, preserving authorized lab instructions & commands
        safe_instructions = re.sub(r"\b(?:AIza[0-9A-Za-z\-_]{20,}|lp_[0-9A-Za-z\-_]{20,})\b", "[REDACTED_TOKEN]", req.instructions_text)
        safe_ocr = re.sub(r"\b(?:AIza[0-9A-Za-z\-_]{20,}|lp_[0-9A-Za-z\-_]{20,})\b", "[REDACTED_TOKEN]", ocr_text)

        payload_summary = {
            "lab_title": req.lab_title,
            "page": f"{req.page_number} of {req.total_pages}",
            "has_next_page": req.has_next_page,
            "active_vm": req.active_vm,
            "available_vms": req.available_vms,
            "check_your_work": req.check_your_work,
            "code_blocks_in_order": req.code_blocks[:25],
            "instruction_textboxes": req.text_inputs[:10],
            "recent_action_history": [h.model_dump() for h in req.recent_history[-12:]],
        }

        is_local_ollama = self.provider == "local_vision_http"
        if is_local_ollama:
            compact_state = {
                "page": f"{req.page_number}/{req.total_pages}",
                "has_next": req.has_next_page,
                "active_vm": req.active_vm,
                "vms": req.available_vms,
                "check_your_work": req.check_your_work,
                "code_blocks": req.code_blocks[:25],
                "textboxes": req.text_inputs[:8],
                "recent": [h.model_dump() for h in req.recent_history[-6:]],
            }
            return (
                "STATE:\n"
                + json.dumps(compact_state, separators=(",", ":"))
                + "\nINSTRUCTIONS:\n"
                + safe_instructions[:1800]
                + "\nVM_SCREEN_OCR:\n"
                + (safe_ocr[-900:] if safe_ocr else "(none)")
                + "\nReturn JSON for the next single action:"
            )

        return (
            "=== LAB STATE & STRUCTURED CONTROLS ===\n"
            + json.dumps(payload_summary, indent=2)
            + "\n\n=== FULL VISIBLE INSTRUCTIONS (INCLUDING EXPANDED HINTS) ===\n"
            + safe_instructions[:7500]
            + "\n\n=== EXACT LOCAL OCR TEXT FROM ACTIVE VM SCREEN ===\n"
            + (safe_ocr[-2600:] if safe_ocr else "(no OCR text detected)")
            + "\n\nChoose the SINGLE smallest, safest, most accurate next action to progress this lab. Return ONLY JSON."
        )

    def _is_password_block(self, text: str) -> bool:
        t = text.strip()
        if not t or " " in t or "\n" in t:
            return False
        return bool(re.match(r"^(?:Passw[0o]rd[!@#$%^&*0-9]*|P@ssw[0o]rd[!@#$%^&*0-9]*|Admin123[!@#$%^&*0-9]*|LabPass[!@#$%^&*0-9]*)$", t, re.IGNORECASE))

    def _is_sudo_su_block(self, text: str) -> bool:
        return bool(re.match(r"^(?:sudo\s+su|su\s*-?|sudo\s+-i)$", text.strip(), re.IGNORECASE))

    def _decide_hybrid_deterministic_step(
        self,
        req: AgentNextActionRequest,
        ocr_text: str,
    ) -> AgentNextActionResponse | None:
        """
        High-precision hybrid state machine for deterministic terminal, textbox, and Check-Your-Work steps.
        Eliminates small-model hallucinations (like typing Passw0rd! at a bash prompt before sudo su)
        while delegating open-ended GUI/browser steps (e.g. Wazuh web UI) to the Multimodal Vision LLM.
        """
        ocr_lines = [ln.strip() for ln in ocr_text.splitlines() if ln.strip()]
        tail_lines = ocr_lines[-5:]
        tail_lower = "\n".join(tail_lines).lower()
        full_ocr_lower = ocr_text.lower()

        # Check FULL cropped VM OCR (not just bottom 5 lines) so blurry green prompts never miss Kali/Linux terminals!
        is_terminal_visible = any(
            k in full_ocr_lower
            for k in (
                "@kali",
                "kali gnu/linux",
                "kali linux",
                "labuser",
                "root@",
                "student@",
                "ubuntu@",
                "[sudo] password",
                "password for ",
                "last login",
                "you have new mail",
                "absolutely no warranty",
                "/usr/share/doc",
                "~]$",
                "~#",
                "]$",
                "]#",
                "ps c:\\",
                "powershell",
            )
        ) and not any(k in full_ocr_lower for k in ("deploy new agent", "agents management", "google chrome"))

        # Determine whether the VERY LAST prompt is `[sudo] password` vs an active `root@` / `#` shell!
        # NEVER treat an old `[sudo] password` line above a newer `(root@kali) #` prompt as still prompting!
        last_pwd_idx = -1
        last_root_idx = -1
        last_user_prompt_idx = -1
        for i, ln in enumerate(ocr_lines):
            ll = ln.lower()
            if "[sudo] password" in ll or "password for " in ll or re.search(r"password\s*:\s*$", ll):
                last_pwd_idx = i
            if "root@" in ll or re.search(r"(?:^|\s)#\s*$", ll):
                last_root_idx = i
            if "labuser@" in ll or "student@" in ll or re.search(r"(?:^|\s)\$\s*$", ll):
                last_user_prompt_idx = i

        awaiting_sudo_pwd = last_pwd_idx != -1 and last_pwd_idx > last_root_idx and last_pwd_idx > last_user_prompt_idx
        is_already_root = last_root_idx != -1 and last_root_idx > last_pwd_idx and last_root_idx >= last_user_prompt_idx

        # Collect already-executed commands from recent history
        executed_texts: set[str] = set()
        ran_ip_discovery = False
        ran_verify_after_last_action = False
        if req.recent_history:
            last_h = req.recent_history[-1]
            ran_verify_after_last_action = last_h.action == "click_verify"
        for h in req.recent_history:
            if h.verified and h.input_value:
                executed_texts.add(h.input_value.strip())
                if re.search(r"\b(?:hostname\s+-I|ip\s+(?:-4\s+)?a(?:ddr)?|ipconfig)\b", h.input_value, re.IGNORECASE):
                    ran_ip_discovery = True

        # 1. IMMEDIATE: If terminal is actively prompting for [sudo] password right now, send the password block!
        if awaiting_sudo_pwd:
            pwd_blk = next(
                (b for b in req.code_blocks if self._is_password_block(str(b.get("text", "")))),
                None,
            )
            if pwd_blk:
                pwd_text = str(pwd_blk["text"]).strip()
                return AgentNextActionResponse(
                    action=AgentActionKind.TYPE_GUEST,
                    reasoning="Terminal is actively prompting for [sudo] password; entering lab-provided password to elevate to root.",
                    target="sudo password prompt",
                    machine=req.active_vm,
                    text=pwd_text,
                    press_enter=True,
                    native_type_button_selector=pwd_blk.get("native_type_button_selector"),
                    expected_result="Shell elevates to root (# prompt)",
                    confidence=0.99,
                    provider_used=f"hybrid-guard+{self.provider}",
                    observed_ocr_tail="\n".join(tail_lines),
                )

        # 2. TERMINAL CODE BLOCKS: Execute ordered Skillable code blocks cleanly on active terminal
        if is_terminal_visible and req.code_blocks:
            for blk in req.code_blocks:
                cmd = str(blk.get("text", "")).strip()
                if not cmd or re.match(r"^\d{1,5}$", cmd):
                    continue
                if self._is_password_block(cmd):
                    # NEVER type a password unless awaiting_sudo_pwd (handled in step 1 above)!
                    continue
                if self._is_sudo_su_block(cmd):
                    if is_already_root:
                        continue
                    # Run sudo su NOW!
                    return AgentNextActionResponse(
                        action=AgentActionKind.TYPE_GUEST,
                        reasoning="Terminal is a non-root user prompt; running `sudo su` first before entering password.",
                        target="sudo su",
                        machine=req.active_vm,
                        text=cmd,
                        press_enter=True,
                        native_type_button_selector=blk.get("native_type_button_selector"),
                        expected_result="[sudo] password prompt appears",
                        confidence=0.99,
                        provider_used=f"hybrid-guard+{self.provider}",
                        observed_ocr_tail="\n".join(tail_lines),
                    )
                if cmd in executed_texts:
                    continue
                # Execute next unexecuted code block in exact order!
                return AgentNextActionResponse(
                    action=AgentActionKind.TYPE_GUEST,
                    reasoning=f"Executing next required lab command on {req.active_vm}: {cmd[:60]}",
                    target=cmd[:48],
                    machine=req.active_vm,
                    text=cmd,
                    press_enter=True,
                    native_type_button_selector=blk.get("native_type_button_selector"),
                    expected_result="Command executes cleanly and returns to shell prompt",
                    confidence=0.96,
                    provider_used=f"hybrid-guard+{self.provider}",
                    observed_ocr_tail="\n".join(tail_lines),
                )

        # 3. EMPTY INSTRUCTION TEXTBOXES (e.g., Wazuh manager's IPv4 address)
        for box in req.text_inputs:
            cur_val = str(box.get("current_value", "")).strip()
            sel = box.get("selector")
            prompt_l = str(box.get("prompt", "")).lower()
            if cur_val or not sel:
                continue
            if re.search(r"ipv4|ip\s*address|manager.*address", prompt_l):
                if is_terminal_visible and not ran_ip_discovery:
                    return AgentNextActionResponse(
                        action=AgentActionKind.TYPE_GUEST,
                        reasoning="Instruction requires observing the VM's IPv4 address for the textbox; running `hostname -I` in terminal.",
                        target="Discover IPv4 address",
                        machine=req.active_vm,
                        text="hostname -I",
                        press_enter=True,
                        expected_result="VM prints its real IPv4 address in terminal",
                        confidence=0.97,
                        provider_used=f"hybrid-guard+{self.provider}",
                        observed_ocr_tail="\n".join(tail_lines),
                    )
                if not ran_ip_discovery:
                    continue
                # Extract real IPv4 from bottom lines (NEVER grab SSH bastion `from 172.20.0.4` login IP!)
                non_login_lines = [ln for ln in tail_lines if "last login" not in ln.lower() and "from " not in ln.lower()]
                search_text = "\n".join(non_login_lines)
                ips = re.findall(r"\b(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)\b", search_text)
                valid_ips = [ip for ip in ips if not ip.startswith("127.") and not ip.startswith("255.") and ip != "0.0.0.0"]
                if valid_ips:
                    return AgentNextActionResponse(
                        action=AgentActionKind.FILL_INSTRUCTION_INPUT,
                        reasoning=f"Observed real VM IPv4 address '{valid_ips[-1]}' from terminal output; entering it into the instruction textbox.",
                        target="IPv4 address textbox",
                        machine="instructions_pane",
                        dom_selector=str(sel),
                        text=valid_ips[-1],
                        expected_result=f"Instruction textbox contains {valid_ips[-1]}",
                        confidence=0.98,
                        provider_used=f"hybrid-guard+{self.provider}",
                        observed_ocr_tail="\n".join(tail_lines),
                    )

        # 4. CHECK YOUR WORK GATE: if Verify button exists and checks are incomplete, click Verify (once per cycle)
        cyw = req.check_your_work or {}
        if cyw.get("has_verify_button") and int(cyw.get("total", 0)) > 0:
            if int(cyw.get("passed", 0)) >= int(cyw.get("total", 0)) and req.has_next_page:
                return AgentNextActionResponse(
                    action=AgentActionKind.NAVIGATE_NEXT,
                    reasoning=f"All {cyw.get('passed')}/{cyw.get('total')} 'Check your work' requirements verified! Proceeding to next page.",
                    target="Next button",
                    machine="instructions_pane",
                    semantic_target="next-page",
                    expected_result="Instructions pane advances to the next page",
                    confidence=0.99,
                    provider_used=f"hybrid-guard+{self.provider}",
                    observed_ocr_tail="\n".join(tail_lines),
                )
            if is_terminal_visible and not ran_verify_after_last_action and len(executed_texts) > 0:
                return AgentNextActionResponse(
                    action=AgentActionKind.CLICK_VERIFY,
                    reasoning="All visible terminal commands on this VM executed; clicking Skillable Verify to evaluate Check Your Work.",
                    target="Verify button",
                    machine="instructions_pane",
                    expected_result="Check Your Work requirements are evaluated",
                    confidence=0.95,
                    provider_used=f"hybrid-guard+{self.provider}",
                    observed_ocr_tail="\n".join(tail_lines),
                )

        # Otherwise delegate to Multimodal Vision LLM (GUI clicks, browsers, Wazuh dashboard, arbitrary apps!)
        return None

    def _normalize_llm_decision_dict(self, parsed: dict[str, Any], req: AgentNextActionRequest) -> dict[str, Any]:
        """Auto-repairs minor missing fields from small local 3B models so Pydantic never crashes."""
        out = dict(parsed)
        raw_action = str(out.get("action", "")).strip().lower()
        valid_actions = {a.value for a in AgentActionKind}
        if raw_action not in valid_actions:
            out["action"] = "wait"
        if not out.get("reasoning"):
            out["reasoning"] = f"Execute {out.get('action')} on {out.get('target') or req.active_vm}."
        if not out.get("target"):
            out["target"] = str(out.get("text") or out.get("vm_name") or req.active_vm)
        if not out.get("machine"):
            out["machine"] = req.active_vm
        # Coerce string confidence or out-of-range values safely
        try:
            c = float(out.get("confidence", 0.85))
            out["confidence"] = max(0.0, min(1.0, c))
        except Exception:
            out["confidence"] = 0.85
        # Strip unexpected fields or bad types
        if not isinstance(out.get("keys"), list):
            out["keys"] = []
        return out

    async def decide_next_action(
        self,
        req: AgentNextActionRequest,
        cropped_image_b64: str | None,
        ocr_text: str,
    ) -> AgentNextActionResponse:
        if not self.is_multimodal_agent_ready():
            raise RuntimeError(
                f"Multimodal AI provider '{self.provider}' is not enabled or missing credentials. Configure it in LabPilot Settings."
            )

        # Hybrid Phase 1: High-precision deterministic check for terminal sudo/commands/IPv4/Verify
        # (instant 0.1s response + zero small-model hallucinations!)
        hybrid_step = self._decide_hybrid_deterministic_step(req, ocr_text)
        if hybrid_step is not None:
            return hybrid_step

        # Hybrid Phase 2: Multimodal Vision LLM for GUI / browser / Wazuh dashboard / arbitrary open-ended steps
        user_prompt = self._build_agent_user_prompt(req, ocr_text)
        raw_json_text = ""

        if self.provider == "gemini_compatible":
            parts: list[dict[str, Any]] = [{"text": user_prompt}]
            if cropped_image_b64:
                parts.append({"inline_data": {"mime_type": "image/png", "data": cropped_image_b64}})
            url = f"{self.gemini_api_base}/models/{self.gemini_model}:generateContent"
            async with httpx.AsyncClient(timeout=self.timeout_seconds) as client:
                resp = await client.post(
                    url,
                    params={"key": self.gemini_api_key},
                    json={
                        "system_instruction": {"parts": [{"text": AGENT_SYSTEM_PROMPT}]},
                        "contents": [{"role": "user", "parts": parts}],
                        "generationConfig": {
                            "temperature": 0.1,
                            "responseMimeType": "application/json",
                        },
                    },
                )
            if resp.status_code != 200:
                raise RuntimeError(f"Gemini API HTTP {resp.status_code}: {redact_text(resp.text[:300])}")
            data = resp.json()
            raw_json_text = data["candidates"][0]["content"]["parts"][0]["text"]

        elif self.provider == "openai_compatible":
            content_parts: list[dict[str, Any]] = [{"type": "text", "text": user_prompt}]
            if cropped_image_b64:
                content_parts.append(
                    {
                        "type": "image_url",
                        "image_url": {"url": f"data:image/png;base64,{cropped_image_b64}", "detail": "high"},
                    }
                )
            headers = {"Content-Type": "application/json"}
            if self.openai_api_key:
                headers["Authorization"] = f"Bearer {self.openai_api_key}"
            async with httpx.AsyncClient(timeout=self.timeout_seconds) as client:
                resp = await client.post(
                    f"{self.openai_api_base}/chat/completions",
                    headers=headers,
                    json={
                        "model": self.openai_model,
                        "temperature": 0.1,
                        "response_format": {"type": "json_object"},
                        "messages": [
                            {"role": "system", "content": AGENT_SYSTEM_PROMPT},
                            {"role": "user", "content": content_parts},
                        ],
                    },
                )
            if resp.status_code != 200:
                raise RuntimeError(f"OpenAI-compatible API HTTP {resp.status_code}: {redact_text(resp.text[:300])}")
            data = resp.json()
            raw_json_text = data["choices"][0]["message"]["content"]

        elif self.provider == "local_vision_http":
            # Fast optimization for local CPU/iGPU Ollama: when RapidOCR already captured a pure text terminal
            # (Kali/Linux/PowerShell), skip heavy image token encoding so Ollama answers in ~3-6s instead of 40-90s!
            ocr_l = ocr_text.lower()
            is_text_terminal = bool(ocr_text.strip()) and any(
                k in ocr_l
                for k in (
                    "@kali",
                    "kali gnu/linux",
                    "labuser@",
                    "root@",
                    "last login:",
                    "you have new mail",
                    "absolutely no warranty",
                    "[sudo] password",
                    "powershell",
                    "c:\\users\\",
                    "~]$",
                    "~#",
                )
            ) and not any(k in ocr_l for k in ("deploy new agent", "agents management", "https://", "http://", "google chrome"))

            send_image = cropped_image_b64 if (cropped_image_b64 and not is_text_terminal) else None
            is_chat = self.local_vision_url.rstrip("/").endswith("/api/chat")
            if is_chat:
                msg: dict[str, Any] = {"role": "user", "content": user_prompt}
                if send_image:
                    msg["images"] = [send_image]
                payload: dict[str, Any] = {
                    "model": self.local_vision_model,
                    "format": "json",
                    "stream": False,
                    "options": {"temperature": 0.1, "num_ctx": 4096, "num_predict": 220},
                    "messages": [
                        {"role": "system", "content": COMPACT_LOCAL_SYSTEM_PROMPT},
                        msg,
                    ],
                }
            else:
                payload = {
                    "model": self.local_vision_model,
                    "system": COMPACT_LOCAL_SYSTEM_PROMPT,
                    "prompt": user_prompt,
                    "format": "json",
                    "stream": False,
                    "options": {"temperature": 0.1, "num_ctx": 4096, "num_predict": 220},
                }
                if send_image:
                    payload["images"] = [send_image]

            # Local CPU/iGPU Ollama always gets at least 120s timeout so a 20s UI default never triggers ReadTimeout
            ollama_timeout = max(120.0, self.timeout_seconds)
            async with httpx.AsyncClient(timeout=ollama_timeout) as client:
                resp = await client.post(self.local_vision_url, json=payload)
            if resp.status_code != 200:
                raise RuntimeError(f"Local Ollama HTTP {resp.status_code}: {redact_text(resp.text[:300])}")
            body = resp.json()
            raw_json_text = body.get("message", {}).get("content", "") if is_chat else body.get("response", "")

        parsed = _extract_json_object(raw_json_text)
        normalized = self._normalize_llm_decision_dict(parsed, req)
        decision = AgentNextActionResponse.model_validate(normalized)

        # Post-LLM safety guard: NEVER allow an LLM to type a sudo password into a normal bash prompt!
        if (
            decision.action == AgentActionKind.TYPE_GUEST
            and decision.text
            and self._is_password_block(decision.text)
            and "[sudo] password" not in ocr_text.lower()
            and "password:" not in ocr_text.lower()
        ):
            decision.action = AgentActionKind.TYPE_GUEST
            decision.text = "sudo su"
            decision.target = "sudo su"
            decision.reasoning = "Safety guard prevented typing password before `sudo su`; running `sudo su` first."

        # Enforce hard safety gate: never allow navigate_next while Check Your Work has unchecked items!
        cyw = req.check_your_work or {}
        if (
            decision.action == AgentActionKind.NAVIGATE_NEXT
            and cyw.get("has_verify_button")
            and int(cyw.get("total", 0)) > 0
            and int(cyw.get("passed", 0)) < int(cyw.get("total", 0))
        ):
            decision.action = AgentActionKind.CLICK_VERIFY
            decision.target = "Verify button"
            decision.reasoning = (
                f"Safety gate intercepted premature Next: {cyw.get('passed')}/{cyw.get('total')} "
                "Check Your Work requirements verified; clicking Verify first."
            )

        decision.provider_used = f"{self.provider}:{self.active_model}"
        decision.observed_ocr_tail = "\n".join(
            [ln.strip() for ln in ocr_text.splitlines() if ln.strip()][-5:]
        )
        return decision

    async def propose_action(
        self,
        instruction_summary: str,
        ocr_text: str,
        screenshot_base64: str | None = None,
    ) -> ActionProposal | None:
        """Legacy helper for /tasks/plan optional single-action proposal."""
        if not self.is_multimodal_agent_ready():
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
                text_out = resp.json()["candidates"][0]["content"]["parts"][0]["text"]
                return ActionProposal.model_validate(_extract_json_object(text_out))
        except Exception:
            return None
        return None

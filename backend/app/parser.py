from __future__ import annotations

import re
import uuid
from typing import Any

from .models import (
    ActionProposal,
    ActionType,
    InstructionParseRequest,
    InstructionParseResponse,
    ParsedStep,
    StructuredTask,
    TaskPlanRequest,
    TaskPlanResponse,
    TaskStatus,
    TaskVerifyRequest,
    TaskVerifyResponse,
)
from .vision import ComputerVisionEngine, compute_visual_change_ratio, decode_base64_image

EXPLANATORY_PREFIXES = (
    "note:",
    "tip:",
    "info:",
    "background:",
    "overview:",
    "in this lab",
    "this lab introduces",
    "for more information",
)

DESTRUCTIVE_KEYWORDS = (
    "end lab",
    "submit lab",
    "submit assessment",
    "reset machine",
    "reset vm",
    "format ",
    "rm -rf",
    "del /f",
    "shutdown",
    "delete all",
    "complete lab",
    "grade lab",
)

PANE_SETTINGS_PATTERNS = (
    re.compile(r"(?i)\bsettings?\b.*\b(instructions?\s+pane|display|text[\s-]?size|color[\s-]?mode|theme|appearance|gear)\b"),
    re.compile(r"(?i)\b(text[\s-]?size|color[\s-]?mode|font[\s-]?size|dark\s+mode|light\s+mode)\b.*\b(settings?|gear|instructions?\s+pane)\b"),
    re.compile(r"(?i)\bchange\s+the\s+display\s+of\s+the\s+instructions\b"),
    re.compile(r"(?i)\bclick\s+(?:the\s+)?settings\s+(?:gear|icon|button)\b"),
)

VM_ACTION_KEYWORDS = (
    "log in",
    "login",
    "sign in",
    "virtual machine",
    "desktop",
    "start menu",
    "powershell",
    "command prompt",
    "terminal",
    "file explorer",
    "control panel",
    "windows settings",
    "run the command",
    "execute",
    "open notepad",
    "open bash",
    "switch to",
    "server manager",
    "active directory",
    "type the password",
)

COMMAND_PATTERN = re.compile(
    r"(?:`([^`]+)`|\"([^\"]+)\"|'([^']+)'|\b((?:ipconfig|ifconfig|ping|netstat|whoami|hostname|dir|ls|cd|cat|grep|pwd|mkdir|echo|chmod|chown|sudo|systemctl|Get-[A-Za-z0-9]+|Set-[A-Za-z0-9]+|New-[A-Za-z0-9]+|Test-[A-Za-z0-9]+)[^\n.;]*))"
)

PATH_PATTERN = re.compile(r"([A-Za-z]:\\[^\s,;\"']+|/(?:etc|var|home|opt|usr|tmp|root)/[^\s,;\"']+)")


class InstructionParserAndPlanner:
    """Deterministic parser, task planner, and verifier for Skillable / Cengage lab instructions."""

    def __init__(self, vision_engine: ComputerVisionEngine | None = None) -> None:
        self.vision = vision_engine

    def parse(self, req: InstructionParseRequest) -> InstructionParseResponse:
        ocr_notes: list[str] = []
        if req.instruction_images_base64 and self.vision and self.vision.ocr.available:
            for img_b64 in req.instruction_images_base64:
                try:
                    img = decode_base64_image(img_b64)
                    _, txt, _ = self.vision.ocr.extract(img, redact_sensitive=True)
                    if txt.strip():
                        ocr_notes.append(txt.strip())
                except Exception:
                    continue

        combined_lines: list[tuple[str, dict[str, Any]]] = []
        if req.blocks:
            for blk in sorted(req.blocks, key=lambda b: b.order):
                text = blk.text.strip()
                if text:
                    combined_lines.append(
                        (
                            text,
                            {
                                "is_code": blk.is_code,
                                "is_type_text": blk.is_type_text,
                                "is_checkbox": blk.is_checkbox,
                                "checked": blk.checked,
                                "selector": blk.selector,
                                "tag": blk.tag.lower(),
                            },
                        )
                    )
        elif req.raw_text.strip():
            for line in req.raw_text.splitlines():
                t = line.strip()
                if t:
                    combined_lines.append((t, {"tag": "p"}))

        for note in ocr_notes:
            combined_lines.append((f"[OCR Image] {note}", {"tag": "img_ocr"}))

        full_text = "\n".join(line for line, _ in combined_lines)
        affirmative_text = re.sub(
            r"(?i)\b(?:without|do\s+not(?:\s+need\s+to)?|don't(?:\s+need\s+to)?|no\s+need\s+to|not\s+required\s+to)\s+[^.!?\n]*",
            " ",
            full_text,
        )
        affirmative_lower = affirmative_text.lower()

        involves_pane_settings = any(p.search(full_text) for p in PANE_SETTINGS_PATTERNS)

        # Detect explicitly referenced VMs from available_vms
        vm_names = [vm.name for vm in req.available_vms]
        required_vms: list[str] = []
        for vm_name in vm_names:
            if re.search(rf"\b{re.escape(vm_name)}\b", affirmative_text, re.IGNORECASE):
                required_vms.append(vm_name)

        # Distinguish whether the current page truly requires VM interaction
        explicit_vm_action = any(kw in affirmative_lower for kw in VM_ACTION_KEYWORDS)
        involves_vm_interaction = (explicit_vm_action or len(required_vms) > 0) and not (
            involves_pane_settings and not explicit_vm_action and len(required_vms) == 0
        )

        steps: list[ParsedStep] = []
        idx = 0
        for line, meta in combined_lines:
            idx += 1
            lower = line.lower()
            is_explanatory = (
                meta.get("tag") in ("h1", "h2", "h3", "h4")
                or any(lower.startswith(pref) for pref in EXPLANATORY_PREFIXES)
                or (len(line) < 4)
            )
            is_optional = any(
                k in lower
                for k in ("optional", "if you wish", "if desired", "you may choose", "leave unchanged", "customize")
            )
            is_question = "?" in line or any(
                k in lower for k in ("record the", "what is the", "enter the observed", "note the output", "answer:")
            )
            requires_observation = is_question or any(
                k in lower for k in ("verify", "observe", "confirm", "check that", "notice that")
            )
            is_destructive = any(k in lower for k in DESTRUCTIVE_KEYWORDS)

            # Extract commands and exact values preserving original casing/punctuation
            commands: list[str] = []
            exact_values: list[str] = []
            if meta.get("is_code") or meta.get("is_type_text"):
                commands.append(line)
                exact_values.append(line)
            else:
                for match in COMMAND_PATTERN.finditer(line):
                    val = next((g for g in match.groups() if g), None)
                    if val:
                        exact_values.append(val)
                        if any(
                            cmd_kw in lower
                            for cmd_kw in ("run", "execute", "type", "command", "terminal", "powershell", "prompt", "enter")
                        ):
                            commands.append(val)
                for pm in PATH_PATTERN.finditer(line):
                    if pm.group(1) not in exact_values:
                        exact_values.append(pm.group(1))

            # Target VM for this step
            step_vm: str | None = None
            for vm_name in vm_names:
                if re.search(rf"\b{re.escape(vm_name)}\b", line, re.IGNORECASE):
                    step_vm = vm_name
                    break
            if step_vm is None and involves_vm_interaction:
                step_vm = required_vms[0] if required_vms else req.active_vm

            req_app = self._detect_application(lower)
            action_hint = self._classify_action(lower, meta, involves_pane_settings, is_explanatory)
            ui_targets = self._extract_ui_targets(line, lower)

            steps.append(
                ParsedStep(
                    step_index=idx,
                    original_instruction=line,
                    is_optional=is_optional,
                    is_question=is_question,
                    requires_observation=requires_observation,
                    is_explanatory_only=is_explanatory and not meta.get("is_checkbox"),
                    is_destructive=is_destructive,
                    target_vm=step_vm,
                    required_application=req_app,
                    action_hint=action_hint,
                    exact_values=exact_values,
                    commands=commands,
                    ui_targets=ui_targets,
                    prerequisites=[idx - 1] if idx > 1 else [],
                    already_completed=bool(meta.get("checked", False)),
                )
            )

        summary = (
            f"Page {req.page_number}/{req.total_pages}: "
            + (
                "Instructions pane display settings (no VM login required)"
                if involves_pane_settings and not involves_vm_interaction
                else f"{len([s for s in steps if not s.is_explanatory_only])} actionable instruction step(s)"
            )
        )

        return InstructionParseResponse(
            page_number=req.page_number,
            total_pages=req.total_pages,
            summary=summary,
            involves_vm_interaction=involves_vm_interaction,
            involves_pane_settings=involves_pane_settings,
            required_vms=required_vms,
            steps=steps,
            ocr_extracted_notes=ocr_notes,
        )

    def plan(self, req: TaskPlanRequest) -> TaskPlanResponse:
        tasks: list[StructuredTask] = []
        warnings: list[str] = []
        page = req.page_number

        # Special high-precision workflow for Section 11 Reference Screenshot Acceptance Scenario:
        # Instructions pane Settings gear / display options (text size & color mode) without touching VM login!
        if req.parsed.involves_pane_settings and not req.parsed.involves_vm_interaction:
            t1_id = f"p{page}-open-settings"
            t2_id = f"p{page}-verify-display-options"
            t3_id = f"p{page}-close-settings"
            t4_id = f"p{page}-next-page"

            tasks.append(
                StructuredTask(
                    task_id=t1_id,
                    instruction_page=page,
                    original_instruction="Open the Settings dialog in the instructions pane.",
                    target_vm="instructions_pane",
                    required_application="Skillable Instructions Pane",
                    required_action=ActionType.CLICK_DOM,
                    target_element="Settings gear button",
                    expected_result="Settings dialog is visible with display options",
                    verification_method="dom_settings_dialog_open",
                    confidence=0.98,
                    dom_selector="[data-labpilot='settings-gear'], button[aria-label*='Settings' i], .settings-gear, #settingsBtn",
                )
            )
            tasks.append(
                StructuredTask(
                    task_id=t2_id,
                    instruction_page=page,
                    original_instruction="Verify that text-size and color-mode display options are visible (leave optional settings unchanged).",
                    target_vm="instructions_pane",
                    required_application="Skillable Instructions Pane",
                    required_action=ActionType.VERIFY_DOM,
                    target_element="Text size and color mode options",
                    expected_result="Text size and color mode controls detected; optional settings unchanged",
                    verification_method="dom_display_options_visible",
                    dependencies=[t1_id],
                    confidence=0.98,
                    is_optional=False,
                )
            )
            tasks.append(
                StructuredTask(
                    task_id=t3_id,
                    instruction_page=page,
                    original_instruction="Close the Settings dialog and verify the instructions pane is restored.",
                    target_vm="instructions_pane",
                    required_application="Skillable Instructions Pane",
                    required_action=ActionType.CLICK_DOM,
                    target_element="Close Settings button",
                    expected_result="Settings dialog closed and instructions pane visible",
                    verification_method="dom_settings_dialog_closed",
                    dependencies=[t2_id],
                    confidence=0.98,
                    dom_selector="[data-labpilot='settings-close'], .settings-dialog button[aria-label*='Close' i], #closeSettingsBtn",
                )
            )
            if page < req.total_pages:
                tasks.append(
                    StructuredTask(
                        task_id=t4_id,
                        instruction_page=page,
                        original_instruction=f"Click Next to advance from page {page} to page {page + 1}.",
                        target_vm="instructions_pane",
                        required_application="Skillable Instructions Pane",
                        required_action=ActionType.NAVIGATE_NEXT,
                        target_element="Next button",
                        expected_result=f"Page number increases to {page + 1}",
                        verification_method="dom_page_incremented",
                        dependencies=[t3_id],
                        confidence=0.98,
                        dom_selector="[data-labpilot='next-page'], button.next-page, #nextPageBtn",
                    )
                )

            if req.vm_screen_state == "login_screen":
                warnings.append(
                    "Administrator login screen detected on VM, but current instruction targets only the instructions pane; skipping VM login."
                )

            next_prop = self._task_to_proposal(tasks[0], "Instruction targets display settings in instructions pane, not VM login.")
            return TaskPlanResponse(
                page_number=page,
                tasks=tasks,
                next_proposal=next_prop,
                planner_source="deterministic",
                warnings=warnings,
            )

        # Standard workflow for VM & mixed instruction pages
        prev_task_id: str | None = None
        current_vm = req.active_vm or (req.available_vms[0].name if req.available_vms else "current_lab_vm")

        # If page requires a specific VM that isn't active, insert a SELECT_VM task first
        if req.parsed.involves_vm_interaction and req.parsed.required_vms:
            needed_vm = req.parsed.required_vms[0]
            if req.active_vm and needed_vm.lower() != req.active_vm.lower():
                sel_id = f"p{page}-select-vm-{needed_vm}"
                tasks.append(
                    StructuredTask(
                        task_id=sel_id,
                        instruction_page=page,
                        original_instruction=f"Switch active virtual machine to {needed_vm}.",
                        target_vm=needed_vm,
                        required_application="Skillable Resources Tab",
                        required_action=ActionType.SELECT_VM,
                        target_element=f"VM selector for {needed_vm}",
                        input_value=needed_vm,
                        expected_result=f"Active virtual machine changes to {needed_vm}",
                        verification_method="dom_active_vm_matches",
                        confidence=0.94,
                    )
                )
                prev_task_id = sel_id
                current_vm = needed_vm

        # If page requires VM interaction AND the VM is currently on a login screen, add login task
        if req.parsed.involves_vm_interaction and req.vm_screen_state == "login_screen":
            login_id = f"p{page}-login-{current_vm}"
            tasks.append(
                StructuredTask(
                    task_id=login_id,
                    instruction_page=page,
                    original_instruction=f"Sign in to {current_vm} using lab-supplied credentials.",
                    target_vm=current_vm,
                    required_application="Guest OS Login Screen",
                    required_action=ActionType.LOGIN_VM,
                    target_element="Password field",
                    expected_result="Guest desktop becomes visible after sign-in",
                    verification_method="vision_desktop_ready",
                    dependencies=[prev_task_id] if prev_task_id else [],
                    confidence=0.90,
                )
            )
            prev_task_id = login_id

        for step in req.parsed.steps:
            if step.is_explanatory_only or step.already_completed or step.action_hint == ActionType.READ:
                continue
            if step.is_optional and not step.is_question:
                continue
            if step.action_hint == ActionType.NAVIGATE_NEXT:
                continue

            task_vm = step.target_vm or (current_vm if req.parsed.involves_vm_interaction else "instructions_pane")
            task_id = f"p{page}-s{step.step_index}"
            target_el = step.ui_targets[0] if step.ui_targets else (step.required_application or "active_window")
            input_val = step.commands[0] if step.commands else (step.exact_values[0] if step.exact_values else None)
            needs_confirm = step.is_destructive or step.is_question

            expected = self._derive_expected_result(step)
            verify_method = self._derive_verification_method(step)

            tasks.append(
                StructuredTask(
                    task_id=task_id,
                    instruction_page=page,
                    original_instruction=step.original_instruction,
                    target_vm=task_vm,
                    required_application=step.required_application or ("Guest OS" if req.parsed.involves_vm_interaction else "Instructions Pane"),
                    required_action=step.action_hint,
                    target_element=target_el,
                    input_value=input_val,
                    expected_result=expected,
                    verification_method=verify_method,
                    dependencies=[prev_task_id] if prev_task_id else [],
                    confidence=0.88 if not step.is_question else 0.78,
                    requires_confirmation=needs_confirm,
                    is_optional=step.is_optional,
                )
            )
            prev_task_id = task_id

        # Add Next page navigation when there are more pages
        if page < req.total_pages and not any(t.required_action == ActionType.NAVIGATE_NEXT for t in tasks):
            tasks.append(
                StructuredTask(
                    task_id=f"p{page}-next-page",
                    instruction_page=page,
                    original_instruction=f"Click Next to proceed to page {page + 1}.",
                    target_vm="instructions_pane",
                    required_application="Skillable Instructions Pane",
                    required_action=ActionType.NAVIGATE_NEXT,
                    target_element="Next button",
                    expected_result=f"Page number increases to {page + 1}",
                    verification_method="dom_page_incremented",
                    dependencies=[prev_task_id] if prev_task_id else [],
                    confidence=0.95,
                    dom_selector="[data-labpilot='next-page'], button.next-page, #nextPageBtn",
                )
            )

        next_proposal = self._task_to_proposal(tasks[0], "Next planned task on current page.") if tasks else None
        return TaskPlanResponse(
            page_number=page,
            tasks=tasks,
            next_proposal=next_proposal,
            planner_source="deterministic",
            warnings=warnings,
        )

    def verify(self, req: TaskVerifyRequest) -> TaskVerifyResponse:
        method = req.task.verification_method
        dom = req.dom_state or {}

        # DOM-based verifications
        if method == "dom_settings_dialog_open":
            is_open = bool(dom.get("settingsDialogOpen"))
            return TaskVerifyResponse(
                verified=is_open,
                confidence=0.99 if is_open else 0.95,
                reason="Settings dialog is open." if is_open else "Settings dialog did not open.",
                observed_evidence=f"settingsDialogOpen={is_open}",
                suggested_recovery=None if is_open else "Locate and click the Settings gear button again.",
            )

        if method == "dom_display_options_visible":
            has_text_size = bool(dom.get("hasTextSizeOption"))
            has_color_mode = bool(dom.get("hasColorModeOption"))
            ok = has_text_size and has_color_mode
            return TaskVerifyResponse(
                verified=ok,
                confidence=0.99 if ok else 0.9,
                reason=(
                    "Verified text-size and color-mode display options are visible."
                    if ok
                    else "Expected text-size and color-mode options were not both visible."
                ),
                observed_evidence=f"hasTextSizeOption={has_text_size}, hasColorModeOption={has_color_mode}",
                suggested_recovery=None if ok else "Ensure the Settings dialog is open and visible.",
            )

        if method == "dom_settings_dialog_closed":
            is_closed = not bool(dom.get("settingsDialogOpen"))
            pane_visible = bool(dom.get("instructionsPaneVisible", True))
            ok = is_closed and pane_visible
            return TaskVerifyResponse(
                verified=ok,
                confidence=0.99 if ok else 0.92,
                reason=(
                    "Settings dialog closed and instructions pane restored."
                    if ok
                    else "Settings dialog is still open or instructions pane not visible."
                ),
                observed_evidence=f"settingsDialogOpen={not is_closed}, instructionsPaneVisible={pane_visible}",
                suggested_recovery=None if ok else "Press Escape or click the Settings Close button.",
            )

        if method == "dom_page_incremented":
            current_page = dom.get("currentPage")
            expected = req.expected_page_number or (req.task.instruction_page + 1)
            ok = isinstance(current_page, int) and current_page >= expected
            return TaskVerifyResponse(
                verified=ok,
                confidence=0.99 if ok else 0.95,
                reason=(
                    f"Page advanced to {current_page}."
                    if ok
                    else f"Expected page {expected}, but current page is {current_page}."
                ),
                observed_evidence=f"currentPage={current_page}, expected={expected}",
                suggested_recovery=None if ok else "Scroll instructions pane and click the Next button again.",
            )

        if method == "dom_active_vm_matches":
            active_vm = str(dom.get("activeVm") or "")
            target_vm = req.task.target_vm
            ok = active_vm.lower() == target_vm.lower()
            return TaskVerifyResponse(
                verified=ok,
                confidence=0.98,
                reason=f"Active VM is '{active_vm}'." if ok else f"Expected VM '{target_vm}', got '{active_vm}'.",
                observed_evidence=f"activeVm={active_vm}",
                suggested_recovery=None if ok else f"Open Resources tab and select {target_vm}.",
            )

        # Visual + OCR verifications for streamed VM actions
        visual_diff: float | None = None
        ocr_text = req.observed_output or ""
        before_ocr_text = ""
        screen_state = "unknown"

        if req.before_image_base64 and req.after_image_base64:
            before_img = decode_base64_image(req.before_image_base64)
            after_img = decode_base64_image(req.after_image_base64)
            visual_diff = compute_visual_change_ratio(before_img, after_img)

        if req.after_image_base64 and self.vision:
            analysis = self.vision.analyze(req.after_image_base64, run_ocr=True)
            screen_state = analysis.screen_state
            if analysis.ocr_text:
                ocr_text = (ocr_text + "\n" + analysis.ocr_text).strip()

        if req.before_image_base64 and self.vision and self.vision.ocr.available:
            before_analysis = self.vision.analyze(req.before_image_base64, run_ocr=True)
            before_ocr_text = before_analysis.ocr_text or ""

        if method == "vision_desktop_ready":
            ok = screen_state not in ("black_screen", "loading", "login_screen", "error_dialog")
            return TaskVerifyResponse(
                verified=ok,
                confidence=0.9 if ok else 0.85,
                reason=f"Guest screen state is '{screen_state}'." if ok else f"Login not yet complete (screen: {screen_state}).",
                observed_evidence=f"screen_state={screen_state}",
                visual_change_ratio=visual_diff,
                suggested_recovery=None if ok else "Wait for guest login to complete or check credentials without repeating blindly.",
            )

        # Detect NEW terminal / command failure messages (only in the bottom 4 lines / newly added output,
        # NEVER failing because of old scrollback lines from earlier commands!)
        if ocr_text and req.task.required_action in (ActionType.RUN_COMMAND, ActionType.TYPE_TEXT):
            tail_lines = [ln.strip() for ln in ocr_text.splitlines() if ln.strip()][-4:]
            tail_lower = "\n".join(tail_lines).lower()
            before_lines = [ln.strip() for ln in before_ocr_text.splitlines() if ln.strip()]
            before_tail_lower = "\n".join(before_lines[-4:]).lower()

            terminal_errors = [
                "command not found",
                "sorry, try again",
                "incorrect password",
                "authentication failure",
                "permission denied",
                "no such file or directory",
                "is not recognized as an internal or external command",
            ]
            for err_sig in terminal_errors:
                if err_sig in tail_lower:
                    # Only fail if this error is new (either count increased or not identical to prior tail)
                    if tail_lower.count(err_sig) > before_tail_lower.count(err_sig) or (
                        not before_ocr_text and err_sig in tail_lower
                    ):
                        return TaskVerifyResponse(
                            verified=False,
                            confidence=0.95,
                            reason=f"Guest terminal reported error: '{err_sig}'",
                            observed_evidence="\n".join(tail_lines)[-240:],
                            visual_change_ratio=visual_diff,
                            suggested_recovery="Inspect the guest terminal output and verify prerequisites (e.g., sudo elevation or exact command syntax) before retrying.",
                        )

        # Command output / typed text / UI visual change verification
        if req.task.input_value and ocr_text:
            if req.task.input_value.lower() in ocr_text.lower():
                return TaskVerifyResponse(
                    verified=True,
                    confidence=0.92,
                    reason="Observed expected text/command in guest output.",
                    observed_evidence=ocr_text[:240],
                    visual_change_ratio=visual_diff,
                )

        if visual_diff is not None and visual_diff >= 0.002:
            return TaskVerifyResponse(
                verified=True,
                confidence=0.82,
                reason=f"Visual state changed on guest desktop (diff={visual_diff:.4f}).",
                observed_evidence=ocr_text[:240] or f"screen_state={screen_state}",
                visual_change_ratio=visual_diff,
            )

        return TaskVerifyResponse(
            verified=False,
            confidence=0.75,
            reason="No verified visual or DOM change observed after action.",
            observed_evidence=ocr_text[:240] or f"screen_state={screen_state}",
            visual_change_ratio=visual_diff,
            suggested_recovery="Re-focus the target window or re-calibrate desktop coordinates before retrying.",
        )

    def _detect_application(self, lower: str) -> str | None:
        apps = [
            ("powershell", "PowerShell"),
            ("command prompt", "Command Prompt"),
            ("cmd", "Command Prompt"),
            ("terminal", "Linux Terminal"),
            ("bash", "Linux Terminal"),
            ("file explorer", "File Explorer"),
            ("notepad", "Notepad"),
            ("windows settings", "Windows Settings"),
            ("control panel", "Control Panel"),
            ("server manager", "Server Manager"),
            ("start menu", "Start Menu"),
            ("settings", "Skillable Settings"),
            ("resources", "Skillable Resources"),
        ]
        for key, label in apps:
            if key in lower:
                return label
        return None

    def _classify_action(
        self,
        lower: str,
        meta: dict[str, Any],
        involves_pane_settings: bool,
        is_explanatory: bool,
    ) -> ActionType:
        if is_explanatory:
            return ActionType.READ
        if meta.get("is_checkbox"):
            return ActionType.CHECK_TASK
        if "next" in lower and ("button" in lower or "page" in lower or "click next" in lower):
            return ActionType.NAVIGATE_NEXT
        if "previous" in lower and ("button" in lower or "page" in lower):
            return ActionType.NAVIGATE_PREV
        if involves_pane_settings and ("settings" in lower or "gear" in lower):
            return ActionType.CLICK_DOM
        if any(k in lower for k in ("log in", "login", "sign in")) and "password" in lower:
            return ActionType.LOGIN_VM
        if any(k in lower for k in ("switch to", "select the", "resources tab")):
            return ActionType.SELECT_VM
        if any(k in lower for k in ("run ", "execute ", "command")) or meta.get("is_code"):
            return ActionType.RUN_COMMAND
        if any(k in lower for k in ("type ", "enter ", "input ")) or meta.get("is_type_text"):
            return ActionType.TYPE_TEXT
        if any(k in lower for k in ("double-click", "double click")):
            return ActionType.DOUBLE_CLICK
        if any(k in lower for k in ("right-click", "right click")):
            return ActionType.RIGHT_CLICK
        if any(k in lower for k in ("open ", "launch ", "start ")):
            return ActionType.OPEN_APP
        if any(k in lower for k in ("verify", "observe", "record", "confirm", "check")):
            return ActionType.INSPECT_RESULT
        if any(k in lower for k in ("click", "select", "press")):
            return ActionType.CLICK
        return ActionType.READ

    def _extract_ui_targets(self, line: str, lower: str) -> list[str]:
        targets: list[str] = []
        for m in re.finditer(r"\"([^\"]{2,40})\"|'([^']{2,40})'", line):
            val = m.group(1) or m.group(2)
            if val:
                targets.append(val)
        known = [
            ("settings gear", "Settings gear"),
            ("start button", "Windows Start button"),
            ("start menu", "Start Menu"),
            ("terminal", "Terminal"),
            ("powershell", "PowerShell"),
            ("command prompt", "Command Prompt"),
            ("file explorer", "File Explorer"),
            ("resources tab", "Resources tab"),
            ("next button", "Next button"),
            ("password", "Password field"),
        ]
        for k, label in known:
            if k in lower and label not in targets:
                targets.append(label)
        return targets

    def _derive_expected_result(self, step: ParsedStep) -> str:
        if step.action_hint == ActionType.RUN_COMMAND:
            return "Command executes and output is visible in terminal"
        if step.action_hint == ActionType.OPEN_APP:
            return f"{step.required_application or 'Target application'} opens and becomes visible"
        if step.action_hint == ActionType.TYPE_TEXT:
            return "Entered text appears accurately in the target input field"
        if step.action_hint == ActionType.NAVIGATE_NEXT:
            return "Instruction page number advances"
        if step.action_hint == ActionType.CHECK_TASK:
            return "Instruction checkbox is checked after verification"
        return "Expected UI change is visible on screen"

    def _derive_verification_method(self, step: ParsedStep) -> str:
        if step.action_hint == ActionType.NAVIGATE_NEXT:
            return "dom_page_incremented"
        if step.action_hint == ActionType.SELECT_VM:
            return "dom_active_vm_matches"
        if step.action_hint == ActionType.LOGIN_VM:
            return "vision_desktop_ready"
        return "vision_visual_and_ocr"

    def _task_to_proposal(self, task: StructuredTask, rationale: str) -> ActionProposal:
        return ActionProposal(
            action=task.required_action,
            target=task.target_element,
            machine=task.target_vm,
            input_value=task.input_value,
            expected_result=task.expected_result,
            confidence=task.confidence,
            requires_confirmation=task.requires_confirmation,
            rationale=rationale,
        )

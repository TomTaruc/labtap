from __future__ import annotations

from enum import Enum
from typing import Any, Literal
from pydantic import BaseModel, Field, field_validator


class ExecutionState(str, Enum):
    IDLE = "IDLE"
    CONNECTING = "CONNECTING"
    ANALYZING = "ANALYZING"
    PLANNING = "PLANNING"
    EXECUTING = "EXECUTING"
    WAITING = "WAITING"
    VERIFYING = "VERIFYING"
    RETRYING = "RETRYING"
    PAUSED = "PAUSED"
    NEEDS_USER_INPUT = "NEEDS_USER_INPUT"
    COMPLETED = "COMPLETED"
    FAILED = "FAILED"
    STOPPED = "STOPPED"


class AutomationMode(str, Enum):
    FULL_AUTOMATION = "FULL_AUTOMATION"
    ASSISTED_AUTOMATION = "ASSISTED_AUTOMATION"
    OBSERVATION_REVIEW = "OBSERVATION_REVIEW"


class ActionType(str, Enum):
    READ = "read"
    CLICK = "click"
    DOUBLE_CLICK = "double_click"
    RIGHT_CLICK = "right_click"
    DRAG = "drag"
    SCROLL = "scroll"
    TYPE_TEXT = "type_text"
    KEY_COMBO = "key_combo"
    OPEN_APP = "open_app"
    CHANGE_SETTING = "change_setting"
    RUN_COMMAND = "run_command"
    INSPECT_RESULT = "inspect_result"
    SELECT_VM = "select_vm"
    LOGIN_VM = "login_vm"
    CLICK_DOM = "click_dom"
    VERIFY_DOM = "verify_dom"
    NAVIGATE_NEXT = "navigate_next"
    NAVIGATE_PREV = "navigate_prev"
    CHECK_TASK = "check_task"
    WAIT = "wait"
    PAUSE_FOR_USER = "pause_for_user"


class TaskStatus(str, Enum):
    PENDING = "pending"
    IN_PROGRESS = "in_progress"
    VERIFIED = "verified"
    FAILED = "failed"
    NEEDS_REVIEW = "needs_review"
    SKIPPED = "skipped"


class BoundingBox(BaseModel):
    x: float
    y: float
    width: float
    height: float


class OcrItem(BaseModel):
    text: str
    confidence: float = Field(ge=0.0, le=1.0)
    bbox: BoundingBox


class OcrExtractRequest(BaseModel):
    image_base64: str = Field(min_length=16)
    region: BoundingBox | None = None
    redact_sensitive: bool = True


class OcrExtractResponse(BaseModel):
    engine: str
    items: list[OcrItem]
    full_text: str
    image_width: int
    image_height: int
    elapsed_ms: float


class DetectedElement(BaseModel):
    kind: str
    label: str
    bbox: BoundingBox
    center_x: float
    center_y: float
    confidence: float = Field(ge=0.0, le=1.0)
    source: str = "opencv+ocr"


class VisionAnalyzeRequest(BaseModel):
    image_base64: str = Field(min_length=16)
    previous_image_base64: str | None = None
    target_query: str | None = None
    template_base64: str | None = None
    expected_keywords: list[str] = Field(default_factory=list)
    os_hint: Literal["windows", "linux", "unknown"] = "unknown"
    run_ocr: bool = True


class VisionAnalyzeResponse(BaseModel):
    image_width: int
    image_height: int
    is_black_screen: bool
    is_loading: bool
    is_login_screen: bool
    is_frozen: bool
    visual_change_ratio: float | None = None
    screen_state: str
    detected_elements: list[DetectedElement]
    ocr_items: list[OcrItem]
    ocr_text: str
    matched_target: DetectedElement | None = None
    elapsed_ms: float


class DomInstructionBlock(BaseModel):
    tag: str
    text: str
    is_code: bool = False
    is_type_text: bool = False
    is_checkbox: bool = False
    checked: bool = False
    selector: str | None = None
    order: int = 0


class ResourceVmInfo(BaseModel):
    name: str
    os_type: Literal["windows", "linux", "unknown"] = "unknown"
    has_credentials: bool = False
    username: str | None = None
    is_active: bool = False


class InstructionParseRequest(BaseModel):
    lab_title: str = ""
    page_number: int = Field(ge=1, default=1)
    total_pages: int = Field(ge=1, default=1)
    raw_text: str = ""
    blocks: list[DomInstructionBlock] = Field(default_factory=list)
    available_vms: list[ResourceVmInfo] = Field(default_factory=list)
    active_vm: str | None = None
    instruction_images_base64: list[str] = Field(default_factory=list)


class ParsedStep(BaseModel):
    step_index: int
    original_instruction: str
    is_optional: bool = False
    is_question: bool = False
    requires_observation: bool = False
    is_explanatory_only: bool = False
    is_destructive: bool = False
    target_vm: str | None = None
    required_application: str | None = None
    action_hint: ActionType
    exact_values: list[str] = Field(default_factory=list)
    commands: list[str] = Field(default_factory=list)
    ui_targets: list[str] = Field(default_factory=list)
    prerequisites: list[int] = Field(default_factory=list)
    already_completed: bool = False


class InstructionParseResponse(BaseModel):
    page_number: int
    total_pages: int
    summary: str
    involves_vm_interaction: bool
    involves_pane_settings: bool
    required_vms: list[str]
    steps: list[ParsedStep]
    ocr_extracted_notes: list[str] = Field(default_factory=list)


class StructuredTask(BaseModel):
    task_id: str
    instruction_page: int
    original_instruction: str
    target_vm: str
    required_application: str
    required_action: ActionType
    target_element: str
    input_value: str | None = None
    expected_result: str
    verification_method: str
    dependencies: list[str] = Field(default_factory=list)
    status: TaskStatus = TaskStatus.PENDING
    retry_count: int = 0
    error_info: str | None = None
    confidence: float = Field(ge=0.0, le=1.0, default=0.9)
    requires_confirmation: bool = False
    is_optional: bool = False
    dom_selector: str | None = None


class TaskPlanRequest(BaseModel):
    lab_title: str = ""
    page_number: int = Field(ge=1, default=1)
    total_pages: int = Field(ge=1, default=1)
    parsed: InstructionParseResponse
    active_vm: str | None = None
    available_vms: list[ResourceVmInfo] = Field(default_factory=list)
    vm_screen_state: str = "unknown"
    settings_dialog_open: bool = False
    use_ai_provider: bool = False
    screenshot_base64: str | None = None


class ActionProposal(BaseModel):
    action: ActionType
    target: str
    machine: str
    input_value: str | None = None
    expected_result: str
    confidence: float = Field(ge=0.0, le=1.0)
    requires_confirmation: bool = False
    rationale: str = ""


class TaskPlanResponse(BaseModel):
    page_number: int
    tasks: list[StructuredTask]
    next_proposal: ActionProposal | None = None
    planner_source: str = "deterministic"
    warnings: list[str] = Field(default_factory=list)


class TaskVerifyRequest(BaseModel):
    task: StructuredTask
    before_image_base64: str | None = None
    after_image_base64: str | None = None
    dom_state: dict[str, Any] = Field(default_factory=dict)
    observed_output: str | None = None
    expected_page_number: int | None = None


class TaskVerifyResponse(BaseModel):
    verified: bool
    confidence: float = Field(ge=0.0, le=1.0)
    reason: str
    observed_evidence: str = ""
    visual_change_ratio: float | None = None
    suggested_recovery: str | None = None


class SessionStartRequest(BaseModel):
    lab_title: str
    tab_id: int | None = None
    mode: AutomationMode = AutomationMode.ASSISTED_AUTOMATION
    current_page: int = 1
    total_pages: int = 1
    active_vm: str | None = None


class SessionActionRequest(BaseModel):
    session_id: str | None = None
    reason: str | None = None


class SessionStatusResponse(BaseModel):
    active: bool
    session_id: str | None = None
    state: ExecutionState = ExecutionState.IDLE
    mode: AutomationMode = AutomationMode.ASSISTED_AUTOMATION
    lab_title: str = ""
    current_page: int = 1
    total_pages: int = 1
    active_vm: str | None = None
    started_at: str | None = None
    updated_at: str | None = None
    completed_tasks: int = 0
    failed_tasks: int = 0
    recent_events: list[dict[str, Any]] = Field(default_factory=list)


class AiProviderConfigRequest(BaseModel):
    provider: Literal["local_deterministic", "local_vision_http", "gemini_compatible", "openai_compatible"]
    external_ai_enabled: bool = False
    model: str = ""
    api_base: str = ""
    api_key: str = ""
    timeout_seconds: float = Field(ge=2.0, le=120.0, default=30.0)

    @field_validator("api_base")
    @classmethod
    def validate_api_base(cls, v: str) -> str:
        v = v.strip()
        if v and not (v.startswith("http://127.0.0.1") or v.startswith("http://localhost") or v.startswith("https://")):
            raise ValueError("API base URL must use https:// or local http://127.0.0.1")
        return v


class AiProviderTestResponse(BaseModel):
    ok: bool
    provider: str
    model: str
    capabilities: list[str]
    message: str
    latency_ms: float


class AgentActionKind(str, Enum):
    CLICK_GUEST = "click_guest"
    DOUBLE_CLICK_GUEST = "double_click_guest"
    RIGHT_CLICK_GUEST = "right_click_guest"
    TYPE_GUEST = "type_guest"
    KEY_COMBO_GUEST = "key_combo_guest"
    SCROLL_GUEST = "scroll_guest"
    SCROLL_INSTRUCTIONS = "scroll_instructions"
    SELECT_VM = "select_vm"
    FILL_INSTRUCTION_INPUT = "fill_instruction_input"
    CLICK_DOM = "click_dom"
    CLICK_VERIFY = "click_verify"
    NAVIGATE_NEXT = "navigate_next"
    WAIT = "wait"
    DONE_PAGE = "done_page"
    PAUSE_FOR_USER = "pause_for_user"


class AgentHistoryItem(BaseModel):
    action: str
    target: str
    input_value: str | None = None
    outcome: str
    verified: bool = True


class AgentNextActionRequest(BaseModel):
    lab_title: str = ""
    page_number: int = 1
    total_pages: int = 1
    has_next_page: bool = False
    active_vm: str = "current_lab_vm"
    available_vms: list[str] = Field(default_factory=list)
    instructions_text: str = ""
    code_blocks: list[dict[str, Any]] = Field(default_factory=list)
    text_inputs: list[dict[str, Any]] = Field(default_factory=list)
    check_your_work: dict[str, Any] = Field(default_factory=dict)
    screenshot_base64: str | None = None
    surface_crop: BoundingBox | None = None
    recent_history: list[AgentHistoryItem] = Field(default_factory=list)


class AgentNextActionResponse(BaseModel):
    action: AgentActionKind
    reasoning: str = "Executing next required laboratory step."
    target: str = "active_target"
    machine: str = "current_lab_vm"
    norm_x: float | None = Field(default=None, ge=0.0, le=1.0)
    norm_y: float | None = Field(default=None, ge=0.0, le=1.0)
    text: str | None = None
    press_enter: bool = True
    keys: list[str] = Field(default_factory=list)
    delta_y: int | None = None
    vm_name: str | None = None
    dom_selector: str | None = None
    semantic_target: str | None = None
    native_type_button_selector: str | None = None
    wait_ms: int = Field(default=1500, ge=200, le=15000)
    expected_result: str = ""
    confidence: float = Field(default=0.85, ge=0.0, le=1.0)
    requires_confirmation: bool = False
    provider_used: str = "local_deterministic"
    observed_ocr_tail: str = ""

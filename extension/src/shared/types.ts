export type ExecutionState =
  | "IDLE"
  | "CONNECTING"
  | "ANALYZING"
  | "PLANNING"
  | "EXECUTING"
  | "WAITING"
  | "VERIFYING"
  | "RETRYING"
  | "PAUSED"
  | "NEEDS_USER_INPUT"
  | "COMPLETED"
  | "FAILED"
  | "STOPPED";

export type AutomationMode =
  | "FULL_AUTOMATION"
  | "ASSISTED_AUTOMATION"
  | "OBSERVATION_REVIEW";

export type ActionType =
  | "read"
  | "click"
  | "double_click"
  | "right_click"
  | "drag"
  | "scroll"
  | "type_text"
  | "key_combo"
  | "open_app"
  | "change_setting"
  | "run_command"
  | "inspect_result"
  | "select_vm"
  | "login_vm"
  | "click_dom"
  | "verify_dom"
  | "navigate_next"
  | "navigate_prev"
  | "check_task"
  | "verify_lab_checks"
  | "fill_instruction_input"
  | "wait"
  | "pause_for_user";

export type TaskStatus =
  | "pending"
  | "in_progress"
  | "verified"
  | "failed"
  | "needs_review"
  | "skipped";

export interface BoundingBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface DesktopSurfaceInfo {
  detected: boolean;
  renderType: "canvas" | "video" | "iframe" | "none";
  selector: string;
  viewportRect: BoundingBox;
  iframeOffsetX: number;
  iframeOffsetY: number;
  intrinsicWidth: number;
  intrinsicHeight: number;
  devicePixelRatio: number;
  browserZoom: number;
  viewportWidth: number;
  viewportHeight: number;
  letterbox: {
    offsetX: number;
    offsetY: number;
    contentWidth: number;
    contentHeight: number;
  };
  calibratedAt: string;
}

export interface ResourceVmInfo {
  name: string;
  osType: "windows" | "linux" | "unknown";
  username?: string;
  hasCredentials: boolean;
  isActive: boolean;
  loginState?: "unknown" | "login_screen" | "logged_in" | "locked";
  failedLoginAttempts?: number;
}

export interface DomInstructionBlock {
  tag: string;
  text: string;
  isCode: boolean;
  isTypeText: boolean;
  isCheckbox: boolean;
  isVerifyCheckbox?: boolean;
  isTextInput?: boolean;
  inputValue?: string;
  checked: boolean;
  selector?: string;
  nativeTypeButtonSelector?: string;
  order: number;
}

export interface CheckYourWorkStatus {
  hasVerifyButton: boolean;
  total: number;
  passed: number;
  uncheckedLabels: string[];
}

export interface LabSnapshot {
  supported: boolean;
  tabId: number | null;
  url: string;
  labTitle: string;
  currentPage: number;
  totalPages: number;
  hasNextPage: boolean;
  hasPrevPage: boolean;
  pageSignature: string;
  remainingTime: string;
  remainingMinutes: number | null;
  connectionStatus: "connected" | "loading" | "disconnected" | "ended" | "unknown";
  activeTab: "instructions" | "resources" | "unknown";
  activeVm: string;
  availableVms: ResourceVmInfo[];
  instructionsPaneVisible: boolean;
  settingsDialogOpen: boolean;
  hasTextSizeOption: boolean;
  hasColorModeOption: boolean;
  instructionText: string;
  instructionBlocks: DomInstructionBlock[];
  checkYourWork?: CheckYourWorkStatus;
  desktopSurface: DesktopSurfaceInfo;
  capturedAt: string;
}

export interface ParsedStep {
  stepIndex: number;
  originalInstruction: string;
  isOptional: boolean;
  isQuestion: boolean;
  requiresObservation: boolean;
  isExplanatoryOnly: boolean;
  isDestructive: boolean;
  targetVm: string | null;
  requiredApplication: string | null;
  actionHint: ActionType;
  exactValues: string[];
  commands: string[];
  uiTargets: string[];
  prerequisites: number[];
  alreadyCompleted: boolean;
  isVerifyCheckbox?: boolean;
  domSelector?: string;
  nativeTypeButtonSelector?: string;
}

export interface ParsedInstructionPage {
  pageNumber: number;
  totalPages: number;
  summary: string;
  involvesVmInteraction: boolean;
  involvesPaneSettings: boolean;
  requiredVms: string[];
  steps: ParsedStep[];
}

export interface StructuredTask {
  taskId: string;
  instructionPage: number;
  originalInstruction: string;
  targetVm: string;
  requiredApplication: string;
  requiredAction: ActionType;
  targetElement: string;
  inputValue?: string;
  expectedResult: string;
  verificationMethod: string;
  dependencies: string[];
  status: TaskStatus;
  retryCount: number;
  errorInfo?: string;
  confidence: number;
  requiresConfirmation: boolean;
  isOptional: boolean;
  domSelector?: string;
  nativeTypeButtonSelector?: string;
  observedEvidence?: string;
}

export interface ActionProposal {
  action: ActionType;
  target: string;
  machine: string;
  inputValue?: string;
  expectedResult: string;
  confidence: number;
  requiresConfirmation: boolean;
  rationale: string;
  targetCoords?: { x: number; y: number };
}

export interface ActivityLogEntry {
  id: string;
  timestamp: string;
  action: string;
  target: string;
  verification: "pending" | "verified" | "failed" | "info" | "warning";
  detail?: string;
}

export interface BackendHealthStatus {
  connected: boolean;
  authenticated?: boolean;
  url: string;
  version: string | null;
  ocrAvailable: boolean;
  ocrEngine: string;
  opencvAvailable: boolean;
  visionProvider: string;
  lastCheckedAt: string | null;
  error: string | null;
}

export interface AiProviderConfig {
  provider: "local_deterministic" | "local_vision_http" | "gemini_compatible" | "openai_compatible";
  externalAiEnabled: boolean;
  model: string;
  apiBase: string;
  apiKey: string;
  timeoutSeconds: number;
}

export type AgentActionKind =
  | "click_guest"
  | "double_click_guest"
  | "right_click_guest"
  | "type_guest"
  | "key_combo_guest"
  | "scroll_guest"
  | "scroll_instructions"
  | "select_vm"
  | "fill_instruction_input"
  | "click_dom"
  | "click_verify"
  | "navigate_next"
  | "wait"
  | "done_page"
  | "pause_for_user";

export interface AgentHistoryItem {
  action: string;
  target: string;
  input_value?: string | null;
  outcome: string;
  verified: boolean;
}

export interface AgentNextActionResponse {
  action: AgentActionKind;
  reasoning: string;
  target: string;
  machine: string;
  norm_x?: number | null;
  norm_y?: number | null;
  text?: string | null;
  press_enter: boolean;
  keys: string[];
  delta_y?: number | null;
  vm_name?: string | null;
  dom_selector?: string | null;
  semantic_target?: string | null;
  native_type_button_selector?: string | null;
  wait_ms: number;
  expected_result: string;
  confidence: number;
  requires_confirmation: boolean;
  provider_used: string;
  observed_ocr_tail: string;
}

export interface ExtensionSettings {
  backendUrl: string;
  backendToken: string;
  calibrationHighlightEnabled: boolean;
  maxRetriesPerTask: number;
  lowTimeWarningMinutes: number;
  aiConfig: AiProviderConfig;
}

export interface CompletionReport {
  generatedAt: string;
  labTitle: string;
  pagesProcessed: number[];
  verifiedCount: number;
  failedCount: number;
  needsReviewCount: number;
  remainingCount: number;
  tasks: Array<{
    taskId: string;
    page: number;
    instruction: string;
    status: TaskStatus;
    evidence?: string;
    error?: string;
  }>;
}

export interface EngineSnapshot {
  state: ExecutionState;
  mode: AutomationMode;
  sessionId: string | null;
  sessionActive: boolean;
  debuggerAttached: boolean;
  boundTabId: number | null;
  lab: LabSnapshot | null;
  tasks: StructuredTask[];
  currentTaskId: string | null;
  pendingProposal: ActionProposal | null;
  pendingApprovalReason: string | null;
  screenState: string;
  lastAiReasoning?: string | null;
  backend: BackendHealthStatus;
  logs: ActivityLogEntry[];
  lastError: string | null;
  recommendedSolution: string | null;
  calibrationStatus: "uncalibrated" | "calibrated" | "stale";
  report: CompletionReport | null;
  updatedAt: string;
}

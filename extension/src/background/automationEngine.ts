import { validateActionProposal } from "../shared/actionValidator";
import { BackendClient } from "../shared/backendClient";
import {
  computeSurfaceCropInScreenshot,
  hasSurfaceLayoutChanged,
  mapGuestImagePointToCdpViewport,
  mapNormalizedGuestPointToCdpViewport,
} from "../shared/coordinates";
import { parseInstructionsLocally } from "../shared/instructionParser";
import { redactSensitiveText } from "../shared/redaction";
import {
  computeBackoffDelayMs,
  ExecutionStateMachine,
  shouldEscalateRetry,
} from "../shared/stateMachine";
import { planTasksLocally, taskToProposal } from "../shared/taskPlanner";
import type {
  ActionProposal,
  ActionType,
  ActivityLogEntry,
  AgentHistoryItem,
  AgentNextActionResponse,
  AutomationMode,
  BackendHealthStatus,
  CompletionReport,
  DesktopSurfaceInfo,
  EngineSnapshot,
  ExtensionSettings,
  LabSnapshot,
  StructuredTask,
} from "../shared/types";
import { CdpController } from "./cdpController";
import { VirtualMachineManager } from "./vmManager";

const CHECKPOINT_STORAGE_KEY = "labpilot_checkpoint_v1";
const SETTINGS_STORAGE_KEY = "labpilot_settings_v1";

export const DEFAULT_SETTINGS: ExtensionSettings = {
  backendUrl: "http://127.0.0.1:8765",
  backendToken: "",
  calibrationHighlightEnabled: true,
  maxRetriesPerTask: 3,
  lowTimeWarningMinutes: 10,
  aiConfig: {
    provider: "local_deterministic",
    externalAiEnabled: false,
    model: "gemini-2.5-flash",
    apiBase: "https://generativelanguage.googleapis.com/v1beta",
    apiKey: "",
    timeoutSeconds: 30,
  },
};

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export class AutomationEngine {
  private fsm = new ExecutionStateMachine("IDLE");
  private mode: AutomationMode = "FULL_AUTOMATION";
  private settings: ExtensionSettings = { ...DEFAULT_SETTINGS, aiConfig: { ...DEFAULT_SETTINGS.aiConfig } };
  private backend = new BackendClient(DEFAULT_SETTINGS.backendUrl, DEFAULT_SETTINGS.backendToken);
  private cdp = new CdpController();
  private vmManager = new VirtualMachineManager();

  private sessionId: string | null = null;
  private boundTabId: number | null = null;
  private lab: LabSnapshot | null = null;
  private lastSurface: DesktopSurfaceInfo | null = null;
  private tasks: StructuredTask[] = [];
  private plannedPageSignature: string | null = null;
  private currentTaskId: string | null = null;
  private pendingProposal: ActionProposal | null = null;
  private pendingApprovalReason: string | null = null;
  private screenState = "unknown";
  private lastAiReasoning: string | null = null;
  private agentHistory: AgentHistoryItem[] = [];
  private expandedHintPages = new Set<string>();
  private lastAgentFingerprint = "";
  private repeatedAgentCount = 0;
  private lastError: string | null = null;
  private recommendedSolution: string | null = null;
  private calibrationStatus: EngineSnapshot["calibrationStatus"] = "uncalibrated";
  private report: CompletionReport | null = null;
  private logs: ActivityLogEntry[] = [];
  private pagesProcessed = new Set<number>();

  private backendHealth: BackendHealthStatus = {
    connected: false,
    url: DEFAULT_SETTINGS.backendUrl,
    version: null,
    ocrAvailable: false,
    ocrEngine: "unavailable",
    opencvAvailable: false,
    visionProvider: "offline",
    lastCheckedAt: null,
    error: "Not checked yet",
  };

  private stopRequested = false;
  private pauseRequested = false;
  private loopRunning = false;
  private approvalResolver: ((approved: boolean) => void) | null = null;
  private onSnapshotChanged?: (snapshot: EngineSnapshot) => void;

  constructor(onSnapshotChanged?: (snapshot: EngineSnapshot) => void) {
    this.onSnapshotChanged = onSnapshotChanged;
  }

  async hydrate(): Promise<void> {
    try {
      const stored = await chrome.storage.local.get([SETTINGS_STORAGE_KEY, CHECKPOINT_STORAGE_KEY]);
      if (stored[SETTINGS_STORAGE_KEY]) {
        const s = stored[SETTINGS_STORAGE_KEY] as Partial<ExtensionSettings>;
        this.settings = {
          ...DEFAULT_SETTINGS,
          ...s,
          aiConfig: { ...DEFAULT_SETTINGS.aiConfig, ...(s.aiConfig ?? {}) },
        };
        this.backend.configure(this.settings.backendUrl, this.settings.backendToken);
      }
      if (stored[CHECKPOINT_STORAGE_KEY]) {
        const cp = stored[CHECKPOINT_STORAGE_KEY] as Partial<EngineSnapshot> & { pagesProcessed?: number[] };
        if (cp.mode) this.mode = cp.mode;
        if (Array.isArray(cp.tasks)) this.tasks = cp.tasks;
        if (Array.isArray(cp.logs)) this.logs = cp.logs.slice(-80);
        if (Array.isArray(cp.pagesProcessed)) this.pagesProcessed = new Set(cp.pagesProcessed);
        if (cp.sessionId) this.sessionId = cp.sessionId;
        // Never fabricate "running" after service worker restart: restore safely to PAUSED or IDLE
        if (cp.state && ["ANALYZING", "PLANNING", "EXECUTING", "WAITING", "VERIFYING", "RETRYING"].includes(cp.state)) {
          this.fsm = new ExecutionStateMachine("PAUSED");
          this.addLog("Service worker restored", "Session checkpoint", "info", "Resumed safely in PAUSED state after worker restart.");
        }
      }
    } catch {
      // Storage unavailable in unit test environment without mock
    }
    await this.checkBackendHealth();
    if (this.backendHealth.connected && this.settings.backendToken) {
      await this.backend.configureAiProvider(this.settings.aiConfig).catch(() => {});
      await this.checkBackendHealth();
    }
    this.emitSnapshot();
  }

  getSettings(): ExtensionSettings {
    return { ...this.settings, aiConfig: { ...this.settings.aiConfig } };
  }

  async updateSettings(next: Partial<ExtensionSettings>): Promise<ExtensionSettings> {
    this.settings = {
      ...this.settings,
      ...next,
      aiConfig: {
        ...this.settings.aiConfig,
        ...(next.aiConfig ?? {}),
      },
    };
    this.backend.configure(this.settings.backendUrl, this.settings.backendToken);
    // Persist settings WITHOUT storing transient lab passwords
    await chrome.storage.local.set({ [SETTINGS_STORAGE_KEY]: this.settings }).catch(() => {});
    await this.checkBackendHealth();
    if (this.backendHealth.connected && this.settings.backendToken) {
      await this.backend.configureAiProvider(this.settings.aiConfig).catch(() => {});
    }
    this.emitSnapshot();
    return this.getSettings();
  }

  async testAiProviderConnection(cfg?: ExtensionSettings["aiConfig"]) {
    const targetCfg = cfg ?? this.settings.aiConfig;
    if (!this.backendHealth.connected) {
      if (targetCfg.provider === "local_deterministic") {
        return {
          ok: true,
          provider: "local_deterministic",
          model: "extension-local-deterministic",
          capabilities: ["deterministic_rules", "dom_inspection"],
          message: "Local extension deterministic engine ready (Python CV/OCR backend offline).",
          latency_ms: 1,
        };
      }
      return {
        ok: false,
        provider: targetCfg.provider,
        model: targetCfg.model,
        capabilities: [],
        message: "Local backend is offline. Start the LabPilot backend before testing remote/local vision models.",
        latency_ms: 0,
      };
    }
    return this.backend.testAiConnection(targetCfg);
  }

  setMode(mode: AutomationMode): void {
    this.mode = mode;
    this.addLog("Mode changed", mode, "info");
    if (mode === "FULL_AUTOMATION" && this.approvalResolver) {
      const fn = this.approvalResolver;
      this.approvalResolver = null;
      this.pendingProposal = null;
      this.pendingApprovalReason = null;
      fn(true);
    }
    this.persistCheckpoint();
    this.emitSnapshot();
  }

  getSnapshot(): EngineSnapshot {
    return {
      state: this.fsm.state,
      mode: this.mode,
      sessionId: this.sessionId,
      sessionActive:
        this.sessionId !== null &&
        !["IDLE", "STOPPED", "COMPLETED", "FAILED"].includes(this.fsm.state),
      debuggerAttached: this.cdp.isAttached,
      boundTabId: this.boundTabId,
      lab: this.lab,
      tasks: this.tasks.map((t) => ({ ...t })),
      currentTaskId: this.currentTaskId,
      pendingProposal: this.pendingProposal ? { ...this.pendingProposal } : null,
      pendingApprovalReason: this.pendingApprovalReason,
      screenState: this.screenState,
      lastAiReasoning: this.lastAiReasoning,
      backend: { ...this.backendHealth },
      logs: [...this.logs],
      lastError: this.lastError,
      recommendedSolution: this.recommendedSolution,
      calibrationStatus: this.calibrationStatus,
      report: this.report,
      updatedAt: new Date().toISOString(),
    };
  }

  handleDebuggerDetached(tabId: number, reason: string): void {
    this.cdp.markDetached(tabId);
    if (this.boundTabId === tabId && this.loopRunning) {
      this.pauseRequested = true;
      this.lastError = `Chrome debugger detached (${reason}).`;
      this.recommendedSolution = "Click Resume to re-attach debugger to the laboratory tab, or continue manually.";
      this.safeTransition("PAUSED", "Debugger detached");
      this.addLog("Debugger detached", `Tab ${tabId}`, "warning", reason);
      this.emitSnapshot();
    }
  }

  handleLayoutChanged(surface: DesktopSurfaceInfo): void {
    if (hasSurfaceLayoutChanged(this.lastSurface, surface)) {
      this.lastSurface = surface;
      if (this.lab) {
        this.lab = { ...this.lab, desktopSurface: surface };
      }
      this.calibrationStatus = surface.detected ? "calibrated" : "stale";
      this.addLog(
        "Desktop recalibrated",
        `${surface.renderType} ${Math.round(surface.viewportRect.width)}x${Math.round(surface.viewportRect.height)}`,
        "info",
        `DPR=${surface.devicePixelRatio}, Zoom=${surface.browserZoom}`
      );
      this.emitSnapshot();
    }
  }

  async checkBackendHealth(): Promise<BackendHealthStatus> {
    this.backendHealth = await this.backend.checkHealth();
    this.emitSnapshot();
    return this.backendHealth;
  }

  async refreshActiveLab(explicitTabId?: number): Promise<LabSnapshot | null> {
    const tab = await this.resolveLabTab(explicitTabId);
    if (!tab?.id) {
      this.lab = null;
      this.emitSnapshot();
      return null;
    }

    const snap = await this.requestLabSnapshot(tab.id);
    if (snap) {
      this.boundTabId = tab.id;
      this.lab = snap;
      if (snap.desktopSurface.detected) {
        this.lastSurface = snap.desktopSurface;
        this.calibrationStatus = "calibrated";
      } else {
        this.calibrationStatus = "uncalibrated";
      }
      this.vmManager.syncFromResources(snap.availableVms, snap.activeVm);
      if (snap.remainingMinutes !== null && snap.remainingMinutes <= this.settings.lowTimeWarningMinutes) {
        this.addLog(
          "Low remaining time",
          snap.remainingTime,
          "warning",
          `Only ${snap.remainingMinutes} minutes remaining in laboratory session.`
        );
      }
    }
    this.emitSnapshot();
    return snap;
  }

  async recalibrateDesktop(explicitTabId?: number): Promise<DesktopSurfaceInfo | null> {
    const snap = await this.refreshActiveLab(explicitTabId);
    if (!snap || !this.boundTabId) return null;
    const surface = snap.desktopSurface;
    this.lastSurface = surface;
    this.calibrationStatus = surface.detected ? "calibrated" : "uncalibrated";

    if (surface.detected && this.settings.calibrationHighlightEnabled) {
      const center = mapNormalizedGuestPointToCdpViewport(0.5, 0.5, surface);
      await this.sendToTab(this.boundTabId, {
        type: "HIGHLIGHT_TARGET",
        x: center.x,
        y: center.y,
        label: `Calibrated (${surface.intrinsicWidth}x${surface.intrinsicHeight})`,
        durationMs: 1800,
      }).catch(() => {});
    }
    this.addLog(
      "Recalibrate desktop",
      surface.detected ? `${surface.renderType} surface` : "No virtual desktop found",
      surface.detected ? "verified" : "warning"
    );
    this.emitSnapshot();
    return surface;
  }

  async start(mode?: AutomationMode, explicitTabId?: number): Promise<EngineSnapshot> {
    if (mode) this.mode = mode;
    if (this.loopRunning) return this.getSnapshot();

    this.stopRequested = false;
    this.pauseRequested = false;
    this.lastError = null;
    this.recommendedSolution = null;
    this.plannedPageSignature = null;
    this.cdp.resetAbort();

    this.safeTransition("CONNECTING", "Starting automation");
    this.emitSnapshot();

    const snap = await this.refreshActiveLab(explicitTabId);
    if (!snap || !snap.supported || !this.boundTabId) {
      this.lastError = "No supported Cengage / Skillable laboratory tab detected.";
      this.recommendedSolution = "Open an authorized labclient.labondemand.com or simulator tab and click Start again.";
      this.safeTransition("FAILED", "Unsupported tab");
      this.addLog("Start failed", "Active tab", "failed", this.lastError);
      this.emitSnapshot();
      return this.getSnapshot();
    }

    if (snap.connectionStatus === "ended") {
      this.lastError = "Laboratory session has already ended.";
      this.safeTransition("STOPPED", "Lab ended");
      this.emitSnapshot();
      return this.getSnapshot();
    }

    // Start backend session & sync active AI provider config if connected & authenticated
    await this.checkBackendHealth();
    if (this.backendHealth.connected && this.settings.backendToken) {
      await this.backend.configureAiProvider(this.settings.aiConfig).catch(() => {});
      try {
        const res = await this.backend.startSession({
          lab_title: snap.labTitle,
          tab_id: this.boundTabId,
          mode: this.mode,
          current_page: snap.currentPage,
          total_pages: snap.totalPages,
          active_vm: snap.activeVm,
        });
        this.sessionId = res.session_id;
      } catch (err) {
        this.sessionId = `local_${Date.now()}`;
        this.addLog("Backend session fallback", "Local engine", "warning", redactSensitiveText(String(err)));
      }
    } else {
      this.sessionId = `local_${Date.now()}`;
    }

    this.lastAiReasoning = null;
    this.repeatedAgentCount = 0;
    this.lastAgentFingerprint = "";

    this.addLog(
      "Automation started",
      `${snap.labTitle} (Page ${snap.currentPage}/${snap.totalPages})`,
      "info",
      `Mode=${this.mode}`
    );
    this.persistCheckpoint();
    this.emitSnapshot();

    if (this.mode === "OBSERVATION_REVIEW") {
      await this.analyzeAndPlanCurrentPage();
      this.safeTransition("PAUSED", "Observation and review ready");
      this.emitSnapshot();
      return this.getSnapshot();
    }

    void this.runAutomationLoop();
    return this.getSnapshot();
  }

  async pause(reason = "Paused by user"): Promise<EngineSnapshot> {
    this.pauseRequested = true;
    if (this.approvalResolver) {
      this.approvalResolver(false);
      this.approvalResolver = null;
    }
    this.safeTransition("PAUSED", reason);
    if (this.backendHealth.connected && this.settings.backendToken) {
      await this.backend.pauseSession(reason).catch(() => {});
    }
    this.addLog("Paused", "Execution", "info", reason);
    this.persistCheckpoint();
    this.emitSnapshot();
    return this.getSnapshot();
  }

  async resume(): Promise<EngineSnapshot> {
    if (!this.boundTabId) {
      return this.start(this.mode);
    }
    this.stopRequested = false;
    this.pauseRequested = false;
    this.lastError = null;
    this.recommendedSolution = null;
    this.plannedPageSignature = null;
    this.cdp.resetAbort();
    if (this.backendHealth.connected && this.settings.backendToken) {
      await this.backend.resumeSession("Resumed by user").catch(() => {});
    }
    this.addLog("Resumed", "Execution", "info");
    if (!this.loopRunning) {
      void this.runAutomationLoop();
    }
    this.emitSnapshot();
    return this.getSnapshot();
  }

  async stop(reason = "Stopped by user", isEmergency = false): Promise<EngineSnapshot> {
    this.stopRequested = true;
    this.pauseRequested = false;
    this.pendingProposal = null;
    this.pendingApprovalReason = null;

    if (this.approvalResolver) {
      this.approvalResolver(false);
      this.approvalResolver = null;
    }

    this.backend.cancelAllRequests();
    await this.cdp.emergencyReleaseAndDetach();

    if (this.boundTabId) {
      await this.sendToTab(this.boundTabId, { type: "CLEAR_HIGHLIGHT" }).catch(() => {});
    }

    this.fsm.forceStop(reason);
    if (this.backendHealth.connected && this.settings.backendToken) {
      await this.backend.stopSession(reason).catch(() => {});
    }

    this.addLog(
      isEmergency ? "EMERGENCY STOP" : "Stopped",
      "All active control sessions",
      isEmergency ? "warning" : "info",
      reason
    );
    this.generateReport();
    this.persistCheckpoint();
    this.emitSnapshot();
    return this.getSnapshot();
  }

  async returnControlToUser(): Promise<EngineSnapshot> {
    await this.cdp.emergencyReleaseAndDetach();
    if (this.boundTabId) {
      await this.sendToTab(this.boundTabId, { type: "CLEAR_HIGHLIGHT" }).catch(() => {});
    }
    this.pauseRequested = true;
    this.safeTransition("PAUSED", "Control returned to user");
    this.addLog("Returned control", "User", "info", "Debugger detached and overlays cleared.");
    this.emitSnapshot();
    return this.getSnapshot();
  }

  async executeSingleStep(explicitTabId?: number): Promise<EngineSnapshot> {
    if (this.mode === "OBSERVATION_REVIEW") {
      await this.reanalyzeScreen(explicitTabId);
      return this.getSnapshot();
    }
    this.stopRequested = false;
    this.pauseRequested = false;
    this.cdp.resetAbort();

    if (this.isMultimodalAgentActive()) {
      await this.refreshActiveLab(explicitTabId);
      await this.executeMultimodalAgentTurn(true);
      if (this.fsm.state !== "STOPPED" && this.fsm.state !== "FAILED" && this.fsm.state !== "COMPLETED") {
        this.safeTransition("PAUSED", "Single AI step completed");
      }
      this.persistCheckpoint();
      this.emitSnapshot();
      return this.getSnapshot();
    }

    if (
      !this.lab ||
      this.plannedPageSignature !== this.lab.pageSignature ||
      this.tasks.every((t) => t.status === "verified" || t.status === "skipped")
    ) {
      await this.refreshActiveLab(explicitTabId);
      await this.analyzeAndPlanCurrentPage();
    }

    const nextTask = this.tasks.find((t) => t.status === "pending" || t.status === "failed");
    if (!nextTask) {
      this.addLog("Next Step", "No pending tasks", "info");
      this.emitSnapshot();
      return this.getSnapshot();
    }

    await this.executeAndVerifyTask(nextTask, true);
    if (this.fsm.state !== "STOPPED" && this.fsm.state !== "FAILED") {
      this.safeTransition("PAUSED", "Single step completed");
    }
    this.persistCheckpoint();
    this.emitSnapshot();
    return this.getSnapshot();
  }

  async retryFailedStep(): Promise<EngineSnapshot> {
    const failed = this.tasks.find((t) => t.status === "failed" || t.status === "needs_review");
    if (!failed) {
      this.addLog("Retry", "No failed task to retry", "info");
      this.emitSnapshot();
      return this.getSnapshot();
    }
    failed.status = "pending";
    failed.retryCount = 0;
    failed.errorInfo = undefined;
    this.lastError = null;
    this.recommendedSolution = null;
    await this.executeAndVerifyTask(failed, true);
    this.persistCheckpoint();
    this.emitSnapshot();
    return this.getSnapshot();
  }

  async reanalyzeScreen(explicitTabId?: number): Promise<EngineSnapshot> {
    await this.refreshActiveLab(explicitTabId);
    await this.analyzeAndPlanCurrentPage();
    this.emitSnapshot();
    return this.getSnapshot();
  }

  approvePendingAction(approved: boolean): void {
    if (this.approvalResolver) {
      const fn = this.approvalResolver;
      this.approvalResolver = null;
      this.pendingApprovalReason = null;
      fn(approved);
    }
  }

  generateReport(): CompletionReport {
    const verifiedCount = this.tasks.filter((t) => t.status === "verified").length;
    const failedCount = this.tasks.filter((t) => t.status === "failed").length;
    const needsReviewCount = this.tasks.filter((t) => t.status === "needs_review").length;
    const remainingCount = this.tasks.filter((t) => t.status === "pending" || t.status === "in_progress").length;

    this.report = {
      generatedAt: new Date().toISOString(),
      labTitle: this.lab?.labTitle ?? "Unknown Laboratory",
      pagesProcessed: Array.from(this.pagesProcessed).sort((a, b) => a - b),
      verifiedCount,
      failedCount,
      needsReviewCount,
      remainingCount,
      tasks: this.tasks.map((t) => ({
        taskId: t.taskId,
        page: t.instructionPage,
        instruction: redactSensitiveText(t.originalInstruction),
        status: t.status,
        evidence: t.observedEvidence ? redactSensitiveText(t.observedEvidence) : undefined,
        error: t.errorInfo ? redactSensitiveText(t.errorInfo) : undefined,
      })),
    };
    this.emitSnapshot();
    return this.report;
  }

  private async runAutomationLoop(): Promise<void> {
    if (this.loopRunning) return;
    this.loopRunning = true;

    try {
      while (!this.stopRequested && !this.pauseRequested) {
        const snap = await this.refreshActiveLab(this.boundTabId ?? undefined);
        if (!snap || !snap.supported) {
          this.lastError = "Lost connection to laboratory tab.";
          this.safeTransition("PAUSED", "Lab tab unavailable");
          break;
        }
        if (snap.connectionStatus === "ended") {
          this.safeTransition("COMPLETED", "Lab ended");
          this.generateReport();
          break;
        }
        if (snap.connectionStatus === "loading" || snap.connectionStatus === "disconnected") {
          this.safeTransition("WAITING", `Lab is ${snap.connectionStatus}`);
          this.emitSnapshot();
          await sleep(1500);
          continue;
        }

        // TRUE MULTIMODAL AI AGENT LOOP (when user configures Gemini / OpenAI-compatible / Ollama Vision)
        if (this.isMultimodalAgentActive()) {
          const keepGoing = await this.executeMultimodalAgentTurn(false);
          if (!keepGoing || this.stopRequested || this.pauseRequested) {
            break;
          }
          await this.interruptibleSleep(350);
          continue;
        }

        // Fallback deterministic + RapidOCR engine (offline default)
        const currentPageTasks =
          this.plannedPageSignature === snap.pageSignature
            ? this.tasks.filter((t) => t.instructionPage === snap.currentPage)
            : [];
        if (currentPageTasks.length === 0) {
          await this.analyzeAndPlanCurrentPage();
        }

        const nextTask = this.tasks.find(
          (t) => t.instructionPage === snap.currentPage && t.status === "pending"
        );

        if (!nextTask) {
          // All tasks on this page are done
          if (!snap.hasNextPage && snap.currentPage >= snap.totalPages) {
            this.safeTransition("COMPLETED", "All authorized pages completed");
            this.addLog("Completed", `${snap.labTitle}`, "verified", "All planned pages verified.");
            this.generateReport();
            break;
          }
          // Safety guard against infinite loop if page didn't advance
          this.safeTransition("PAUSED", "Page tasks complete; awaiting next page");
          break;
        }

        const ok = await this.executeAndVerifyTask(nextTask, false);
        if (!ok || this.stopRequested || this.pauseRequested) {
          break;
        }
        await sleep(250);
      }
    } catch (err) {
      if (!this.stopRequested) {
        const msg = redactSensitiveText(err instanceof Error ? err.message : String(err));
        this.lastError = msg;
        this.recommendedSolution = "Inspect activity log, click Recalibrate Desktop, and Retry Failed Step.";
        this.safeTransition("FAILED", msg);
        this.addLog("Execution error", "Engine loop", "failed", msg);
      }
    } finally {
      this.loopRunning = false;
      this.persistCheckpoint();
      this.emitSnapshot();
    }
  }

  private async analyzeAndPlanCurrentPage(): Promise<void> {
    if (!this.lab || !this.boundTabId) return;
    this.safeTransition("ANALYZING", `Analyzing page ${this.lab.currentPage}`);
    this.emitSnapshot();

    // Scroll entire instructions pane top-to-bottom and expand ALL collapsed hints so nothing below the fold is missed!
    try {
      const scan = await this.sendToTab<{ ok: boolean; scrolledSteps?: number; expandedHints?: number }>(
        this.boundTabId,
        { type: "SCAN_ENTIRE_INSTRUCTIONS" }
      );
      if (scan?.ok) {
        await sleep(250);
        await this.refreshActiveLab(this.boundTabId);
        this.addLog(
          "Full page scan",
          `Page ${this.lab?.currentPage ?? 1}`,
          "info",
          `Scrolled ${scan.scrolledSteps ?? 0} section(s), expanded ${scan.expandedHints ?? 0} hint(s)`
        );
      }
    } catch {
      // Non-fatal
    }
    if (!this.lab) return;

    // Inspect guest desktop frame via canvas capture (fast) or CDP screenshot
    const frame = await this.captureDesktopFrame();
    if (frame && this.backendHealth.connected && this.settings.backendToken) {
      try {
        const vision = await this.backend.analyzeVision({
          image_base64: frame.dataUrl,
          os_hint: this.lab.availableVms.find((v) => v.name === this.lab?.activeVm)?.osType ?? "unknown",
          run_ocr: true,
        });
        this.screenState = vision.screen_state;
        if (vision.is_login_screen) {
          this.vmManager.updateLoginState(this.lab.activeVm, "login_screen");
        } else if (vision.screen_state === "desktop_ready" || vision.screen_state === "terminal_active") {
          this.vmManager.updateLoginState(this.lab.activeVm, "logged_in");
        }
      } catch {
        // Continue deterministically even if vision call fails
      }
    }

    this.safeTransition("PLANNING", `Planning page ${this.lab.currentPage}`);
    const parsed = parseInstructionsLocally({
      pageNumber: this.lab.currentPage,
      totalPages: this.lab.totalPages,
      blocks: this.lab.instructionBlocks,
      rawText: this.lab.instructionText,
      availableVms: this.lab.availableVms,
      activeVm: this.lab.activeVm,
    });

    const plan = planTasksLocally({
      parsed,
      activeVm: this.lab.activeVm,
      availableVms: this.lab.availableVms,
      vmScreenState: this.screenState,
      hasNextPage: this.lab.hasNextPage,
      checkYourWork: this.lab.checkYourWork,
    });

    // Replace unverified tasks for current page while keeping historical verified tasks from prior pages
    const priorVerified = this.tasks.filter(
      (t) => t.status === "verified" && t.instructionPage !== this.lab!.currentPage
    );
    this.tasks = [...priorVerified, ...plan.tasks];
    this.plannedPageSignature = this.lab.pageSignature;
    this.pagesProcessed.add(this.lab.currentPage);
    this.pendingProposal = plan.nextProposal;

    for (const w of plan.warnings) {
      this.addLog("Planner notice", `Page ${this.lab.currentPage}`, "info", w);
    }
    this.addLog(
      "Planned page",
      `Page ${this.lab.currentPage}/${this.lab.totalPages}`,
      "info",
      `${plan.tasks.length} task(s): ${parsed.summary}`
    );
    this.persistCheckpoint();
    this.emitSnapshot();
  }

  private async executeAndVerifyTask(task: StructuredTask, bypassAssistedPrompt: boolean): Promise<boolean> {
    if (!this.boundTabId || !this.lab) return false;
    this.currentTaskId = task.taskId;
    task.status = "in_progress";

    const proposal = taskToProposal(task, task.originalInstruction);
    const validation = validateActionProposal(proposal, this.lab.desktopSurface);
    if (!validation.valid) {
      task.status = "failed";
      task.errorInfo = validation.errors.join("; ");
      this.lastError = task.errorInfo;
      this.safeTransition("NEEDS_USER_INPUT", "Action blocked by safety validator");
      this.addLog("Blocked unsafe action", task.targetElement, "failed", task.errorInfo);
      return false;
    }

    const needsApproval =
      !bypassAssistedPrompt &&
      (this.mode === "ASSISTED_AUTOMATION" || validation.requiresConfirmation || task.requiresConfirmation);

    if (needsApproval) {
      this.pendingProposal = proposal;
      this.pendingApprovalReason = validation.requiresConfirmation
        ? "Confirmation required for sensitive/graded/destructive action."
        : "Assisted mode: approve proposed action to execute.";
      this.safeTransition("NEEDS_USER_INPUT", "Awaiting user approval");
      this.emitSnapshot();

      const approved = await new Promise<boolean>((resolve) => {
        this.approvalResolver = resolve;
      });
      this.pendingProposal = null;
      this.pendingApprovalReason = null;

      if (!approved || this.stopRequested) {
        task.status = "pending";
        if (!this.stopRequested) this.safeTransition("PAUSED", "Action not approved");
        return false;
      }
    }

    const maxRetries = Math.max(1, this.settings.maxRetriesPerTask);

    while (task.retryCount < maxRetries && !this.stopRequested && !this.pauseRequested) {
      this.safeTransition("EXECUTING", task.targetElement);
      this.emitSnapshot();

      const beforeFrame = await this.captureDesktopFrame();
      const beforePage = this.lab.currentPage;
      const beforeSignature = this.lab.pageSignature;

      // Pre-execution live terminal state check: avoid typing `sudo su` or `Passw0rd!` when ALREADY root@!
      if (
        (task.requiredAction === "run_command" || task.requiredAction === "type_text") &&
        beforeFrame &&
        this.backendHealth.connected &&
        this.settings.backendToken
      ) {
        const preSkip = await this.checkTerminalPrecondition(task, beforeFrame);
        if (preSkip.alreadySatisfied) {
          task.status = "verified";
          task.errorInfo = undefined;
          task.observedEvidence = preSkip.reason;
          this.addLog(task.requiredAction, task.targetElement, "verified", preSkip.reason);
          return true;
        }
      }

      try {
        await this.performTaskAction(task, beforeFrame);
      } catch (err) {
        task.errorInfo = redactSensitiveText(err instanceof Error ? err.message : String(err));
      }

      if (this.stopRequested) return false;

      this.safeTransition("WAITING", "Waiting for expected result");
      this.emitSnapshot();
      await sleep(350);

      this.safeTransition("VERIFYING", task.verificationMethod);
      this.emitSnapshot();

      const verified = await this.verifyTaskOutcome(task, beforeFrame, beforePage, beforeSignature);
      if (verified.ok) {
        task.status = "verified";
        task.errorInfo = undefined;
        task.observedEvidence = verified.evidence;
        this.addLog(task.requiredAction, task.targetElement, "verified", verified.evidence);
        return true;
      }

      task.retryCount += 1;
      task.errorInfo = verified.reason;
      this.addLog(
        `Retry ${task.retryCount}/${maxRetries}`,
        task.targetElement,
        "warning",
        verified.reason
      );

      if (shouldEscalateRetry(task.retryCount, { maxAttempts: maxRetries, baseDelayMs: 600, maxDelayMs: 4000 })) {
        task.status = "failed";
        this.lastError = `Failed after ${task.retryCount} attempts: ${verified.reason}`;
        this.recommendedSolution =
          verified.suggestedRecovery ||
          "Verify the guest VM state manually, recalibrate desktop, and click Retry Failed Step.";
        this.safeTransition("NEEDS_USER_INPUT", "Max retries reached");
        this.addLog(task.requiredAction, task.targetElement, "failed", this.lastError);
        return false;
      }

      this.safeTransition("RETRYING", `Backoff retry #${task.retryCount}`);
      this.emitSnapshot();
      await sleep(computeBackoffDelayMs(task.retryCount));
    }

    return false;
  }

  private async performTaskAction(
    task: StructuredTask,
    beforeFrame: { dataUrl: string; width: number; height: number; isFullTab: boolean } | null
  ): Promise<void> {
    if (!this.boundTabId || !this.lab) throw new Error("No bound lab tab.");

    // 1. DOM-level instructions pane & Skillable chrome actions
    if (task.requiredAction === "click_dom" || task.requiredAction === "navigate_next" || task.requiredAction === "navigate_prev") {
      let semanticTarget: string | undefined;
      if (task.requiredAction === "navigate_next") semanticTarget = "next-page";
      else if (task.requiredAction === "navigate_prev") semanticTarget = "prev-page";
      else if (task.verificationMethod === "dom_settings_dialog_open" || /settings\s*gear/i.test(task.targetElement)) {
        semanticTarget = "settings-gear";
      } else if (task.verificationMethod === "dom_settings_dialog_closed" || /close\s*settings/i.test(task.targetElement)) {
        semanticTarget = "settings-close";
      }

      const sel =
        task.domSelector ||
        (task.requiredAction === "navigate_next"
          ? "[data-labpilot='next-page'], #nextPageBtn, button.next-page"
          : "[data-labpilot='prev-page'], #prevPageBtn, button.prev-page");
      const res = await this.sendToTab<{ ok: boolean; error?: string }>(this.boundTabId, {
        type: "EXECUTE_DOM_CLICK",
        selector: sel,
        semanticTarget,
      });
      if (!res?.ok) throw new Error(res?.error || `DOM click failed for ${task.targetElement}`);
      return;
    }

    if (task.requiredAction === "verify_dom" || task.requiredAction === "read" || task.requiredAction === "inspect_result") {
      await this.refreshActiveLab(this.boundTabId);
      return;
    }

    if (task.requiredAction === "select_vm") {
      const res = await this.sendToTab<{ ok: boolean; error?: string }>(this.boundTabId, {
        type: "SELECT_VM",
        vmName: task.inputValue || task.targetVm,
      });
      if (!res?.ok) throw new Error(res?.error || `Unable to select VM ${task.targetVm}`);
      return;
    }

    if (task.requiredAction === "check_task") {
      const res = await this.sendToTab<{ ok: boolean; error?: string }>(this.boundTabId, {
        type: "CHECK_INSTRUCTION_BOX",
        selector: task.domSelector,
        textHint: task.originalInstruction,
      });
      if (!res?.ok) throw new Error(res?.error || "Unable to check instruction box");
      return;
    }

    if (task.requiredAction === "verify_lab_checks") {
      const res = await this.sendToTab<{ ok: boolean; error?: string }>(this.boundTabId, {
        type: "CLICK_VERIFY_BUTTON",
      });
      if (!res?.ok) throw new Error(res?.error || "Unable to click Skillable Verify button");
      // Give Skillable's live backend evaluator time to check VMs and update checkboxes
      await sleep(3500);
      return;
    }

    // 2. Guest Virtual Desktop Actions via Chrome DevTools Protocol (CDP)
    const surface = this.lab.desktopSurface;
    if (!surface.detected) {
      throw new Error("Virtual desktop surface not detected. Click Recalibrate Desktop.");
    }

    await this.cdp.attach(this.boundTabId);

    if (task.requiredAction === "login_vm") {
      const guard = this.vmManager.canAttemptLogin(task.targetVm);
      if (!guard.allowed) {
        throw new Error(guard.reason);
      }

      // Click Password field inside the VM canvas (matches OCR target or calibrated Windows login box at 48%, 54%)
      const targetPt = await this.resolveGuestTargetCoords("Password field", surface, beforeFrame, { normX: 0.48, normY: 0.54 });
      await this.highlightIfEnabled(targetPt.x, targetPt.y, "Password field");
      await this.cdp.click(targetPt.x, targetPt.y);
      await sleep(140);

      // Prefer Skillable's built-in Type Password control if available
      const credRes = await this.sendToTab<{
        ok: boolean;
        credential: { username: string | null; password: string | null; hasTypeTextControl: boolean };
      }>(this.boundTabId, {
        type: "GET_TRANSIENT_CREDENTIAL",
        vmName: task.targetVm,
      });

      if (credRes?.credential?.hasTypeTextControl) {
        await this.sendToTab(this.boundTabId, { type: "CLICK_TYPE_PASSWORD", vmName: task.targetVm });
        await sleep(220);
        await this.cdp.pressKey("Enter");
        return;
      }

      if (!credRes?.credential?.password) {
        throw new Error("No lab-supplied password found in Resources tab. LabPilot never invents passwords.");
      }

      // Type transient password via CDP and immediately discard reference
      await this.cdp.typeText(credRes.credential.password, 28);
      await sleep(100);
      await this.cdp.pressKey("Enter");
      return;
    }

    if (task.requiredAction === "open_app") {
      // 1. Try visual OCR desktop icon match when backend is connected
      const matchedPt = await this.tryResolveVisualTargetOnly(task.targetElement, surface, beforeFrame);
      if (matchedPt) {
        await this.highlightIfEnabled(matchedPt.x, matchedPt.y, task.targetElement);
        await this.cdp.click(matchedPt.x, matchedPt.y, { clickCount: 2 });
        return;
      }

      // 2. Universal Guest OS Search & Launch via CDP (Windows VMs only — never send Ctrl+Esc to Linux console terminals!)
      const vmInfo = this.lab.availableVms.find((v) => v.name.toLowerCase() === task.targetVm.toLowerCase());
      const isLinuxVm = vmInfo?.osType === "linux" || /kali|linux|ubuntu|centos/i.test(`${this.lab.activeVm} ${task.targetVm}`);
      const focusPt = mapNormalizedGuestPointToCdpViewport(0.5, 0.5, surface);
      await this.highlightIfEnabled(focusPt.x, focusPt.y, `Launch ${task.requiredApplication}`);
      await this.cdp.click(focusPt.x, focusPt.y);
      await sleep(150);

      const appQuery = (task.inputValue || task.requiredApplication || task.targetElement || "").trim();
      if (isLinuxVm) {
        if (/terminal|bash/i.test(appQuery)) {
          // Console-only Linux VMs (like KaliLinux) already have terminal active; do not type app names into bash!
          return;
        }
        return;
      }

      if (!appQuery || /skillable|settings/i.test(appQuery) && !/windows\s+settings/i.test(appQuery)) {
        return;
      }

      // Control+Escape reliably opens Windows Start Menu inside Hyper-V/RDP without host OS intercepting Win key
      await this.cdp.pressKeyCombo(["Control", "Escape"]);
      await sleep(650);
      if (!/start\s*menu/i.test(appQuery)) {
        await this.cdp.typeText(appQuery, 30);
        await sleep(550);
        await this.cdp.pressKey("Enter");
      }
      return;
    }

    if (task.requiredAction === "fill_instruction_input") {
      if (!task.domSelector) {
        throw new Error("Instruction textbox selector not found.");
      }
      const promptLower = task.originalInstruction.toLowerCase();
      const vmInfo = this.lab.availableVms.find((v) => v.name.toLowerCase() === task.targetVm.toLowerCase());
      const isLinux = vmInfo?.osType === "linux" || /kali|linux|ubuntu|centos/i.test(this.lab.activeVm);

      // Determine safe discovery command to observe real value inside guest terminal
      let discoveryCmd = "";
      if (/ipv4|ip\s*address|manager.*address/i.test(promptLower)) {
        discoveryCmd = isLinux ? "hostname -I" : "ipconfig";
      } else if (/hostname|computer\s*name/i.test(promptLower)) {
        discoveryCmd = "hostname";
      } else if (/username|current\s*user|whoami/i.test(promptLower)) {
        discoveryCmd = "whoami";
      }

      if (discoveryCmd) {
        const focusPt = mapNormalizedGuestPointToCdpViewport(0.45, 0.45, surface);
        await this.highlightIfEnabled(focusPt.x, focusPt.y, `Query terminal: ${discoveryCmd}`);
        await this.cdp.click(focusPt.x, focusPt.y);
        await sleep(120);
        await this.cdp.typeText(discoveryCmd, 25);
        await sleep(80);
        await this.cdp.pressKey("Enter");
        await sleep(950);
      }

      if (!this.backendHealth.connected || !this.settings.backendToken) {
        throw new Error(
          "Local CV/OCR backend is offline — start scripts\\start-backend.bat and set the token in Settings so LabPilot can read the terminal output and fill this textbox (LabPilot never fabricates answers)."
        );
      }

      const freshFrame = await this.captureDesktopFrame();
      if (!freshFrame) {
        throw new Error("Unable to capture guest desktop frame for OCR observation.");
      }
      const ocr = await this.backend.extractOcr(freshFrame.dataUrl);
      const observedValue = this.extractObservedAnswer(promptLower, ocr.full_text);
      if (!observedValue) {
        throw new Error(
          `Could not locate expected observed value in guest terminal OCR output. Check terminal output and enter value manually.`
        );
      }

      const fillRes = await this.sendToTab<{ ok: boolean; value?: string; error?: string }>(this.boundTabId, {
        type: "FILL_INSTRUCTION_INPUT",
        selector: task.domSelector,
        value: observedValue,
      });
      if (!fillRes?.ok) {
        throw new Error(fillRes?.error || "Failed to fill instruction textbox.");
      }
      task.inputValue = observedValue;
      return;
    }

    if (task.requiredAction === "run_command" || task.requiredAction === "type_text") {
      // VM Mismatch Guard: NEVER blast Linux01/WinSecVM commands into KaliLinux!
      if (
        task.targetVm &&
        task.targetVm !== "current_lab_vm" &&
        task.targetVm !== "instructions_pane" &&
        this.lab.activeVm &&
        this.lab.activeVm !== "current_lab_vm" &&
        this.lab.activeVm.toLowerCase() !== task.targetVm.toLowerCase()
      ) {
        this.addLog("VM switch guard", `${this.lab.activeVm} → ${task.targetVm}`, "info");
        await this.sendToTab(this.boundTabId, { type: "SELECT_VM", vmName: task.targetVm }).catch(() => {});
        await this.interruptibleSleep(1400);
        await this.refreshActiveLab(this.boundTabId);
      }

      // Focus active terminal/input area on guest canvas
      const pt = await this.resolveGuestTargetCoords(task.targetElement, surface, beforeFrame, { normX: 0.45, normY: 0.45 });
      await this.highlightIfEnabled(pt.x, pt.y, task.targetElement);
      await this.cdp.click(pt.x, pt.y);
      await this.interruptibleSleep(140);
      const value = task.inputValue || "";

      // Prefer Skillable's native "Type" button on dark code blocks when present (avoids any RDP Shift/layout drift!)
      let usedNativeTypeBtn = false;
      if (task.nativeTypeButtonSelector) {
        try {
          const btnRes = await this.sendToTab<{ ok: boolean }>(this.boundTabId, {
            type: "EXECUTE_DOM_CLICK",
            selector: task.nativeTypeButtonSelector,
          });
          if (btnRes?.ok) {
            usedNativeTypeBtn = true;
            // Condition-based wait proportional to length so Skillable finishes typing long multi-line scripts!
            const estimatedTypingMs = Math.min(15000, Math.max(850, value.length * 34));
            await this.interruptibleSleep(estimatedTypingMs);
            await this.waitForDesktopToStabilize(6000);
          }
        } catch {
          usedNativeTypeBtn = false;
        }
      }

      if (!usedNativeTypeBtn && value) {
        await this.cdp.typeText(value, 32);
      }

      if (value) {
        const isTerminalContext =
          task.requiredAction === "run_command" ||
          this.screenState === "terminal_active" ||
          /kali|linux|ubuntu|terminal|powershell|cmd|sudo|password|passw0rd/i.test(
            `${this.lab.activeVm} ${task.originalInstruction} ${value}`
          );
        if (isTerminalContext) {
          await this.interruptibleSleep(140);
          await this.cdp.pressKey("Enter");
          // Give sudo / systemctl / multi-line scripts time to finish executing and return to a stable prompt
          const settleMs = value.includes("\n") || value.length > 100 ? 1800 : /^(sudo|su|systemctl|curl|apt|yum)\b/i.test(value.trim()) ? 1100 : 450;
          await this.interruptibleSleep(settleMs);
          if (value.includes("\n") || value.length > 100) {
            await this.waitForDesktopToStabilize(6000);
          }
        }
      }
      return;
    }

    if (task.requiredAction === "key_combo" && task.inputValue) {
      const keys = task.inputValue.split("+").map((k) => k.trim());
      await this.cdp.pressKeyCombo(keys);
      return;
    }

    // Default mouse click / double_click / right_click on visually matched target
    const pt = await this.resolveGuestTargetCoords(task.targetElement, surface, beforeFrame, { normX: 0.5, normY: 0.5 });
    await this.highlightIfEnabled(pt.x, pt.y, task.targetElement);
    if (task.requiredAction === "double_click") {
      await this.cdp.click(pt.x, pt.y, { clickCount: 2 });
    } else if (task.requiredAction === "right_click") {
      await this.cdp.click(pt.x, pt.y, { button: "right" });
    } else {
      await this.cdp.click(pt.x, pt.y);
    }
  }

  private async verifyTaskOutcome(
    task: StructuredTask,
    beforeFrame: { dataUrl: string; width: number; height: number; isFullTab: boolean } | null,
    beforePage: number,
    beforeSignature?: string
  ): Promise<{ ok: boolean; reason: string; evidence: string; suggestedRecovery?: string }> {
    if (!this.boundTabId) return { ok: false, reason: "No bound tab", evidence: "" };
    const afterLab = await this.refreshActiveLab(this.boundTabId);
    if (!afterLab) return { ok: false, reason: "Could not read updated lab state", evidence: "" };

    switch (task.verificationMethod) {
      case "observation_check":
        return {
          ok: true,
          reason: "Observed current laboratory state",
          evidence: `page=${afterLab.currentPage}, screen=${this.screenState}`,
        };

      case "dom_settings_dialog_open":
        return {
          ok: afterLab.settingsDialogOpen,
          reason: afterLab.settingsDialogOpen ? "Settings dialog opened" : "Settings dialog did not open",
          evidence: `settingsDialogOpen=${afterLab.settingsDialogOpen}`,
          suggestedRecovery: "Click the Settings gear icon in the instructions pane.",
        };

      case "dom_display_options_visible": {
        const ok = afterLab.hasTextSizeOption && afterLab.hasColorModeOption;
        return {
          ok,
          reason: ok
            ? "Verified text-size and color-mode options visible (left unchanged)"
            : "Display options not both visible in Settings dialog",
          evidence: `hasTextSizeOption=${afterLab.hasTextSizeOption}, hasColorModeOption=${afterLab.hasColorModeOption}`,
        };
      }

      case "dom_settings_dialog_closed": {
        const ok = !afterLab.settingsDialogOpen && afterLab.instructionsPaneVisible;
        return {
          ok,
          reason: ok ? "Settings dialog closed and instructions pane restored" : "Settings dialog still open",
          evidence: `settingsDialogOpen=${afterLab.settingsDialogOpen}, instructionsPaneVisible=${afterLab.instructionsPaneVisible}`,
        };
      }

      case "dom_page_incremented": {
        const contentChanged = Boolean(beforeSignature && afterLab.pageSignature !== beforeSignature);
        const ok = afterLab.currentPage > beforePage || contentChanged;
        return {
          ok,
          reason: ok
            ? `Advanced to next instruction page (page ${afterLab.currentPage}/${afterLab.totalPages})`
            : `Instructions pane remained on page ${afterLab.currentPage}`,
          evidence: `page=${afterLab.currentPage}/${afterLab.totalPages}, contentChanged=${contentChanged}`,
        };
      }

      case "dom_active_vm_matches": {
        const ok = afterLab.activeVm.toLowerCase() === task.targetVm.toLowerCase();
        return {
          ok,
          reason: ok ? `Active VM is ${afterLab.activeVm}` : `Active VM is ${afterLab.activeVm}, expected ${task.targetVm}`,
          evidence: `activeVm=${afterLab.activeVm}`,
        };
      }

      case "dom_checkbox_checked": {
        const match = afterLab.instructionBlocks.find(
          (b) => b.isCheckbox && b.text.toLowerCase().includes(task.originalInstruction.toLowerCase().slice(0, 20))
        );
        const ok = Boolean(match?.checked);
        return {
          ok,
          reason: ok ? "Instruction checkbox confirmed checked" : "Checkbox did not become checked",
          evidence: `checked=${ok}`,
        };
      }

      case "dom_input_filled": {
        const match = afterLab.instructionBlocks.find(
          (b) => b.isTextInput && (!task.domSelector || b.selector === task.domSelector)
        );
        const val = match?.inputValue?.trim() || "";
        const ok = val.length > 0;
        return {
          ok,
          reason: ok ? `Entered observed value '${val}' into instruction textbox` : "Instruction textbox is still empty",
          evidence: `textboxValue=${val || "(empty)"}`,
        };
      }

      case "dom_all_checks_passed": {
        const cyw = afterLab.checkYourWork;
        if (!cyw || cyw.total === 0) {
          return {
            ok: true,
            reason: "Verify clicked; no unchecked requirements detected.",
            evidence: "verify_clicked=true",
          };
        }
        const ok = cyw.uncheckedLabels.length === 0 && cyw.passed >= cyw.total;
        return {
          ok,
          reason: ok
            ? `All ${cyw.passed}/${cyw.total} 'Check your work' requirements verified!`
            : `${cyw.uncheckedLabels.length} of ${cyw.total} requirement(s) not yet verified: ${cyw.uncheckedLabels.join(" | ")}`,
          evidence: `passed=${cyw.passed}/${cyw.total}`,
          suggestedRecovery: ok
            ? undefined
            : `Complete remaining unmet checks before clicking Next: ${cyw.uncheckedLabels.join("; ")}`,
        };
      }

      default: {
        // Guest VM visual + OCR verification via local backend
        const afterFrame = await this.captureDesktopFrame();
        if (afterFrame && this.backendHealth.connected && this.settings.backendToken) {
          try {
            const verdict = await this.backend.verifyTask({
              task: {
                task_id: task.taskId,
                instruction_page: task.instructionPage,
                original_instruction: task.originalInstruction,
                target_vm: task.targetVm,
                required_application: task.requiredApplication,
                required_action: task.requiredAction,
                target_element: task.targetElement,
                input_value: task.inputValue ?? null,
                expected_result: task.expectedResult,
                verification_method: task.verificationMethod,
              },
              before_image_base64: beforeFrame?.dataUrl,
              after_image_base64: afterFrame.dataUrl,
            });
            if (task.requiredAction === "login_vm") {
              if (verdict.verified) {
                this.vmManager.updateLoginState(task.targetVm, "logged_in");
              } else {
                this.vmManager.recordFailedLogin(task.targetVm);
              }
            }
            return {
              ok: verdict.verified,
              reason: verdict.reason,
              evidence: verdict.observed_evidence,
              suggestedRecovery: verdict.suggested_recovery ?? undefined,
            };
          } catch (err) {
            return {
              ok: false,
              reason: `Backend verification error: ${redactSensitiveText(String(err))}`,
              evidence: "",
            };
          }
        }

        // Local fallback comparison if backend is offline: compare canvas dataUrl change
        if (beforeFrame && afterFrame && beforeFrame.dataUrl !== afterFrame.dataUrl) {
          return {
            ok: true,
            reason: "Guest desktop visual frame updated (local pixel change check; start backend for full OCR verification).",
            evidence: "canvas_frame_changed=true",
          };
        }

        return {
          ok: false,
          reason: "No visual change detected on guest desktop after action.",
          evidence: "canvas_frame_changed=false",
        };
      }
    }
  }

  private async interruptibleSleep(totalMs: number): Promise<void> {
    const step = 200;
    let elapsed = 0;
    while (elapsed < totalMs && !this.stopRequested) {
      const chunk = Math.min(step, totalMs - elapsed);
      await sleep(chunk);
      elapsed += chunk;
    }
  }

  /**
   * Condition-based wait: polls guest frames until two consecutive captures stabilize
   * so long Skillable native `Type` scripts never collide with the next command!
   */
  private async waitForDesktopToStabilize(maxWaitMs = 6000): Promise<void> {
    const start = Date.now();
    let prev = await this.captureDesktopFrame();
    while (Date.now() - start < maxWaitMs && !this.stopRequested) {
      await this.interruptibleSleep(650);
      const curr = await this.captureDesktopFrame();
      if (!prev || !curr) return;
      if (prev.dataUrl === curr.dataUrl) {
        return;
      }
      if (this.backendHealth.connected && this.settings.backendToken) {
        try {
          const diff = await this.backend.analyzeVision({
            image_base64: curr.dataUrl,
            previous_image_base64: prev.dataUrl,
            run_ocr: false,
          });
          if (diff.visual_change_ratio !== null && diff.visual_change_ratio < 0.001) {
            return;
          }
        } catch {
          // continue polling
        }
      }
      prev = curr;
    }
  }

  /**
   * Inspects the live terminal OCR tail before running sudo/password steps:
   * - If already root@ (#), skips redundant `sudo su` or `Passw0rd!` cleanly instead of typing Passw0rd! into bash!
   */
  private async checkTerminalPrecondition(
    task: StructuredTask,
    beforeFrame: { dataUrl: string; width: number; height: number; isFullTab: boolean }
  ): Promise<{ alreadySatisfied: boolean; reason: string }> {
    const val = (task.inputValue || "").trim();
    const isSudoSu = /^(?:sudo\s+su|su\s*-?)$/i.test(val);
    const isSudoPassword =
      /^passw[0o]rd[!@#$%^&*0-9]*$/i.test(val) ||
      (/\bpassword\b/i.test(task.originalInstruction) && val.length >= 4 && !val.includes(" "));

    if (!isSudoSu && !isSudoPassword) {
      return { alreadySatisfied: false, reason: "" };
    }

    try {
      const ocr = await this.backend.extractOcr(beforeFrame.dataUrl);
      const tailLines = ocr.full_text
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean)
        .slice(-3);
      const tailText = tailLines.join("\n").toLowerCase();

      const awaitingPasswordPrompt =
        tailText.includes("[sudo] password") ||
        tailText.includes("password for ") ||
        /password\s*:\s*$/i.test(tailText);

      const alreadyRootPrompt =
        !awaitingPasswordPrompt &&
        (tailText.includes("root@") || /(?:^|\n)[^\n]*#\s*$/.test(tailText));

      if (alreadyRootPrompt) {
        return {
          alreadySatisfied: true,
          reason: isSudoSu
            ? "Terminal is already elevated to root (#); skipped redundant sudo su."
            : "Terminal is already elevated to root (#) and not prompting for password; skipped redundant password entry.",
        };
      }
    } catch {
      // Proceed normally if OCR check fails
    }

    return { alreadySatisfied: false, reason: "" };
  }

  private extractObservedAnswer(promptLower: string, ocrText: string): string | null {
    if (!ocrText.trim()) return null;
    if (/ipv4|ip\s*address|manager.*address/i.test(promptLower)) {
      const matches = ocrText.match(/\b(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)\b/g) ?? [];
      // Filter out loopback / broadcast / netmask values and pick the most recent observed host IPv4
      const validIps = matches.filter(
        (ip) => !ip.startsWith("127.") && !ip.startsWith("255.") && !ip.endsWith(".255") && ip !== "0.0.0.0"
      );
      if (validIps.length > 0) {
        return validIps[validIps.length - 1];
      }
      return null;
    }
    const lines = ocrText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l.length > 0 && !l.endsWith("$") && !l.endsWith("#") && !l.endsWith(">"));
    return lines.length > 0 ? lines[lines.length - 1] : null;
  }

  private async tryResolveVisualTargetOnly(
    query: string,
    surface: DesktopSurfaceInfo,
    frame: { dataUrl: string; width: number; height: number; isFullTab: boolean } | null
  ): Promise<{ x: number; y: number } | null> {
    if (frame && this.backendHealth.connected && this.settings.backendToken) {
      try {
        const vision = await this.backend.analyzeVision({
          image_base64: frame.dataUrl,
          target_query: query,
          run_ocr: true,
        });
        if (vision.matched_target) {
          return mapGuestImagePointToCdpViewport(
            { x: vision.matched_target.center_x, y: vision.matched_target.center_y },
            vision.image_width,
            vision.image_height,
            surface,
            frame.isFullTab
          );
        }
      } catch {
        return null;
      }
    }
    return null;
  }

  private async resolveGuestTargetCoords(
    query: string,
    surface: DesktopSurfaceInfo,
    frame: { dataUrl: string; width: number; height: number; isFullTab: boolean } | null,
    fallbackNormalized: { normX: number; normY: number }
  ): Promise<{ x: number; y: number }> {
    const matched = await this.tryResolveVisualTargetOnly(query, surface, frame);
    if (matched) return matched;
    return mapNormalizedGuestPointToCdpViewport(fallbackNormalized.normX, fallbackNormalized.normY, surface);
  }

  private async highlightIfEnabled(x: number, y: number, label: string): Promise<void> {
    if (!this.settings.calibrationHighlightEnabled || !this.boundTabId) return;
    await this.sendToTab(this.boundTabId, {
      type: "HIGHLIGHT_TARGET",
      x,
      y,
      label,
      durationMs: 700,
    }).catch(() => {});
    await sleep(160);
  }

  private isMultimodalAgentActive(): boolean {
    if (!this.backendHealth.connected || !this.settings.backendToken) return false;
    const cfg = this.settings.aiConfig;
    if (cfg.provider === "local_deterministic") return false;
    if (cfg.provider === "local_vision_http") return Boolean(cfg.apiBase && cfg.model);
    if (cfg.provider === "gemini_compatible") return Boolean(cfg.externalAiEnabled && cfg.apiKey);
    if (cfg.provider === "openai_compatible") {
      const isLocal = cfg.apiBase.startsWith("http://127.0.0.1") || cfg.apiBase.startsWith("http://localhost");
      return Boolean(isLocal || (cfg.externalAiEnabled && cfg.apiKey));
    }
    return false;
  }

  private mapAgentActionToProposalType(kind: AgentNextActionResponse["action"]): ActionType {
    switch (kind) {
      case "click_guest":
        return "click";
      case "double_click_guest":
        return "double_click";
      case "right_click_guest":
        return "right_click";
      case "type_guest":
        return "run_command";
      case "key_combo_guest":
        return "key_combo";
      case "scroll_guest":
      case "scroll_instructions":
        return "scroll";
      case "select_vm":
        return "select_vm";
      case "fill_instruction_input":
        return "fill_instruction_input";
      case "click_dom":
        return "click_dom";
      case "click_verify":
        return "verify_lab_checks";
      case "navigate_next":
        return "navigate_next";
      case "wait":
        return "wait";
      default:
        return "pause_for_user";
    }
  }

  /**
   * Executes one full OBSERVE -> REASON (Multimodal Vision LLM) -> VALIDATE -> EXECUTE -> VERIFY turn.
   * Works across ANY Cengage MindTap / Skillable lab (Windows, Linux, GUIs, Terminals, Textboxes, Verify gates).
   */
  private async executeMultimodalAgentTurn(bypassAssistedPrompt: boolean): Promise<boolean> {
    if (!this.boundTabId) return false;

    this.safeTransition("ANALYZING", "Observing live VM and instructions");
    this.emitSnapshot();

    const snap = await this.refreshActiveLab(this.boundTabId);
    if (!snap || !snap.supported) return false;

    // Auto-scroll the ENTIRE instructions pane top-to-bottom & expand ALL hints once per page signature
    // so the agent sees every single code block, textbox, VM switch, and Check Your Work item below the fold!
    if (!this.expandedHintPages.has(snap.pageSignature)) {
      try {
        const scan = await this.sendToTab<{ ok: boolean; scrolledSteps?: number; expandedHints?: number }>(
          this.boundTabId,
          { type: "SCAN_ENTIRE_INSTRUCTIONS" }
        );
        if (scan?.ok) {
          await this.interruptibleSleep(300);
          await this.refreshActiveLab(this.boundTabId);
          this.addLog(
            "Full page scan",
            `Page ${this.lab?.currentPage ?? snap.currentPage}`,
            "info",
            `Scrolled ${scan.scrolledSteps ?? 0} stop(s), expanded ${scan.expandedHints ?? 0} hint(s)`
          );
        }
      } catch {
        // non-fatal
      }
      if (this.lab) this.expandedHintPages.add(this.lab.pageSignature);
    }

    const lab = this.lab;
    if (!lab) return false;
    this.pagesProcessed.add(lab.currentPage);

    const frame = await this.captureDesktopFrame(true);
    const surfaceCrop =
      frame && frame.isFullTab && lab.desktopSurface.detected
        ? computeSurfaceCropInScreenshot(lab.desktopSurface, frame.width, frame.height)
        : null;

    const codeBlocks = lab.instructionBlocks
      .filter((b) => b.isCode || b.isTypeText)
      .map((b) => ({
        order: b.order,
        text: b.text,
        native_type_button_selector: b.nativeTypeButtonSelector ?? null,
      }));

    const textInputs = lab.instructionBlocks
      .filter((b) => b.isTextInput)
      .map((b) => ({
        order: b.order,
        prompt: b.text,
        selector: b.selector ?? null,
        current_value: b.inputValue ?? "",
      }));

    this.safeTransition("PLANNING", `Vision AI (${this.settings.aiConfig.model}) reasoning`);
    this.emitSnapshot();

    const decision = await this.backend.requestAgentNextAction({
      lab_title: lab.labTitle,
      page_number: lab.currentPage,
      total_pages: lab.totalPages,
      has_next_page: lab.hasNextPage,
      active_vm: lab.activeVm,
      available_vms: lab.availableVms.map((v) => v.name),
      instructions_text: lab.instructionText,
      code_blocks: codeBlocks,
      text_inputs: textInputs,
      check_your_work: (lab.checkYourWork ?? {}) as unknown as Record<string, unknown>,
      screenshot_base64: frame?.dataUrl ?? null,
      surface_crop: surfaceCrop,
      recent_history: this.agentHistory.slice(-12),
    });

    this.lastAiReasoning = decision.reasoning;
    if (decision.observed_ocr_tail) {
      this.screenState = /root@|@kali|labuser@|powershell|c:\\/i.test(decision.observed_ocr_tail)
        ? "terminal_active"
        : this.screenState;
    }

    const mappedAction = this.mapAgentActionToProposalType(decision.action);
    const liveTask: StructuredTask = {
      taskId: `ai-${Date.now().toString(36)}`,
      instructionPage: lab.currentPage,
      originalInstruction: decision.reasoning,
      targetVm: decision.vm_name || decision.machine || lab.activeVm,
      requiredApplication: decision.provider_used,
      requiredAction: mappedAction,
      targetElement: decision.target,
      inputValue: decision.text ?? decision.vm_name ?? undefined,
      expectedResult: decision.expected_result || decision.reasoning,
      verificationMethod: "multimodal_vision_agent",
      dependencies: [],
      status: "in_progress",
      retryCount: 0,
      confidence: decision.confidence,
      requiresConfirmation: decision.requires_confirmation,
      isOptional: false,
      domSelector: decision.dom_selector ?? undefined,
      nativeTypeButtonSelector: decision.native_type_button_selector ?? undefined,
    };

    this.tasks.push(liveTask);
    this.currentTaskId = liveTask.taskId;
    this.emitSnapshot();

    // Handle terminal / pause actions cleanly
    if (decision.action === "pause_for_user") {
      liveTask.status = "needs_review";
      this.lastError = decision.reasoning;
      this.recommendedSolution = "Review the live VM state and click Resume or Next Step when ready.";
      this.safeTransition("NEEDS_USER_INPUT", decision.reasoning);
      this.addLog("AI requested input", decision.target, "warning", decision.reasoning);
      return false;
    }

    if (decision.action === "done_page") {
      liveTask.status = "verified";
      this.addLog("Page completed", `Page ${lab.currentPage}`, "verified", decision.reasoning);
      if (!lab.hasNextPage) {
        this.safeTransition("COMPLETED", "All authorized lab pages completed");
        this.generateReport();
        return false;
      }
      // Advance to next page cleanly if Check Your Work is clear
      const cyw = lab.checkYourWork;
      if (cyw?.hasVerifyButton && cyw.total > 0 && cyw.passed < cyw.total) {
        this.lastError = `Cannot advance: ${cyw.uncheckedLabels.length} Check Your Work item(s) still unchecked.`;
        this.safeTransition("NEEDS_USER_INPUT", this.lastError);
        return false;
      }
      await this.sendToTab(this.boundTabId, {
        type: "EXECUTE_DOM_CLICK",
        selector: "[data-labpilot='next-page'], #nextPageBtn",
        semanticTarget: "next-page",
      });
      await this.interruptibleSleep(700);
      return true;
    }

    // Loop guard: prevent infinite identical retries
    const fingerprint = `${decision.action}|${decision.target}|${decision.text ?? ""}|${decision.vm_name ?? ""}|${decision.norm_x ?? ""}|${decision.norm_y ?? ""}`;
    if (fingerprint === this.lastAgentFingerprint && decision.action !== "wait") {
      this.repeatedAgentCount += 1;
      if (this.repeatedAgentCount >= 3) {
        liveTask.status = "failed";
        this.lastError = `AI agent proposed the same action 3 times without progress: ${decision.action} -> ${decision.target}`;
        this.recommendedSolution = "Inspect the VM screen, adjust manually if needed, and click Resume.";
        this.safeTransition("NEEDS_USER_INPUT", "Loop guard triggered");
        this.addLog("Loop guard paused", decision.target, "warning", this.lastError);
        return false;
      }
    } else {
      this.lastAgentFingerprint = fingerprint;
      this.repeatedAgentCount = 1;
    }

    // Validate safety + honor Assisted / Observation / Confirmation modes
    const surface = lab.desktopSurface;
    const mappedCoords =
      typeof decision.norm_x === "number" && typeof decision.norm_y === "number" && surface.detected
        ? mapNormalizedGuestPointToCdpViewport(decision.norm_x, decision.norm_y, surface)
        : undefined;

    const proposal: ActionProposal = {
      action: mappedAction,
      target: decision.target,
      machine: liveTask.targetVm,
      inputValue: liveTask.inputValue,
      expectedResult: liveTask.expectedResult,
      confidence: decision.confidence,
      requiresConfirmation: decision.requires_confirmation,
      rationale: decision.reasoning,
      targetCoords: mappedCoords,
    };

    const validation = validateActionProposal(proposal, surface);
    if (!validation.valid) {
      liveTask.status = "failed";
      liveTask.errorInfo = validation.errors.join("; ");
      this.lastError = liveTask.errorInfo;
      this.safeTransition("NEEDS_USER_INPUT", "Safety validator blocked AI proposal");
      this.addLog("Blocked AI action", decision.target, "failed", liveTask.errorInfo);
      return false;
    }

    if (this.mode === "OBSERVATION_REVIEW") {
      liveTask.status = "pending";
      this.safeTransition("PAUSED", "Observation mode: AI recommendation ready");
      return false;
    }

    const needsApproval =
      !bypassAssistedPrompt &&
      (this.mode === "ASSISTED_AUTOMATION" || validation.requiresConfirmation || decision.requires_confirmation);

    if (needsApproval) {
      this.pendingProposal = proposal;
      this.pendingApprovalReason = validation.requiresConfirmation
        ? "Confirmation required for sensitive or irreversible action."
        : `Vision AI (${decision.provider_used}): ${decision.reasoning}`;
      this.safeTransition("NEEDS_USER_INPUT", "Awaiting user approval");
      this.emitSnapshot();

      const approved = await new Promise<boolean>((resolve) => {
        this.approvalResolver = resolve;
      });
      this.pendingProposal = null;
      this.pendingApprovalReason = null;

      if (!approved || this.stopRequested) {
        liveTask.status = "pending";
        if (!this.stopRequested) this.safeTransition("PAUSED", "AI action not approved");
        return false;
      }
    }

    // Execute the validated multimodal AI action
    this.safeTransition("EXECUTING", `${decision.action}: ${decision.target}`);
    this.emitSnapshot();

    let outcomeSummary = "Executed";
    let ok = true;

    try {
      switch (decision.action) {
        case "wait":
          await this.interruptibleSleep(decision.wait_ms || 1500);
          outcomeSummary = `Waited ${decision.wait_ms || 1500}ms`;
          break;

        case "click_guest":
        case "double_click_guest":
        case "right_click_guest": {
          if (!surface.detected) throw new Error("Virtual desktop surface not detected.");
          await this.cdp.attach(this.boundTabId);
          const pt = mapNormalizedGuestPointToCdpViewport(decision.norm_x ?? 0.5, decision.norm_y ?? 0.5, surface);
          await this.highlightIfEnabled(pt.x, pt.y, decision.target);
          await this.cdp.click(pt.x, pt.y, {
            button: decision.action === "right_click_guest" ? "right" : "left",
            clickCount: decision.action === "double_click_guest" ? 2 : 1,
          });
          await this.interruptibleSleep(450);
          outcomeSummary = `Clicked (${pt.x}, ${pt.y})`;
          break;
        }

        case "scroll_guest": {
          if (!surface.detected) throw new Error("Virtual desktop surface not detected.");
          await this.cdp.attach(this.boundTabId);
          const pt = mapNormalizedGuestPointToCdpViewport(decision.norm_x ?? 0.5, decision.norm_y ?? 0.5, surface);
          await this.cdp.scroll(pt.x, pt.y, 0, decision.delta_y ?? 450);
          await this.interruptibleSleep(450);
          outcomeSummary = `Scrolled guest VM deltaY=${decision.delta_y ?? 450}`;
          break;
        }

        case "scroll_instructions": {
          const res = await this.sendToTab<{ ok: boolean; scrollTop?: number }>(this.boundTabId, {
            type: "SCROLL_INSTRUCTIONS",
            deltaY: decision.delta_y ?? 400,
          });
          await this.interruptibleSleep(300);
          outcomeSummary = `Scrolled instructions pane (scrollTop=${res?.scrollTop ?? 0})`;
          break;
        }

        case "key_combo_guest": {
          await this.cdp.attach(this.boundTabId);
          const keys = decision.keys.length > 0 ? decision.keys : ["Enter"];
          await this.cdp.pressKeyCombo(keys);
          await this.interruptibleSleep(450);
          outcomeSummary = `Pressed ${keys.join("+")}`;
          break;
        }

        case "type_guest": {
          if (!surface.detected) throw new Error("Virtual desktop surface not detected.");
          await this.cdp.attach(this.boundTabId);
          const pt = mapNormalizedGuestPointToCdpViewport(decision.norm_x ?? 0.45, decision.norm_y ?? 0.45, surface);
          await this.highlightIfEnabled(pt.x, pt.y, decision.target);
          await this.cdp.click(pt.x, pt.y);
          await this.interruptibleSleep(150);

          const textVal = decision.text ?? "";
          let usedNative = false;
          if (decision.native_type_button_selector) {
            const btnRes = await this.sendToTab<{ ok: boolean }>(this.boundTabId, {
              type: "EXECUTE_DOM_CLICK",
              selector: decision.native_type_button_selector,
            }).catch(() => ({ ok: false }));
            if (btnRes?.ok) {
              usedNative = true;
              const estMs = Math.min(15000, Math.max(850, textVal.length * 34));
              await this.interruptibleSleep(estMs);
              await this.waitForDesktopToStabilize(6000);
            }
          }
          if (!usedNative && textVal) {
            await this.cdp.typeText(textVal, 32);
          }
          if (decision.press_enter) {
            await this.interruptibleSleep(130);
            await this.cdp.pressKey("Enter");
            const settle = textVal.includes("\n") || textVal.length > 100 ? 1800 : 850;
            await this.interruptibleSleep(settle);
            await this.waitForDesktopToStabilize(5000);
          }
          outcomeSummary = usedNative ? "Typed via native Skillable button" : "Typed via CDP";
          break;
        }

        case "select_vm": {
          const vmTarget = decision.vm_name || decision.target;
          const res = await this.sendToTab<{ ok: boolean; error?: string }>(this.boundTabId, {
            type: "SELECT_VM",
            vmName: vmTarget,
          });
          if (!res?.ok) throw new Error(res?.error || `Failed to switch VM to ${vmTarget}`);
          await this.interruptibleSleep(1400);
          outcomeSummary = `Switched VM to ${vmTarget}`;
          break;
        }

        case "fill_instruction_input": {
          if (!decision.dom_selector || !decision.text) {
            throw new Error("Missing dom_selector or observed value for fill_instruction_input.");
          }
          const res = await this.sendToTab<{ ok: boolean; value?: string; error?: string }>(this.boundTabId, {
            type: "FILL_INSTRUCTION_INPUT",
            selector: decision.dom_selector,
            value: decision.text,
          });
          if (!res?.ok) throw new Error(res?.error || "Failed to fill instruction textbox.");
          outcomeSummary = `Filled textbox with '${decision.text}'`;
          break;
        }

        case "click_dom": {
          const res = await this.sendToTab<{ ok: boolean; error?: string }>(this.boundTabId, {
            type: "EXECUTE_DOM_CLICK",
            selector: decision.dom_selector || "",
            semanticTarget: decision.semantic_target ?? undefined,
          });
          if (!res?.ok) throw new Error(res?.error || `DOM click failed for ${decision.target}`);
          await this.interruptibleSleep(450);
          outcomeSummary = `Clicked DOM ${decision.semantic_target || decision.target}`;
          break;
        }

        case "click_verify": {
          const res = await this.sendToTab<{ ok: boolean; error?: string }>(this.boundTabId, {
            type: "CLICK_VERIFY_BUTTON",
          });
          if (!res?.ok) throw new Error(res?.error || "Verify button not found.");
          await this.interruptibleSleep(3500);
          const after = await this.refreshActiveLab(this.boundTabId);
          const cyw = after?.checkYourWork;
          if (cyw && cyw.total > 0) {
            ok = cyw.uncheckedLabels.length === 0;
            outcomeSummary = `Verify result: ${cyw.passed}/${cyw.total} passed` + (ok ? "" : ` (unmet: ${cyw.uncheckedLabels.join("; ")})`);
          } else {
            outcomeSummary = "Clicked Verify";
          }
          break;
        }

        case "navigate_next": {
          const beforeSig = lab.pageSignature;
          const res = await this.sendToTab<{ ok: boolean; error?: string }>(this.boundTabId, {
            type: "EXECUTE_DOM_CLICK",
            selector: decision.dom_selector || "[data-labpilot='next-page'], #nextPageBtn",
            semanticTarget: "next-page",
          });
          if (!res?.ok) throw new Error(res?.error || "Next button not found.");
          await this.interruptibleSleep(600);
          const after = await this.refreshActiveLab(this.boundTabId);
          ok = Boolean(after && (after.currentPage > lab.currentPage || after.pageSignature !== beforeSig));
          outcomeSummary = ok ? `Advanced to page ${after?.currentPage}` : "Page did not advance";
          break;
        }
      }
    } catch (err) {
      ok = false;
      outcomeSummary = redactSensitiveText(err instanceof Error ? err.message : String(err));
    }

    liveTask.status = ok ? "verified" : "failed";
    liveTask.observedEvidence = outcomeSummary;
    if (!ok) liveTask.errorInfo = outcomeSummary;

    this.agentHistory.push({
      action: decision.action,
      target: decision.target,
      input_value: decision.text ? redactSensitiveText(decision.text) : decision.vm_name,
      outcome: outcomeSummary,
      verified: ok,
    });
    if (this.agentHistory.length > 30) {
      this.agentHistory = this.agentHistory.slice(-30);
    }

    this.addLog(
      `AI ${decision.action}`,
      decision.target,
      ok ? "verified" : "warning",
      `${outcomeSummary} — ${decision.reasoning}`
    );
    this.persistCheckpoint();
    this.emitSnapshot();
    return true;
  }

  private async captureDesktopFrame(allowAttachForIframe = false): Promise<{
    dataUrl: string;
    width: number;
    height: number;
    isFullTab: boolean;
  } | null> {
    if (!this.boundTabId) return null;
    try {
      const canvasRes = await this.sendToTab<{
        ok: boolean;
        dataUrl?: string;
        width?: number;
        height?: number;
      }>(this.boundTabId, { type: "CAPTURE_DESKTOP_CANVAS" });
      if (canvasRes?.ok && canvasRes.dataUrl) {
        return {
          dataUrl: canvasRes.dataUrl,
          width: canvasRes.width ?? this.lab?.desktopSurface.intrinsicWidth ?? 1,
          height: canvasRes.height ?? this.lab?.desktopSurface.intrinsicHeight ?? 1,
          isFullTab: false,
        };
      }
    } catch {
      // Fall through to CDP full-tab screenshot
    }

    if (allowAttachForIframe && !this.cdp.isAttached && this.lab?.desktopSurface.detected) {
      try {
        await this.cdp.attach(this.boundTabId);
      } catch {
        // Unable to attach CDP
      }
    }

    if (this.cdp.isAttached) {
      try {
        const dataUrl = await this.cdp.captureScreenshotPng();
        const dpr = this.lab?.desktopSurface.devicePixelRatio || 1;
        return {
          dataUrl,
          width: Math.round((this.lab?.desktopSurface.viewportWidth ?? 1280) * dpr),
          height: Math.round((this.lab?.desktopSurface.viewportHeight ?? 800) * dpr),
          isFullTab: true,
        };
      } catch {
        return null;
      }
    }
    return null;
  }

  private async resolveLabTab(explicitTabId?: number): Promise<chrome.tabs.Tab | null> {
    if (typeof explicitTabId === "number") {
      try {
        return await chrome.tabs.get(explicitTabId);
      } catch {
        // Fall through
      }
    }
    const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
    return tabs[0] ?? null;
  }

  private async requestLabSnapshot(tabId: number): Promise<LabSnapshot | null> {
    try {
      const res = await this.sendToTab<{ ok: boolean; snapshot: LabSnapshot }>(tabId, {
        type: "GET_LAB_SNAPSHOT",
        tabId,
      });
      if (res?.ok) return res.snapshot;
    } catch {
      // Content script might not be injected yet (e.g. tab open before extension install); inject cleanly
      try {
        await chrome.scripting.executeScript({ target: { tabId }, files: ["content.js"] });
        const retry = await this.sendToTab<{ ok: boolean; snapshot: LabSnapshot }>(tabId, {
          type: "GET_LAB_SNAPSHOT",
          tabId,
        });
        if (retry?.ok) return retry.snapshot;
      } catch {
        return null;
      }
    }
    return null;
  }

  private sendToTab<T = unknown>(tabId: number, payload: unknown): Promise<T> {
    return new Promise((resolve, reject) => {
      chrome.tabs.sendMessage(tabId, payload, (response) => {
        if (chrome.runtime.lastError) {
          reject(new Error(chrome.runtime.lastError.message));
        } else {
          resolve(response as T);
        }
      });
    });
  }

  private safeTransition(next: EngineSnapshot["state"], reason: string): void {
    try {
      this.fsm.transition(next, reason);
    } catch {
      if (next === "STOPPED") {
        this.fsm.forceStop(reason);
      } else {
        this.fsm = new ExecutionStateMachine(next);
      }
    }
  }

  private addLog(
    action: string,
    target: string,
    verification: ActivityLogEntry["verification"],
    detail?: string
  ): void {
    this.logs.push({
      id: `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      timestamp: new Date().toISOString(),
      action: redactSensitiveText(action),
      target: redactSensitiveText(target),
      verification,
      detail: detail ? redactSensitiveText(detail) : undefined,
    });
    if (this.logs.length > 150) {
      this.logs = this.logs.slice(-150);
    }
  }

  private persistCheckpoint(): void {
    const checkpoint = {
      state: this.fsm.state,
      mode: this.mode,
      sessionId: this.sessionId,
      tasks: this.tasks,
      logs: this.logs.slice(-60),
      pagesProcessed: Array.from(this.pagesProcessed),
      updatedAt: new Date().toISOString(),
    };
    chrome.storage.local.set({ [CHECKPOINT_STORAGE_KEY]: checkpoint }).catch(() => {});
  }

  private emitSnapshot(): void {
    this.onSnapshotChanged?.(this.getSnapshot());
  }
}

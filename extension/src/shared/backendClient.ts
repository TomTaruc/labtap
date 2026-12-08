import type {
  AgentHistoryItem,
  AgentNextActionResponse,
  AiProviderConfig,
  BackendHealthStatus,
  BoundingBox,
} from "./types";

export class BackendClient {
  private baseUrl: string;
  private token: string;
  private activeControllers = new Set<AbortController>();

  constructor(baseUrl = "http://127.0.0.1:8765", token = "") {
    this.baseUrl = baseUrl.replace(/\/+$/, "");
    this.token = token;
  }

  configure(baseUrl: string, token: string): void {
    this.baseUrl = baseUrl.replace(/\/+$/, "");
    this.token = token;
  }

  cancelAllRequests(): void {
    for (const ctrl of this.activeControllers) {
      ctrl.abort();
    }
    this.activeControllers.clear();
  }

  private async request<T>(
    path: string,
    options: { method?: "GET" | "POST"; body?: unknown; timeoutMs?: number; requireAuth?: boolean } = {}
  ): Promise<T> {
    const { method = "GET", body, timeoutMs = 15000, requireAuth = true } = options;
    const ctrl = new AbortController();
    this.activeControllers.add(ctrl);
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);

    try {
      const headers: Record<string, string> = {
        "Content-Type": "application/json",
        "X-LabPilot-Extension-Version": "1.0.0",
      };
      if (requireAuth && this.token) {
        headers["Authorization"] = `Bearer ${this.token}`;
      }

      const resp = await fetch(`${this.baseUrl}${path}`, {
        method,
        headers,
        body: body !== undefined ? JSON.stringify(body) : undefined,
        signal: ctrl.signal,
      });

      if (!resp.ok) {
        const text = await resp.text().catch(() => "");
        throw new Error(`HTTP ${resp.status}: ${text || resp.statusText}`);
      }
      return (await resp.json()) as T;
    } finally {
      clearTimeout(timer);
      this.activeControllers.delete(ctrl);
    }
  }

  async checkHealth(): Promise<BackendHealthStatus> {
    const now = new Date().toISOString();
    try {
      const health = await this.request<{
        status: string;
        version: string;
        ocr_available: boolean;
        ocr_engine: string;
        opencv_available: boolean;
      }>("/health", { method: "GET", timeoutMs: 4000, requireAuth: false });

      let visionProvider = "local_deterministic";
      let authenticated = false;
      if (this.token) {
        try {
          const cap = await this.request<{ ai_provider?: { provider?: string } }>("/capabilities", {
            method: "GET",
            timeoutMs: 4000,
          });
          authenticated = true;
          if (cap.ai_provider?.provider) {
            visionProvider = cap.ai_provider.provider;
          }
        } catch {
          authenticated = false;
        }
      }

      return {
        connected: health.status === "ok",
        authenticated,
        url: this.baseUrl,
        version: health.version ?? null,
        ocrAvailable: Boolean(health.ocr_available),
        ocrEngine: health.ocr_engine ?? "unavailable",
        opencvAvailable: Boolean(health.opencv_available),
        visionProvider,
        lastCheckedAt: now,
        error: authenticated ? null : "Backend token missing or invalid — paste token from backend/.labpilot_token in Settings.",
      };
    } catch (err) {
      return {
        connected: false,
        url: this.baseUrl,
        version: null,
        ocrAvailable: false,
        ocrEngine: "unavailable",
        opencvAvailable: false,
        visionProvider: "offline",
        lastCheckedAt: now,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }

  async startSession(payload: {
    lab_title: string;
    tab_id: number | null;
    mode: string;
    current_page: number;
    total_pages: number;
    active_vm: string;
  }): Promise<{ session_id: string; state: string; active: boolean }> {
    return this.request("/session/start", { method: "POST", body: payload });
  }

  async pauseSession(reason?: string): Promise<unknown> {
    return this.request("/session/pause", { method: "POST", body: { reason } });
  }

  async resumeSession(reason?: string): Promise<unknown> {
    return this.request("/session/resume", { method: "POST", body: { reason } });
  }

  async stopSession(reason?: string): Promise<unknown> {
    return this.request("/session/stop", { method: "POST", body: { reason } });
  }

  async getSessionStatus(): Promise<unknown> {
    return this.request("/session/status", { method: "GET" });
  }

  async analyzeVision(payload: {
    image_base64: string;
    previous_image_base64?: string;
    target_query?: string;
    os_hint?: "windows" | "linux" | "unknown";
    run_ocr?: boolean;
  }): Promise<{
    image_width: number;
    image_height: number;
    is_black_screen: boolean;
    is_loading: boolean;
    is_login_screen: boolean;
    is_frozen: boolean;
    visual_change_ratio: number | null;
    screen_state: string;
    ocr_text: string;
    matched_target: { center_x: number; center_y: number; label: string; confidence: number } | null;
  }> {
    return this.request("/vision/analyze", { method: "POST", body: payload, timeoutMs: 25000 });
  }

  async extractOcr(imageBase64: string): Promise<{
    engine: string;
    full_text: string;
    items: Array<{ text: string; confidence: number; bbox: { x: number; y: number; width: number; height: number } }>;
  }> {
    return this.request("/ocr/extract", {
      method: "POST",
      body: { image_base64: imageBase64, redact_sensitive: true },
      timeoutMs: 25000,
    });
  }

  async verifyTask(payload: {
    task: Record<string, unknown>;
    before_image_base64?: string;
    after_image_base64?: string;
    dom_state?: Record<string, unknown>;
    observed_output?: string;
    expected_page_number?: number;
  }): Promise<{
    verified: boolean;
    confidence: number;
    reason: string;
    observed_evidence: string;
    visual_change_ratio: number | null;
    suggested_recovery: string | null;
  }> {
    return this.request("/tasks/verify", { method: "POST", body: payload, timeoutMs: 20000 });
  }

  async configureAiProvider(cfg: AiProviderConfig): Promise<unknown> {
    return this.request("/ai/configure", {
      method: "POST",
      body: {
        provider: cfg.provider,
        external_ai_enabled: cfg.externalAiEnabled,
        model: cfg.model,
        api_base: cfg.apiBase,
        api_key: cfg.apiKey,
        timeout_seconds: cfg.timeoutSeconds,
      },
    });
  }

  async testAiConnection(cfg: AiProviderConfig): Promise<{
    ok: boolean;
    provider: string;
    model: string;
    capabilities: string[];
    message: string;
    latency_ms: number;
  }> {
    return this.request("/ai/test-connection", {
      method: "POST",
      body: {
        provider: cfg.provider,
        external_ai_enabled: cfg.externalAiEnabled,
        model: cfg.model,
        api_base: cfg.apiBase,
        api_key: cfg.apiKey,
        timeout_seconds: cfg.timeoutSeconds,
      },
      timeoutMs: Math.max(5000, cfg.timeoutSeconds * 1000),
    });
  }

  async requestAgentNextAction(payload: {
    lab_title: string;
    page_number: number;
    total_pages: number;
    has_next_page: boolean;
    active_vm: string;
    available_vms: string[];
    instructions_text: string;
    code_blocks: Array<Record<string, unknown>>;
    text_inputs: Array<Record<string, unknown>>;
    check_your_work: Record<string, unknown>;
    screenshot_base64?: string | null;
    surface_crop?: BoundingBox | null;
    recent_history: AgentHistoryItem[];
  }): Promise<AgentNextActionResponse> {
    return this.request<AgentNextActionResponse>("/agent/next-action", {
      method: "POST",
      body: payload,
      timeoutMs: 120000,
    });
  }
}

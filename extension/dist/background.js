var ee = Object.defineProperty;
var te = (s, e, t) => e in s ? ee(s, e, { enumerable: !0, configurable: !0, writable: !0, value: t }) : s[e] = t;
var l = (s, e, t) => te(s, typeof e != "symbol" ? e + "" : e, t);
const ie = /* @__PURE__ */ new Set([
  "read",
  "click",
  "double_click",
  "right_click",
  "drag",
  "scroll",
  "type_text",
  "key_combo",
  "open_app",
  "change_setting",
  "run_command",
  "inspect_result",
  "select_vm",
  "login_vm",
  "click_dom",
  "verify_dom",
  "navigate_next",
  "navigate_prev",
  "check_task",
  "wait",
  "pause_for_user"
]), se = [
  /\bend\s+lab\b/i,
  /\bsubmit\s+(?:lab|assessment|final|exam|quiz)\b/i,
  /\breset\s+(?:machine|vm|virtual\s+machine|lab)\b/i,
  /\bformat\s+[a-z]:/i,
  /\brm\s+-rf\b/i,
  /\bdel\s+\/f\s+\/s\b/i,
  /\bshutdown\s+\/[sr]\b/i,
  /\bgrade\s+lab\b/i
], ne = [
  /\bchrome:\/\//i,
  /\baddress\s+bar\b/i,
  /\bhost\s+(?:os|desktop|machine|computer|explorer)\b/i,
  /\bother\s+tab\b/i,
  /\bgmail\b/i,
  /\bbrowser\s+passwords?\b/i
];
function ae(s, e) {
  const t = [], i = [];
  let n = !!s.requiresConfirmation;
  ie.has(s.action) || t.push(`Unsupported action type: '${String(s.action)}'`), (!s.target || s.target.trim().length === 0) && t.push("Action target must be non-empty."), typeof s.confidence != "number" || Number.isNaN(s.confidence) || s.confidence < 0 || s.confidence > 1 ? t.push("Confidence must be a number between 0 and 1.") : s.confidence < 0.5 && (i.push(`Low confidence (${Math.round(s.confidence * 100)}%); confirmation required.`), n = !0);
  const a = `${s.target} ${s.inputValue ?? ""} ${s.expectedResult} ${s.rationale}`;
  for (const o of ne)
    if (o.test(a)) {
      t.push("Action appears to target host OS or unauthorized browser surfaces outside the lab.");
      break;
    }
  for (const o of se)
    if (o.test(a)) {
      n = !0, i.push("Potentially irreversible or assessed submission action detected; explicit confirmation required.");
      break;
    }
  if (s.targetCoords && e && e.detected && !["click_dom", "verify_dom", "navigate_next", "navigate_prev", "select_vm", "check_task"].includes(s.action)) {
    const o = e.viewportRect.x + e.iframeOffsetX, r = e.viewportRect.y + e.iframeOffsetY, d = o + e.viewportRect.width, u = r + e.viewportRect.height, { x: g, y: b } = s.targetCoords;
    (g < o || g > d || b < r || b > u) && t.push(
      `Target coordinates (${g}, ${b}) fall outside virtual desktop bounds [${o},${r}..${d},${u}].`
    );
  }
  return {
    valid: t.length === 0,
    requiresConfirmation: n,
    errors: t,
    warnings: i
  };
}
class oe {
  constructor(e = "http://127.0.0.1:8765", t = "") {
    l(this, "baseUrl");
    l(this, "token");
    l(this, "activeControllers", /* @__PURE__ */ new Set());
    this.baseUrl = e.replace(/\/+$/, ""), this.token = t;
  }
  configure(e, t) {
    this.baseUrl = e.replace(/\/+$/, ""), this.token = t;
  }
  cancelAllRequests() {
    for (const e of this.activeControllers)
      e.abort();
    this.activeControllers.clear();
  }
  async request(e, t = {}) {
    const { method: i = "GET", body: n, timeoutMs: a = 15e3, requireAuth: o = !0 } = t, r = new AbortController();
    this.activeControllers.add(r);
    const d = setTimeout(() => r.abort(), a);
    try {
      const u = {
        "Content-Type": "application/json",
        "X-LabPilot-Extension-Version": "1.0.0"
      };
      o && this.token && (u.Authorization = `Bearer ${this.token}`);
      const g = await fetch(`${this.baseUrl}${e}`, {
        method: i,
        headers: u,
        body: n !== void 0 ? JSON.stringify(n) : void 0,
        signal: r.signal
      });
      if (!g.ok) {
        const b = await g.text().catch(() => "");
        throw new Error(`HTTP ${g.status}: ${b || g.statusText}`);
      }
      return await g.json();
    } finally {
      clearTimeout(d), this.activeControllers.delete(r);
    }
  }
  async checkHealth() {
    var t;
    const e = (/* @__PURE__ */ new Date()).toISOString();
    try {
      const i = await this.request("/health", { method: "GET", timeoutMs: 4e3, requireAuth: !1 });
      let n = "local_deterministic";
      if (this.token)
        try {
          const a = await this.request("/capabilities", {
            method: "GET",
            timeoutMs: 4e3
          });
          (t = a.ai_provider) != null && t.provider && (n = a.ai_provider.provider);
        } catch {
        }
      return {
        connected: i.status === "ok",
        url: this.baseUrl,
        version: i.version ?? null,
        ocrAvailable: !!i.ocr_available,
        ocrEngine: i.ocr_engine ?? "unavailable",
        opencvAvailable: !!i.opencv_available,
        visionProvider: n,
        lastCheckedAt: e,
        error: null
      };
    } catch (i) {
      return {
        connected: !1,
        url: this.baseUrl,
        version: null,
        ocrAvailable: !1,
        ocrEngine: "unavailable",
        opencvAvailable: !1,
        visionProvider: "offline",
        lastCheckedAt: e,
        error: i instanceof Error ? i.message : String(i)
      };
    }
  }
  async startSession(e) {
    return this.request("/session/start", { method: "POST", body: e });
  }
  async pauseSession(e) {
    return this.request("/session/pause", { method: "POST", body: { reason: e } });
  }
  async resumeSession(e) {
    return this.request("/session/resume", { method: "POST", body: { reason: e } });
  }
  async stopSession(e) {
    return this.request("/session/stop", { method: "POST", body: { reason: e } });
  }
  async getSessionStatus() {
    return this.request("/session/status", { method: "GET" });
  }
  async analyzeVision(e) {
    return this.request("/vision/analyze", { method: "POST", body: e, timeoutMs: 25e3 });
  }
  async extractOcr(e) {
    return this.request("/ocr/extract", {
      method: "POST",
      body: { image_base64: e, redact_sensitive: !0 },
      timeoutMs: 25e3
    });
  }
  async verifyTask(e) {
    return this.request("/tasks/verify", { method: "POST", body: e, timeoutMs: 2e4 });
  }
  async configureAiProvider(e) {
    return this.request("/ai/configure", {
      method: "POST",
      body: {
        provider: e.provider,
        external_ai_enabled: e.externalAiEnabled,
        model: e.model,
        api_base: e.apiBase,
        api_key: e.apiKey,
        timeout_seconds: e.timeoutSeconds
      }
    });
  }
  async testAiConnection(e) {
    return this.request("/ai/test-connection", {
      method: "POST",
      body: {
        provider: e.provider,
        external_ai_enabled: e.externalAiEnabled,
        model: e.model,
        api_base: e.apiBase,
        api_key: e.apiKey,
        timeout_seconds: e.timeoutSeconds
      },
      timeoutMs: Math.max(5e3, e.timeoutSeconds * 1e3)
    });
  }
}
function re(s, e, t, i, n = !1) {
  if (e <= 0 || t <= 0)
    throw new Error("Invalid screenshot dimensions for coordinate mapping.");
  if (n) {
    const b = i.viewportWidth > 0 ? i.viewportWidth / e : 1 / (i.devicePixelRatio || 1), A = i.viewportHeight > 0 ? i.viewportHeight / t : 1 / (i.devicePixelRatio || 1), c = s.x * b, h = s.y * A;
    return O({ x: c, y: h }, i);
  }
  const a = Math.max(0, Math.min(1, s.x / e)), o = Math.max(0, Math.min(1, s.y / t)), r = i.viewportRect.x + i.iframeOffsetX + i.letterbox.offsetX, d = i.viewportRect.y + i.iframeOffsetY + i.letterbox.offsetY, u = r + a * i.letterbox.contentWidth, g = d + o * i.letterbox.contentHeight;
  return O({ x: u, y: g }, i);
}
function M(s, e, t) {
  const i = Math.max(0, Math.min(1, s)), n = Math.max(0, Math.min(1, e)), a = t.viewportRect.x + t.iframeOffsetX + t.letterbox.offsetX, o = t.viewportRect.y + t.iframeOffsetY + t.letterbox.offsetY;
  return O(
    {
      x: a + i * t.letterbox.contentWidth,
      y: o + n * t.letterbox.contentHeight
    },
    t
  );
}
function O(s, e) {
  const t = e.viewportRect.x + e.iframeOffsetX + 1, i = e.viewportRect.y + e.iframeOffsetY + 1, n = e.viewportRect.x + e.iframeOffsetX + Math.max(1, e.viewportRect.width - 1), a = e.viewportRect.y + e.iframeOffsetY + Math.max(1, e.viewportRect.height - 1);
  return {
    x: Math.round(Math.max(t, Math.min(n, s.x)) * 100) / 100,
    y: Math.round(Math.max(i, Math.min(a, s.y)) * 100) / 100
  };
}
function ce(s, e) {
  if (!s || s.detected !== e.detected) return !0;
  const t = 2;
  return Math.abs(s.viewportRect.x - e.viewportRect.x) > t || Math.abs(s.viewportRect.y - e.viewportRect.y) > t || Math.abs(s.viewportRect.width - e.viewportRect.width) > t || Math.abs(s.viewportRect.height - e.viewportRect.height) > t || Math.abs(s.devicePixelRatio - e.devicePixelRatio) > 0.01 || Math.abs(s.browserZoom - e.browserZoom) > 0.01 || s.intrinsicWidth !== e.intrinsicWidth || s.intrinsicHeight !== e.intrinsicHeight;
}
const de = [
  "note:",
  "tip:",
  "info:",
  "background:",
  "overview:",
  "in this lab",
  "this lab introduces",
  "for more information"
], le = [
  "end lab",
  "submit lab",
  "submit assessment",
  "reset machine",
  "reset vm",
  "format ",
  "rm -rf",
  "del /f",
  "shutdown",
  "complete lab",
  "grade lab"
], he = [
  /\bsettings?\b.*\b(instructions?\s+pane|display|text[\s-]?size|color[\s-]?mode|theme|appearance|gear)\b/i,
  /\b(text[\s-]?size|color[\s-]?mode|font[\s-]?size|dark\s+mode|light\s+mode)\b.*\b(settings?|gear|instructions?\s+pane)\b/i,
  /\bchange\s+the\s+display\s+of\s+the\s+instructions\b/i,
  /\bclick\s+(?:the\s+)?settings\s+(?:gear|icon|button)\b/i
], ue = [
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
  "type the password"
], q = /(?:`([^`]+)`|"([^"]+)"|'([^']+)'|\b((?:ipconfig|ifconfig|ping|netstat|whoami|hostname|dir|ls|cd|cat|grep|pwd|mkdir|echo|chmod|chown|sudo|systemctl|Get-[A-Za-z0-9]+|Set-[A-Za-z0-9]+|New-[A-Za-z0-9]+|Test-[A-Za-z0-9]+)[^\n.;]*))/g, $ = /([A-Za-z]:\\[^\s,;\\"']+|\/(?:etc|var|home|opt|usr|tmp|root)\/[^\s,;\\"']+)/g;
function U(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
function pe(s) {
  const e = [
    ["powershell", "PowerShell"],
    ["command prompt", "Command Prompt"],
    ["cmd", "Command Prompt"],
    ["terminal", "Linux Terminal"],
    ["bash", "Linux Terminal"],
    ["file explorer", "File Explorer"],
    ["notepad", "Notepad"],
    ["windows settings", "Windows Settings"],
    ["control panel", "Control Panel"],
    ["server manager", "Server Manager"],
    ["start menu", "Start Menu"],
    ["settings", "Skillable Settings"],
    ["resources", "Skillable Resources"]
  ];
  for (const [t, i] of e)
    if (s.includes(t)) return i;
  return null;
}
function ge(s, e, t, i) {
  return i && !e.isCheckbox ? "read" : e.isCheckbox ? "check_task" : s.includes("next") && (s.includes("button") || s.includes("page") || s.includes("click next")) ? "navigate_next" : s.includes("previous") && (s.includes("button") || s.includes("page")) ? "navigate_prev" : t && (s.includes("settings") || s.includes("gear")) ? "click_dom" : (s.includes("log in") || s.includes("login") || s.includes("sign in")) && s.includes("password") ? "login_vm" : s.includes("switch to") || s.includes("select the") || s.includes("resources tab") ? "select_vm" : e.isCode || s.includes("run ") || s.includes("execute ") || s.includes("command") ? "run_command" : e.isTypeText || s.includes("type ") || s.includes("enter ") || s.includes("input ") ? "type_text" : s.includes("double-click") || s.includes("double click") ? "double_click" : s.includes("right-click") || s.includes("right click") ? "right_click" : s.includes("open ") || s.includes("launch ") || s.includes("start ") ? "open_app" : s.includes("verify") || s.includes("observe") || s.includes("record") || s.includes("confirm") ? "inspect_result" : s.includes("click") || s.includes("select") || s.includes("press") ? "click" : "read";
}
function me(s, e) {
  const t = [], i = /"([^"]{2,40})"|'([^']{2,40})'/g;
  let n;
  for (; (n = i.exec(s)) !== null; ) {
    const o = n[1] || n[2];
    o && !t.includes(o) && t.push(o);
  }
  const a = [
    ["settings gear", "Settings gear"],
    ["start button", "Windows Start button"],
    ["start menu", "Start Menu"],
    ["terminal", "Terminal"],
    ["powershell", "PowerShell"],
    ["command prompt", "Command Prompt"],
    ["file explorer", "File Explorer"],
    ["resources tab", "Resources tab"],
    ["next button", "Next button"],
    ["password", "Password field"]
  ];
  for (const [o, r] of a)
    e.includes(o) && !t.includes(r) && t.push(r);
  return t;
}
function fe(s) {
  const e = s.blocks.length > 0 ? [...s.blocks].sort((h, f) => h.order - f.order) : (s.rawText ?? "").split(/\r?\n/).map((h) => h.trim()).filter(Boolean).map((h, f) => ({
    tag: "p",
    text: h,
    isCode: !1,
    isTypeText: !1,
    isCheckbox: !1,
    checked: !1,
    order: f + 1
  })), t = e.map((h) => h.text).join(`
`), i = t.replace(
    /\b(?:without|do\s+not(?:\s+need\s+to)?|don't(?:\s+need\s+to)?|no\s+need\s+to|not\s+required\s+to)\s+[^.!?\n]*/gi,
    " "
  ), n = i.toLowerCase(), a = he.some((h) => h.test(t)), o = s.availableVms.map((h) => h.name), r = o.filter((h) => new RegExp(`\\b${U(h)}\\b`, "i").test(i)), d = ue.some((h) => n.includes(h)), u = (d || r.length > 0) && !(a && !d && r.length === 0), g = [];
  let b = 0;
  for (const h of e) {
    const f = h.text.trim();
    if (!f) continue;
    b += 1;
    const y = f.toLowerCase(), _ = ["h1", "h2", "h3", "h4"].includes(h.tag.toLowerCase()) || de.some((m) => y.startsWith(m)) || f.length < 4, R = [
      "optional",
      "if you wish",
      "if desired",
      "you may choose",
      "leave unchanged",
      "customize"
    ].some((m) => y.includes(m)), S = f.includes("?") || ["record the", "what is the", "enter the observed", "note the output", "answer:"].some(
      (m) => y.includes(m)
    ), j = S || ["verify", "observe", "confirm", "check that", "notice that"].some((m) => y.includes(m)), Q = le.some((m) => y.includes(m)), x = [], k = [];
    if (h.isCode || h.isTypeText)
      x.push(f), k.push(f);
    else {
      q.lastIndex = 0;
      let m;
      for (; (m = q.exec(f)) !== null; ) {
        const N = m[1] || m[2] || m[3] || m[4];
        N && (k.push(N), ["run", "execute", "type", "command", "terminal", "powershell", "prompt", "enter"].some(
          (J) => y.includes(J)
        ) && x.push(N));
      }
      for ($.lastIndex = 0; (m = $.exec(f)) !== null; )
        m[1] && !k.includes(m[1]) && k.push(m[1]);
    }
    let L = o.find((m) => new RegExp(`\\b${U(m)}\\b`, "i").test(f)) ?? null;
    !L && u && (L = r[0] ?? s.activeVm ?? null), g.push({
      stepIndex: b,
      originalInstruction: f,
      isOptional: R,
      isQuestion: S,
      requiresObservation: j,
      isExplanatoryOnly: _ && !h.isCheckbox,
      isDestructive: Q,
      targetVm: L,
      requiredApplication: pe(y),
      actionHint: ge(y, h, a, _),
      exactValues: k,
      commands: x,
      uiTargets: me(f, y),
      prerequisites: b > 1 ? [b - 1] : [],
      alreadyCompleted: h.checked,
      domSelector: h.selector
    });
  }
  const A = g.filter((h) => !h.isExplanatoryOnly).length, c = a && !u ? `Page ${s.pageNumber}/${s.totalPages}: Instructions pane display settings (no VM login required)` : `Page ${s.pageNumber}/${s.totalPages}: ${A} actionable instruction step(s)`;
  return {
    pageNumber: s.pageNumber,
    totalPages: s.totalPages,
    summary: c,
    involvesVmInteraction: u,
    involvesPaneSettings: a,
    requiredVms: r,
    steps: g
  };
}
const be = [
  [
    /\b(password|passwd|pwd|passcode|secret|api[_-]?key|token|bearer)\s*[:=]\s*(['"]?)([^\s'",;}{]+)\2/gi,
    "$1: [REDACTED]"
  ],
  [/(Pa\$\$w0rd[^\s]*|P@ssw0rd[^\s]*|Admin123[^\s]*|Passw0rd[^\s]*)/gi, "[REDACTED_CREDENTIAL]"],
  [/\bAIza[0-9A-Za-z\-_]{20,}\b/g, "[REDACTED_API_KEY]"],
  [/\blp_[0-9A-Za-z\-_]{20,}\b/g, "[REDACTED_LOCAL_TOKEN]"]
];
function v(s, e = []) {
  if (!s) return s;
  let t = s;
  for (const [i, n] of be)
    t = t.replace(i, n);
  for (const i of e)
    i && i.length >= 3 && (t = t.split(i).join("[REDACTED]"));
  return t;
}
const ye = {
  IDLE: ["CONNECTING", "ANALYZING", "STOPPED"],
  CONNECTING: ["ANALYZING", "WAITING", "PAUSED", "NEEDS_USER_INPUT", "FAILED", "STOPPED"],
  ANALYZING: ["PLANNING", "WAITING", "PAUSED", "NEEDS_USER_INPUT", "COMPLETED", "FAILED", "STOPPED"],
  PLANNING: ["EXECUTING", "NEEDS_USER_INPUT", "PAUSED", "COMPLETED", "FAILED", "STOPPED"],
  EXECUTING: ["WAITING", "VERIFYING", "RETRYING", "PAUSED", "NEEDS_USER_INPUT", "FAILED", "STOPPED"],
  WAITING: ["ANALYZING", "VERIFYING", "RETRYING", "PAUSED", "NEEDS_USER_INPUT", "FAILED", "STOPPED"],
  VERIFYING: ["ANALYZING", "PLANNING", "RETRYING", "COMPLETED", "PAUSED", "NEEDS_USER_INPUT", "FAILED", "STOPPED"],
  RETRYING: ["ANALYZING", "EXECUTING", "WAITING", "PAUSED", "NEEDS_USER_INPUT", "FAILED", "STOPPED"],
  PAUSED: ["CONNECTING", "ANALYZING", "PLANNING", "EXECUTING", "STOPPED", "IDLE"],
  NEEDS_USER_INPUT: ["ANALYZING", "PLANNING", "EXECUTING", "PAUSED", "STOPPED", "IDLE"],
  COMPLETED: ["IDLE", "ANALYZING", "STOPPED"],
  FAILED: ["IDLE", "CONNECTING", "ANALYZING", "RETRYING", "STOPPED"],
  STOPPED: ["IDLE", "CONNECTING", "ANALYZING"]
}, Z = {
  maxAttempts: 3,
  baseDelayMs: 600,
  maxDelayMs: 4e3
};
class D {
  constructor(e = "IDLE") {
    l(this, "_state");
    l(this, "_history", []);
    this._state = e;
  }
  get state() {
    return this._state;
  }
  get history() {
    return [...this._history];
  }
  canTransition(e) {
    return e === this._state ? !0 : ye[this._state].includes(e);
  }
  transition(e, t = "") {
    if (!this.canTransition(e))
      throw new Error(`Invalid state transition: ${this._state} -> ${e} (${t})`);
    const i = this._state;
    return this._state = e, this._history.push({
      from: i,
      to: e,
      reason: t,
      at: (/* @__PURE__ */ new Date()).toISOString()
    }), this._history.length > 100 && this._history.shift(), this._state;
  }
  forceStop(e = "Emergency stop") {
    const t = this._state;
    return this._state = "STOPPED", this._history.push({ from: t, to: "STOPPED", reason: e, at: (/* @__PURE__ */ new Date()).toISOString() }), this._state;
  }
}
function ve(s, e = Z) {
  const t = Math.max(1, s), i = e.baseDelayMs * Math.pow(2, t - 1);
  return Math.min(e.maxDelayMs, i);
}
function we(s, e = Z) {
  return s >= e.maxAttempts;
}
function Se(s) {
  var A;
  const { parsed: e, activeVm: t, availableVms: i, vmScreenState: n } = s, a = [], o = [], r = e.pageNumber;
  if (e.involvesPaneSettings && !e.involvesVmInteraction) {
    const c = `p${r}-open-settings`, h = `p${r}-verify-display-options`, f = `p${r}-close-settings`, y = `p${r}-next-page`;
    return a.push({
      taskId: c,
      instructionPage: r,
      originalInstruction: "Open the Settings dialog in the instructions pane.",
      targetVm: "instructions_pane",
      requiredApplication: "Skillable Instructions Pane",
      requiredAction: "click_dom",
      targetElement: "Settings gear button",
      expectedResult: "Settings dialog opens and display options become visible",
      verificationMethod: "dom_settings_dialog_open",
      dependencies: [],
      status: "pending",
      retryCount: 0,
      confidence: 0.98,
      requiresConfirmation: !1,
      isOptional: !1,
      domSelector: "[data-labpilot='settings-gear'], button[aria-label*='Settings' i], .settings-gear, #settingsBtn"
    }), a.push({
      taskId: h,
      instructionPage: r,
      originalInstruction: "Verify that text-size and color-mode options are visible; leave optional display settings unchanged.",
      targetVm: "instructions_pane",
      requiredApplication: "Skillable Instructions Pane",
      requiredAction: "verify_dom",
      targetElement: "Text size and color mode options",
      expectedResult: "Text size and color mode controls are visible and unchanged",
      verificationMethod: "dom_display_options_visible",
      dependencies: [c],
      status: "pending",
      retryCount: 0,
      confidence: 0.98,
      requiresConfirmation: !1,
      isOptional: !1
    }), a.push({
      taskId: f,
      instructionPage: r,
      originalInstruction: "Close the Settings dialog and verify the instructions pane is restored.",
      targetVm: "instructions_pane",
      requiredApplication: "Skillable Instructions Pane",
      requiredAction: "click_dom",
      targetElement: "Close Settings button",
      expectedResult: "Settings dialog is closed and instructions pane is restored",
      verificationMethod: "dom_settings_dialog_closed",
      dependencies: [h],
      status: "pending",
      retryCount: 0,
      confidence: 0.98,
      requiresConfirmation: !1,
      isOptional: !1,
      domSelector: "[data-labpilot='settings-close'], .settings-dialog button[aria-label*='Close' i], #closeSettingsBtn"
    }), r < e.totalPages && a.push({
      taskId: y,
      instructionPage: r,
      originalInstruction: `Click Next to proceed from page ${r} to page ${r + 1}.`,
      targetVm: "instructions_pane",
      requiredApplication: "Skillable Instructions Pane",
      requiredAction: "navigate_next",
      targetElement: "Next button",
      expectedResult: `Page number increases to ${r + 1}`,
      verificationMethod: "dom_page_incremented",
      dependencies: [f],
      status: "pending",
      retryCount: 0,
      confidence: 0.98,
      requiresConfirmation: !1,
      isOptional: !1,
      domSelector: "[data-labpilot='next-page'], button.next-page, #nextPageBtn"
    }), n === "login_screen" && o.push(
      "Administrator login screen is visible, but current instruction only targets the instructions pane; skipping VM login."
    ), {
      tasks: a,
      nextProposal: V(
        a[0],
        "Current instruction is about changing instructions pane display via Settings gear; VM login is not required."
      ),
      warnings: o
    };
  }
  let d = null, u = t || ((A = i[0]) == null ? void 0 : A.name) || "current_lab_vm", g = !1, b = !1;
  if (e.involvesVmInteraction && e.requiredVms.length > 0) {
    const c = e.requiredVms[0];
    if (c.toLowerCase() !== u.toLowerCase()) {
      const h = `p${r}-select-vm-${c}`;
      a.push({
        taskId: h,
        instructionPage: r,
        originalInstruction: `Switch active virtual machine to ${c}.`,
        targetVm: c,
        requiredApplication: "Skillable Resources Tab",
        requiredAction: "select_vm",
        targetElement: `VM ${c}`,
        inputValue: c,
        expectedResult: `Active virtual machine changes to ${c}`,
        verificationMethod: "dom_active_vm_matches",
        dependencies: [],
        status: "pending",
        retryCount: 0,
        confidence: 0.94,
        requiresConfirmation: !1,
        isOptional: !1
      }), d = h, u = c, g = !0;
    }
  }
  if (e.involvesVmInteraction && n === "login_screen") {
    const c = `p${r}-login-${u}`;
    a.push({
      taskId: c,
      instructionPage: r,
      originalInstruction: `Sign in to ${u} using lab-supplied credentials.`,
      targetVm: u,
      requiredApplication: "Guest OS Login Screen",
      requiredAction: "login_vm",
      targetElement: "Password field",
      expectedResult: "Guest desktop becomes visible after sign-in",
      verificationMethod: "vision_desktop_ready",
      dependencies: d ? [d] : [],
      status: "pending",
      retryCount: 0,
      confidence: 0.9,
      requiresConfirmation: !1,
      isOptional: !1
    }), d = c, b = !0;
  }
  for (const c of e.steps) {
    if (c.isExplanatoryOnly || c.alreadyCompleted || c.isOptional && !c.isQuestion || b && c.actionHint === "login_vm" || g && c.actionHint === "select_vm" && (!c.targetVm || c.targetVm.toLowerCase() === u.toLowerCase()))
      continue;
    const h = `p${r}-s${c.stepIndex}`, f = c.targetVm || (e.involvesVmInteraction ? u : "instructions_pane"), y = c.uiTargets[0] || c.requiredApplication || "active_window", _ = c.commands[0] ?? c.exactValues[0], R = c.isDestructive || c.isQuestion;
    let S = "vision_visual_and_ocr";
    c.actionHint === "navigate_next" ? S = "dom_page_incremented" : c.actionHint === "select_vm" ? S = "dom_active_vm_matches" : c.actionHint === "login_vm" ? S = "vision_desktop_ready" : c.actionHint === "check_task" && (S = "dom_checkbox_checked"), a.push({
      taskId: h,
      instructionPage: r,
      originalInstruction: c.originalInstruction,
      targetVm: f,
      requiredApplication: c.requiredApplication || (e.involvesVmInteraction ? "Guest OS" : "Instructions Pane"),
      requiredAction: c.actionHint,
      targetElement: y,
      inputValue: _,
      expectedResult: c.actionHint === "run_command" ? "Command executes and output is visible in terminal" : c.actionHint === "open_app" ? `${c.requiredApplication || "Application"} opens on guest desktop` : c.actionHint === "check_task" ? "Instruction checkbox is checked" : "Expected UI state is visible",
      verificationMethod: S,
      dependencies: d ? [d] : [],
      status: "pending",
      retryCount: 0,
      confidence: c.isQuestion ? 0.78 : 0.9,
      requiresConfirmation: R,
      isOptional: c.isOptional,
      domSelector: c.domSelector
    }), d = h;
  }
  return r < e.totalPages && !a.some((c) => c.requiredAction === "navigate_next") && a.push({
    taskId: `p${r}-next-page`,
    instructionPage: r,
    originalInstruction: `Click Next to proceed to page ${r + 1}.`,
    targetVm: "instructions_pane",
    requiredApplication: "Skillable Instructions Pane",
    requiredAction: "navigate_next",
    targetElement: "Next button",
    expectedResult: `Page number increases to ${r + 1}`,
    verificationMethod: "dom_page_incremented",
    dependencies: d ? [d] : [],
    status: "pending",
    retryCount: 0,
    confidence: 0.96,
    requiresConfirmation: !1,
    isOptional: !1,
    domSelector: "[data-labpilot='next-page'], button.next-page, #nextPageBtn"
  }), {
    tasks: a,
    nextProposal: a[0] ? V(a[0], "Next verified planned step on current instruction page.") : null,
    warnings: o
  };
}
function V(s, e) {
  return {
    action: s.requiredAction,
    target: s.targetElement,
    machine: s.targetVm,
    inputValue: s.inputValue,
    expectedResult: s.expectedResult,
    confidence: s.confidence,
    requiresConfirmation: s.requiresConfirmation,
    rationale: e
  };
}
const G = {
  Enter: { key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, text: "\r" },
  Tab: { key: "Tab", code: "Tab", windowsVirtualKeyCode: 9 },
  Escape: { key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 },
  Backspace: { key: "Backspace", code: "Backspace", windowsVirtualKeyCode: 8 },
  Delete: { key: "Delete", code: "Delete", windowsVirtualKeyCode: 46 },
  ArrowUp: { key: "ArrowUp", code: "ArrowUp", windowsVirtualKeyCode: 38 },
  ArrowDown: { key: "ArrowDown", code: "ArrowDown", windowsVirtualKeyCode: 40 },
  ArrowLeft: { key: "ArrowLeft", code: "ArrowLeft", windowsVirtualKeyCode: 37 },
  ArrowRight: { key: "ArrowRight", code: "ArrowRight", windowsVirtualKeyCode: 39 },
  Space: { key: " ", code: "Space", windowsVirtualKeyCode: 32, text: " " },
  Control: { key: "Control", code: "ControlLeft", windowsVirtualKeyCode: 17 },
  Alt: { key: "Alt", code: "AltLeft", windowsVirtualKeyCode: 18 },
  Shift: { key: "Shift", code: "ShiftLeft", windowsVirtualKeyCode: 16 },
  Meta: { key: "Meta", code: "MetaLeft", windowsVirtualKeyCode: 91 }
};
function E(s) {
  return new Promise((e) => setTimeout(e, s));
}
class Ee {
  constructor() {
    l(this, "attachedTabId", null);
    l(this, "heldKeys", []);
    l(this, "mousePressedAt", null);
    l(this, "aborted", !1);
  }
  get isAttached() {
    return this.attachedTabId !== null;
  }
  get tabId() {
    return this.attachedTabId;
  }
  resetAbort() {
    this.aborted = !1;
  }
  markDetached(e) {
    this.attachedTabId === e && (this.attachedTabId = null, this.heldKeys = [], this.mousePressedAt = null);
  }
  async attach(e) {
    this.attachedTabId !== e && (this.attachedTabId !== null && await this.detach(), await new Promise((t, i) => {
      chrome.debugger.attach({ tabId: e }, "1.3", () => {
        chrome.runtime.lastError ? i(new Error(chrome.runtime.lastError.message)) : (this.attachedTabId = e, this.aborted = !1, t());
      });
    }));
  }
  async detach() {
    if (this.attachedTabId === null) return;
    const e = this.attachedTabId;
    this.attachedTabId = null, this.heldKeys = [], this.mousePressedAt = null, await new Promise((t) => {
      chrome.debugger.detach({ tabId: e }, () => {
        chrome.runtime.lastError, t();
      });
    });
  }
  async emergencyReleaseAndDetach() {
    this.aborted = !0;
    const e = this.attachedTabId;
    if (e !== null)
      try {
        this.mousePressedAt && await this.sendRaw(e, "Input.dispatchMouseEvent", {
          type: "mouseReleased",
          x: this.mousePressedAt.x,
          y: this.mousePressedAt.y,
          button: this.mousePressedAt.button,
          clickCount: 1
        });
        for (const t of [...this.heldKeys].reverse())
          await this.sendRaw(e, "Input.dispatchKeyEvent", {
            type: "keyUp",
            key: t.key,
            code: t.code,
            windowsVirtualKeyCode: t.windowsVirtualKeyCode
          });
      } catch {
      }
    this.heldKeys = [], this.mousePressedAt = null, await this.detach();
  }
  async send(e, t = {}) {
    if (this.aborted)
      throw new Error("Input dispatch cancelled by emergency stop.");
    if (this.attachedTabId === null)
      throw new Error("CDP debugger is not attached to any laboratory tab.");
    return this.sendRaw(this.attachedTabId, e, t);
  }
  sendRaw(e, t, i) {
    return new Promise((n, a) => {
      chrome.debugger.sendCommand({ tabId: e }, t, i, (o) => {
        chrome.runtime.lastError ? a(new Error(chrome.runtime.lastError.message)) : n(o);
      });
    });
  }
  async moveMouse(e, t) {
    await this.send("Input.dispatchMouseEvent", {
      type: "mouseMoved",
      x: e,
      y: t,
      button: "none"
    });
  }
  async click(e, t, i = {}) {
    const n = i.button ?? "left", a = i.clickCount ?? 1;
    await this.moveMouse(e, t), await E(30);
    for (let o = 1; o <= a; o++)
      this.mousePressedAt = { x: e, y: t, button: n }, await this.send("Input.dispatchMouseEvent", {
        type: "mousePressed",
        x: e,
        y: t,
        button: n,
        clickCount: o
      }), await E(35), await this.send("Input.dispatchMouseEvent", {
        type: "mouseReleased",
        x: e,
        y: t,
        button: n,
        clickCount: o
      }), this.mousePressedAt = null, o < a && await E(55);
  }
  async drag(e, t, i, n, a = 10) {
    await this.moveMouse(e, t), this.mousePressedAt = { x: e, y: t, button: "left" }, await this.send("Input.dispatchMouseEvent", {
      type: "mousePressed",
      x: e,
      y: t,
      button: "left",
      clickCount: 1
    });
    for (let o = 1; o <= a; o++) {
      const r = e + (i - e) * o / a, d = t + (n - t) * o / a;
      await this.send("Input.dispatchMouseEvent", {
        type: "mouseMoved",
        x: r,
        y: d,
        button: "left",
        buttons: 1
      }), await E(20);
    }
    await this.send("Input.dispatchMouseEvent", {
      type: "mouseReleased",
      x: i,
      y: n,
      button: "left",
      clickCount: 1
    }), this.mousePressedAt = null;
  }
  async scroll(e, t, i, n) {
    await this.send("Input.dispatchMouseEvent", {
      type: "mouseWheel",
      x: e,
      y: t,
      deltaX: i,
      deltaY: n
    });
  }
  async pressKey(e) {
    const t = G[e] ?? this.charToKeySpec(e);
    this.heldKeys.push(t), await this.send("Input.dispatchKeyEvent", {
      type: "rawKeyDown",
      key: t.key,
      code: t.code,
      windowsVirtualKeyCode: t.windowsVirtualKeyCode,
      nativeVirtualKeyCode: t.windowsVirtualKeyCode
    }), t.text && await this.send("Input.dispatchKeyEvent", {
      type: "char",
      text: t.text,
      key: t.key,
      code: t.code,
      windowsVirtualKeyCode: t.windowsVirtualKeyCode
    }), await E(20), await this.send("Input.dispatchKeyEvent", {
      type: "keyUp",
      key: t.key,
      code: t.code,
      windowsVirtualKeyCode: t.windowsVirtualKeyCode,
      nativeVirtualKeyCode: t.windowsVirtualKeyCode
    }), this.heldKeys = this.heldKeys.filter((i) => i !== t);
  }
  async pressKeyCombo(e) {
    const t = e.map((n) => G[n] ?? this.charToKeySpec(n));
    let i = 0;
    for (const n of t)
      n.key === "Alt" && (i |= 1), n.key === "Control" && (i |= 2), n.key === "Meta" && (i |= 4), n.key === "Shift" && (i |= 8);
    for (const n of t)
      this.heldKeys.push(n), await this.send("Input.dispatchKeyEvent", {
        type: "rawKeyDown",
        key: n.key,
        code: n.code,
        windowsVirtualKeyCode: n.windowsVirtualKeyCode,
        modifiers: i
      }), await E(20);
    for (const n of [...t].reverse())
      await this.send("Input.dispatchKeyEvent", {
        type: "keyUp",
        key: n.key,
        code: n.code,
        windowsVirtualKeyCode: n.windowsVirtualKeyCode,
        modifiers: i
      }), this.heldKeys = this.heldKeys.filter((a) => a !== n), await E(15);
  }
  /**
   * Types text reliably into streamed remote desktops using character-by-character
   * keyDown/char/keyUp (avoiding clipboard paste issues in RDP/Hyper-V canvases).
   */
  async typeText(e, t = 28) {
    for (const i of e) {
      if (this.aborted)
        throw new Error("Text typing cancelled by emergency stop.");
      if (i === `
` || i === "\r") {
        await this.pressKey("Enter");
        continue;
      }
      const n = this.charToKeySpec(i), o = /[A-Z~!@#$%^&*()_+{}|:"<>?]/.test(i) ? 8 : 0;
      await this.send("Input.dispatchKeyEvent", {
        type: "rawKeyDown",
        key: i,
        code: n.code,
        windowsVirtualKeyCode: n.windowsVirtualKeyCode,
        modifiers: o
      }), await this.send("Input.dispatchKeyEvent", {
        type: "char",
        text: i,
        unmodifiedText: i,
        key: i,
        code: n.code,
        windowsVirtualKeyCode: n.windowsVirtualKeyCode,
        modifiers: o
      }), await this.send("Input.dispatchKeyEvent", {
        type: "keyUp",
        key: i,
        code: n.code,
        windowsVirtualKeyCode: n.windowsVirtualKeyCode,
        modifiers: o
      }), t > 0 && await E(t);
    }
  }
  async captureScreenshotPng() {
    if (this.attachedTabId !== null) {
      const e = await this.send("Page.captureScreenshot", { format: "png" });
      if (e != null && e.data)
        return `data:image/png;base64,${e.data}`;
    }
    throw new Error("Cannot capture CDP screenshot when debugger is not attached.");
  }
  charToKeySpec(e) {
    const t = e.toUpperCase(), i = t.charCodeAt(0);
    if (i >= 65 && i <= 90)
      return { key: e, code: `Key${t}`, windowsVirtualKeyCode: i, text: e };
    if (i >= 48 && i <= 57)
      return { key: e, code: `Digit${e}`, windowsVirtualKeyCode: i, text: e };
    const a = {
      " ": ["Space", 32],
      "-": ["Minus", 189],
      _: ["Minus", 189],
      "=": ["Equal", 187],
      "+": ["Equal", 187],
      ".": ["Period", 190],
      ">": ["Period", 190],
      ",": ["Comma", 188],
      "<": ["Comma", 188],
      "/": ["Slash", 191],
      "?": ["Slash", 191],
      "\\": ["Backslash", 220],
      "|": ["Backslash", 220],
      ";": ["Semicolon", 186],
      ":": ["Semicolon", 186],
      "'": ["Quote", 222],
      '"': ["Quote", 222],
      "[": ["BracketLeft", 219],
      "{": ["BracketLeft", 219],
      "]": ["BracketRight", 221],
      "}": ["BracketRight", 221],
      "`": ["Backquote", 192],
      "~": ["Backquote", 192],
      "!": ["Digit1", 49],
      "@": ["Digit2", 50],
      "#": ["Digit3", 51],
      $: ["Digit4", 52],
      "%": ["Digit5", 53],
      "^": ["Digit6", 54],
      "&": ["Digit7", 55],
      "*": ["Digit8", 56],
      "(": ["Digit9", 57],
      ")": ["Digit0", 48]
    }[e];
    return a ? { key: e, code: a[0], windowsVirtualKeyCode: a[1], text: e } : { key: e, code: "", windowsVirtualKeyCode: e.charCodeAt(0), text: e };
  }
}
const K = 2;
class Te {
  constructor() {
    l(this, "vms", /* @__PURE__ */ new Map());
  }
  syncFromResources(e, t) {
    for (const i of e) {
      const n = i.name.toLowerCase(), a = this.vms.get(n);
      this.vms.set(n, {
        ...i,
        isActive: i.name.toLowerCase() === t.toLowerCase() || i.isActive,
        loginState: (a == null ? void 0 : a.loginState) ?? i.loginState ?? "unknown",
        failedLoginAttempts: (a == null ? void 0 : a.failedLoginAttempts) ?? 0
      });
    }
  }
  getAll() {
    return Array.from(this.vms.values());
  }
  getVm(e) {
    return this.vms.get(e.toLowerCase());
  }
  updateLoginState(e, t) {
    const i = e.toLowerCase(), n = this.vms.get(i);
    n && (n.loginState = t, t === "logged_in" && (n.failedLoginAttempts = 0));
  }
  recordFailedLogin(e) {
    const t = e.toLowerCase(), i = this.vms.get(t);
    if (!i)
      return { lockedOut: !1, attempts: 1 };
    i.failedLoginAttempts = (i.failedLoginAttempts ?? 0) + 1;
    const n = i.failedLoginAttempts >= K;
    return n && (i.loginState = "locked"), { lockedOut: n, attempts: i.failedLoginAttempts };
  }
  canAttemptLogin(e) {
    const t = this.getVm(e);
    return t ? (t.failedLoginAttempts ?? 0) >= K ? {
      allowed: !1,
      reason: `Login halted for ${t.name} after ${t.failedLoginAttempts} failed attempts to prevent account lockout.`
    } : { allowed: !0 } : { allowed: !0 };
  }
}
const I = "labpilot_checkpoint_v1", P = "labpilot_settings_v1", T = {
  backendUrl: "http://127.0.0.1:8765",
  backendToken: "",
  calibrationHighlightEnabled: !0,
  maxRetriesPerTask: 3,
  lowTimeWarningMinutes: 10,
  aiConfig: {
    provider: "local_deterministic",
    externalAiEnabled: !1,
    model: "gemini-2.0-flash",
    apiBase: "https://generativelanguage.googleapis.com/v1beta",
    apiKey: "",
    timeoutSeconds: 20
  }
};
function w(s) {
  return new Promise((e) => setTimeout(e, s));
}
class Ae {
  constructor(e) {
    l(this, "fsm", new D("IDLE"));
    l(this, "mode", "ASSISTED_AUTOMATION");
    l(this, "settings", { ...T, aiConfig: { ...T.aiConfig } });
    l(this, "backend", new oe(T.backendUrl, T.backendToken));
    l(this, "cdp", new Ee());
    l(this, "vmManager", new Te());
    l(this, "sessionId", null);
    l(this, "boundTabId", null);
    l(this, "lab", null);
    l(this, "lastSurface", null);
    l(this, "tasks", []);
    l(this, "currentTaskId", null);
    l(this, "pendingProposal", null);
    l(this, "pendingApprovalReason", null);
    l(this, "screenState", "unknown");
    l(this, "lastError", null);
    l(this, "recommendedSolution", null);
    l(this, "calibrationStatus", "uncalibrated");
    l(this, "report", null);
    l(this, "logs", []);
    l(this, "pagesProcessed", /* @__PURE__ */ new Set());
    l(this, "backendHealth", {
      connected: !1,
      url: T.backendUrl,
      version: null,
      ocrAvailable: !1,
      ocrEngine: "unavailable",
      opencvAvailable: !1,
      visionProvider: "offline",
      lastCheckedAt: null,
      error: "Not checked yet"
    });
    l(this, "stopRequested", !1);
    l(this, "pauseRequested", !1);
    l(this, "loopRunning", !1);
    l(this, "approvalResolver", null);
    l(this, "onSnapshotChanged");
    this.onSnapshotChanged = e;
  }
  async hydrate() {
    try {
      const e = await chrome.storage.local.get([P, I]);
      if (e[P]) {
        const t = e[P];
        this.settings = {
          ...T,
          ...t,
          aiConfig: { ...T.aiConfig, ...t.aiConfig ?? {} }
        }, this.backend.configure(this.settings.backendUrl, this.settings.backendToken);
      }
      if (e[I]) {
        const t = e[I];
        t.mode && (this.mode = t.mode), Array.isArray(t.tasks) && (this.tasks = t.tasks), Array.isArray(t.logs) && (this.logs = t.logs.slice(-80)), Array.isArray(t.pagesProcessed) && (this.pagesProcessed = new Set(t.pagesProcessed)), t.sessionId && (this.sessionId = t.sessionId), t.state && ["ANALYZING", "PLANNING", "EXECUTING", "WAITING", "VERIFYING", "RETRYING"].includes(t.state) && (this.fsm = new D("PAUSED"), this.addLog("Service worker restored", "Session checkpoint", "info", "Resumed safely in PAUSED state after worker restart."));
      }
    } catch {
    }
    await this.checkBackendHealth(), this.emitSnapshot();
  }
  getSettings() {
    return { ...this.settings, aiConfig: { ...this.settings.aiConfig } };
  }
  async updateSettings(e) {
    return this.settings = {
      ...this.settings,
      ...e,
      aiConfig: {
        ...this.settings.aiConfig,
        ...e.aiConfig ?? {}
      }
    }, this.backend.configure(this.settings.backendUrl, this.settings.backendToken), await chrome.storage.local.set({ [P]: this.settings }).catch(() => {
    }), await this.checkBackendHealth(), this.backendHealth.connected && this.settings.backendToken && await this.backend.configureAiProvider(this.settings.aiConfig).catch(() => {
    }), this.emitSnapshot(), this.getSettings();
  }
  async testAiProviderConnection(e) {
    const t = e ?? this.settings.aiConfig;
    return this.backendHealth.connected ? this.backend.testAiConnection(t) : t.provider === "local_deterministic" ? {
      ok: !0,
      provider: "local_deterministic",
      model: "extension-local-deterministic",
      capabilities: ["deterministic_rules", "dom_inspection"],
      message: "Local extension deterministic engine ready (Python CV/OCR backend offline).",
      latency_ms: 1
    } : {
      ok: !1,
      provider: t.provider,
      model: t.model,
      capabilities: [],
      message: "Local backend is offline. Start the LabPilot backend before testing remote/local vision models.",
      latency_ms: 0
    };
  }
  setMode(e) {
    this.mode = e, this.addLog("Mode changed", e, "info"), this.persistCheckpoint(), this.emitSnapshot();
  }
  getSnapshot() {
    return {
      state: this.fsm.state,
      mode: this.mode,
      sessionId: this.sessionId,
      sessionActive: this.sessionId !== null && !["IDLE", "STOPPED", "COMPLETED", "FAILED"].includes(this.fsm.state),
      debuggerAttached: this.cdp.isAttached,
      boundTabId: this.boundTabId,
      lab: this.lab,
      tasks: this.tasks.map((e) => ({ ...e })),
      currentTaskId: this.currentTaskId,
      pendingProposal: this.pendingProposal ? { ...this.pendingProposal } : null,
      pendingApprovalReason: this.pendingApprovalReason,
      screenState: this.screenState,
      backend: { ...this.backendHealth },
      logs: [...this.logs],
      lastError: this.lastError,
      recommendedSolution: this.recommendedSolution,
      calibrationStatus: this.calibrationStatus,
      report: this.report,
      updatedAt: (/* @__PURE__ */ new Date()).toISOString()
    };
  }
  handleDebuggerDetached(e, t) {
    this.cdp.markDetached(e), this.boundTabId === e && this.loopRunning && (this.pauseRequested = !0, this.lastError = `Chrome debugger detached (${t}).`, this.recommendedSolution = "Click Resume to re-attach debugger to the laboratory tab, or continue manually.", this.safeTransition("PAUSED", "Debugger detached"), this.addLog("Debugger detached", `Tab ${e}`, "warning", t), this.emitSnapshot());
  }
  handleLayoutChanged(e) {
    ce(this.lastSurface, e) && (this.lastSurface = e, this.lab && (this.lab = { ...this.lab, desktopSurface: e }), this.calibrationStatus = e.detected ? "calibrated" : "stale", this.addLog(
      "Desktop recalibrated",
      `${e.renderType} ${Math.round(e.viewportRect.width)}x${Math.round(e.viewportRect.height)}`,
      "info",
      `DPR=${e.devicePixelRatio}, Zoom=${e.browserZoom}`
    ), this.emitSnapshot());
  }
  async checkBackendHealth() {
    return this.backendHealth = await this.backend.checkHealth(), this.emitSnapshot(), this.backendHealth;
  }
  async refreshActiveLab(e) {
    const t = await this.resolveLabTab(e);
    if (!(t != null && t.id))
      return this.lab = null, this.emitSnapshot(), null;
    const i = await this.requestLabSnapshot(t.id);
    return i && (this.boundTabId = t.id, this.lab = i, i.desktopSurface.detected ? (this.lastSurface = i.desktopSurface, this.calibrationStatus = "calibrated") : this.calibrationStatus = "uncalibrated", this.vmManager.syncFromResources(i.availableVms, i.activeVm), i.remainingMinutes !== null && i.remainingMinutes <= this.settings.lowTimeWarningMinutes && this.addLog(
      "Low remaining time",
      i.remainingTime,
      "warning",
      `Only ${i.remainingMinutes} minutes remaining in laboratory session.`
    )), this.emitSnapshot(), i;
  }
  async recalibrateDesktop(e) {
    const t = await this.refreshActiveLab(e);
    if (!t || !this.boundTabId) return null;
    const i = t.desktopSurface;
    if (this.lastSurface = i, this.calibrationStatus = i.detected ? "calibrated" : "uncalibrated", i.detected && this.settings.calibrationHighlightEnabled) {
      const n = M(0.5, 0.5, i);
      await this.sendToTab(this.boundTabId, {
        type: "HIGHLIGHT_TARGET",
        x: n.x,
        y: n.y,
        label: `Calibrated (${i.intrinsicWidth}x${i.intrinsicHeight})`,
        durationMs: 1800
      }).catch(() => {
      });
    }
    return this.addLog(
      "Recalibrate desktop",
      i.detected ? `${i.renderType} surface` : "No virtual desktop found",
      i.detected ? "verified" : "warning"
    ), this.emitSnapshot(), i;
  }
  async start(e, t) {
    if (e && (this.mode = e), this.loopRunning) return this.getSnapshot();
    this.stopRequested = !1, this.pauseRequested = !1, this.lastError = null, this.recommendedSolution = null, this.cdp.resetAbort(), this.safeTransition("CONNECTING", "Starting automation"), this.emitSnapshot();
    const i = await this.refreshActiveLab(t);
    if (!i || !i.supported || !this.boundTabId)
      return this.lastError = "No supported Cengage / Skillable laboratory tab detected.", this.recommendedSolution = "Open an authorized labclient.labondemand.com or simulator tab and click Start again.", this.safeTransition("FAILED", "Unsupported tab"), this.addLog("Start failed", "Active tab", "failed", this.lastError), this.emitSnapshot(), this.getSnapshot();
    if (i.connectionStatus === "ended")
      return this.lastError = "Laboratory session has already ended.", this.safeTransition("STOPPED", "Lab ended"), this.emitSnapshot(), this.getSnapshot();
    if (await this.checkBackendHealth(), this.backendHealth.connected && this.settings.backendToken)
      try {
        const n = await this.backend.startSession({
          lab_title: i.labTitle,
          tab_id: this.boundTabId,
          mode: this.mode,
          current_page: i.currentPage,
          total_pages: i.totalPages,
          active_vm: i.activeVm
        });
        this.sessionId = n.session_id;
      } catch (n) {
        this.sessionId = `local_${Date.now()}`, this.addLog("Backend session fallback", "Local engine", "warning", v(String(n)));
      }
    else
      this.sessionId = `local_${Date.now()}`;
    return this.addLog(
      "Automation started",
      `${i.labTitle} (Page ${i.currentPage}/${i.totalPages})`,
      "info",
      `Mode=${this.mode}`
    ), this.persistCheckpoint(), this.emitSnapshot(), this.mode === "OBSERVATION_REVIEW" ? (await this.analyzeAndPlanCurrentPage(), this.safeTransition("PAUSED", "Observation and review ready"), this.emitSnapshot(), this.getSnapshot()) : (this.runAutomationLoop(), this.getSnapshot());
  }
  async pause(e = "Paused by user") {
    return this.pauseRequested = !0, this.approvalResolver && (this.approvalResolver(!1), this.approvalResolver = null), this.safeTransition("PAUSED", e), this.backendHealth.connected && this.settings.backendToken && await this.backend.pauseSession(e).catch(() => {
    }), this.addLog("Paused", "Execution", "info", e), this.persistCheckpoint(), this.emitSnapshot(), this.getSnapshot();
  }
  async resume() {
    return this.boundTabId ? (this.stopRequested = !1, this.pauseRequested = !1, this.lastError = null, this.recommendedSolution = null, this.cdp.resetAbort(), this.backendHealth.connected && this.settings.backendToken && await this.backend.resumeSession("Resumed by user").catch(() => {
    }), this.addLog("Resumed", "Execution", "info"), this.loopRunning || this.runAutomationLoop(), this.emitSnapshot(), this.getSnapshot()) : this.start(this.mode);
  }
  async stop(e = "Stopped by user", t = !1) {
    return this.stopRequested = !0, this.pauseRequested = !1, this.pendingProposal = null, this.pendingApprovalReason = null, this.approvalResolver && (this.approvalResolver(!1), this.approvalResolver = null), this.backend.cancelAllRequests(), await this.cdp.emergencyReleaseAndDetach(), this.boundTabId && await this.sendToTab(this.boundTabId, { type: "CLEAR_HIGHLIGHT" }).catch(() => {
    }), this.fsm.forceStop(e), this.backendHealth.connected && this.settings.backendToken && await this.backend.stopSession(e).catch(() => {
    }), this.addLog(
      t ? "EMERGENCY STOP" : "Stopped",
      "All active control sessions",
      t ? "warning" : "info",
      e
    ), this.generateReport(), this.persistCheckpoint(), this.emitSnapshot(), this.getSnapshot();
  }
  async returnControlToUser() {
    return await this.cdp.emergencyReleaseAndDetach(), this.boundTabId && await this.sendToTab(this.boundTabId, { type: "CLEAR_HIGHLIGHT" }).catch(() => {
    }), this.pauseRequested = !0, this.safeTransition("PAUSED", "Control returned to user"), this.addLog("Returned control", "User", "info", "Debugger detached and overlays cleared."), this.emitSnapshot(), this.getSnapshot();
  }
  async executeSingleStep(e) {
    if (this.mode === "OBSERVATION_REVIEW")
      return await this.reanalyzeScreen(e), this.getSnapshot();
    this.stopRequested = !1, this.pauseRequested = !1, this.cdp.resetAbort(), (!this.lab || this.tasks.every((i) => i.status === "verified" || i.status === "skipped")) && (await this.refreshActiveLab(e), await this.analyzeAndPlanCurrentPage());
    const t = this.tasks.find((i) => i.status === "pending" || i.status === "failed");
    return t ? (await this.executeAndVerifyTask(t, !0), this.fsm.state !== "STOPPED" && this.fsm.state !== "FAILED" && this.safeTransition("PAUSED", "Single step completed"), this.persistCheckpoint(), this.emitSnapshot(), this.getSnapshot()) : (this.addLog("Next Step", "No pending tasks", "info"), this.emitSnapshot(), this.getSnapshot());
  }
  async retryFailedStep() {
    const e = this.tasks.find((t) => t.status === "failed" || t.status === "needs_review");
    return e ? (e.status = "pending", e.retryCount = 0, e.errorInfo = void 0, this.lastError = null, this.recommendedSolution = null, await this.executeAndVerifyTask(e, !0), this.persistCheckpoint(), this.emitSnapshot(), this.getSnapshot()) : (this.addLog("Retry", "No failed task to retry", "info"), this.emitSnapshot(), this.getSnapshot());
  }
  async reanalyzeScreen(e) {
    return await this.refreshActiveLab(e), await this.analyzeAndPlanCurrentPage(), this.emitSnapshot(), this.getSnapshot();
  }
  approvePendingAction(e) {
    if (this.approvalResolver) {
      const t = this.approvalResolver;
      this.approvalResolver = null, this.pendingApprovalReason = null, t(e);
    }
  }
  generateReport() {
    var a;
    const e = this.tasks.filter((o) => o.status === "verified").length, t = this.tasks.filter((o) => o.status === "failed").length, i = this.tasks.filter((o) => o.status === "needs_review").length, n = this.tasks.filter((o) => o.status === "pending" || o.status === "in_progress").length;
    return this.report = {
      generatedAt: (/* @__PURE__ */ new Date()).toISOString(),
      labTitle: ((a = this.lab) == null ? void 0 : a.labTitle) ?? "Unknown Laboratory",
      pagesProcessed: Array.from(this.pagesProcessed).sort((o, r) => o - r),
      verifiedCount: e,
      failedCount: t,
      needsReviewCount: i,
      remainingCount: n,
      tasks: this.tasks.map((o) => ({
        taskId: o.taskId,
        page: o.instructionPage,
        instruction: v(o.originalInstruction),
        status: o.status,
        evidence: o.observedEvidence ? v(o.observedEvidence) : void 0,
        error: o.errorInfo ? v(o.errorInfo) : void 0
      }))
    }, this.emitSnapshot(), this.report;
  }
  async runAutomationLoop() {
    if (!this.loopRunning) {
      this.loopRunning = !0;
      try {
        for (; !this.stopRequested && !this.pauseRequested; ) {
          const e = await this.refreshActiveLab(this.boundTabId ?? void 0);
          if (!e || !e.supported) {
            this.lastError = "Lost connection to laboratory tab.", this.safeTransition("PAUSED", "Lab tab unavailable");
            break;
          }
          if (e.connectionStatus === "ended") {
            this.safeTransition("COMPLETED", "Lab ended"), this.generateReport();
            break;
          }
          if (e.connectionStatus === "loading" || e.connectionStatus === "disconnected") {
            this.safeTransition("WAITING", `Lab is ${e.connectionStatus}`), this.emitSnapshot(), await w(1500);
            continue;
          }
          this.tasks.filter((a) => a.instructionPage === e.currentPage).length === 0 && await this.analyzeAndPlanCurrentPage();
          const i = this.tasks.find(
            (a) => a.instructionPage === e.currentPage && a.status === "pending"
          );
          if (!i) {
            if (e.currentPage >= e.totalPages) {
              this.safeTransition("COMPLETED", "All authorized pages completed"), this.addLog("Completed", `${e.labTitle}`, "verified", "All planned pages verified."), this.generateReport();
              break;
            }
            this.safeTransition("PAUSED", "Page tasks complete; awaiting next page");
            break;
          }
          if (!await this.executeAndVerifyTask(i, !1) || this.stopRequested || this.pauseRequested)
            break;
          await w(250);
        }
      } catch (e) {
        if (!this.stopRequested) {
          const t = v(e instanceof Error ? e.message : String(e));
          this.lastError = t, this.recommendedSolution = "Inspect activity log, click Recalibrate Desktop, and Retry Failed Step.", this.safeTransition("FAILED", t), this.addLog("Execution error", "Engine loop", "failed", t);
        }
      } finally {
        this.loopRunning = !1, this.persistCheckpoint(), this.emitSnapshot();
      }
    }
  }
  async analyzeAndPlanCurrentPage() {
    var a;
    if (!this.lab || !this.boundTabId) return;
    this.safeTransition("ANALYZING", `Analyzing page ${this.lab.currentPage}`), this.emitSnapshot();
    const e = await this.captureDesktopFrame();
    if (e && this.backendHealth.connected && this.settings.backendToken)
      try {
        const o = await this.backend.analyzeVision({
          image_base64: e.dataUrl,
          os_hint: ((a = this.lab.availableVms.find((r) => {
            var d;
            return r.name === ((d = this.lab) == null ? void 0 : d.activeVm);
          })) == null ? void 0 : a.osType) ?? "unknown",
          run_ocr: !0
        });
        this.screenState = o.screen_state, o.is_login_screen ? this.vmManager.updateLoginState(this.lab.activeVm, "login_screen") : (o.screen_state === "desktop_ready" || o.screen_state === "terminal_active") && this.vmManager.updateLoginState(this.lab.activeVm, "logged_in");
      } catch {
      }
    this.safeTransition("PLANNING", `Planning page ${this.lab.currentPage}`);
    const t = fe({
      pageNumber: this.lab.currentPage,
      totalPages: this.lab.totalPages,
      blocks: this.lab.instructionBlocks,
      rawText: this.lab.instructionText,
      availableVms: this.lab.availableVms,
      activeVm: this.lab.activeVm
    }), i = Se({
      parsed: t,
      activeVm: this.lab.activeVm,
      availableVms: this.lab.availableVms,
      vmScreenState: this.screenState
    }), n = this.tasks.filter((o) => o.instructionPage !== this.lab.currentPage);
    this.tasks = [...n, ...i.tasks], this.pagesProcessed.add(this.lab.currentPage), this.pendingProposal = i.nextProposal;
    for (const o of i.warnings)
      this.addLog("Planner notice", `Page ${this.lab.currentPage}`, "info", o);
    this.addLog(
      "Planned page",
      `Page ${this.lab.currentPage}/${this.lab.totalPages}`,
      "info",
      `${i.tasks.length} task(s): ${t.summary}`
    ), this.persistCheckpoint(), this.emitSnapshot();
  }
  async executeAndVerifyTask(e, t) {
    if (!this.boundTabId || !this.lab) return !1;
    this.currentTaskId = e.taskId, e.status = "in_progress";
    const i = V(e, e.originalInstruction), n = ae(i, this.lab.desktopSurface);
    if (!n.valid)
      return e.status = "failed", e.errorInfo = n.errors.join("; "), this.lastError = e.errorInfo, this.safeTransition("NEEDS_USER_INPUT", "Action blocked by safety validator"), this.addLog("Blocked unsafe action", e.targetElement, "failed", e.errorInfo), !1;
    if (!t && (this.mode === "ASSISTED_AUTOMATION" || n.requiresConfirmation || e.requiresConfirmation)) {
      this.pendingProposal = i, this.pendingApprovalReason = n.requiresConfirmation ? "Confirmation required for sensitive/graded/destructive action." : "Assisted mode: approve proposed action to execute.", this.safeTransition("NEEDS_USER_INPUT", "Awaiting user approval"), this.emitSnapshot();
      const r = await new Promise((d) => {
        this.approvalResolver = d;
      });
      if (this.pendingProposal = null, this.pendingApprovalReason = null, !r || this.stopRequested)
        return e.status = "pending", this.stopRequested || this.safeTransition("PAUSED", "Action not approved"), !1;
    }
    const o = Math.max(1, this.settings.maxRetriesPerTask);
    for (; e.retryCount < o && !this.stopRequested && !this.pauseRequested; ) {
      this.safeTransition("EXECUTING", e.targetElement), this.emitSnapshot();
      const r = await this.captureDesktopFrame(), d = this.lab.currentPage;
      try {
        await this.performTaskAction(e, r);
      } catch (g) {
        e.errorInfo = v(g instanceof Error ? g.message : String(g));
      }
      if (this.stopRequested) return !1;
      this.safeTransition("WAITING", "Waiting for expected result"), this.emitSnapshot(), await w(320), this.safeTransition("VERIFYING", e.verificationMethod), this.emitSnapshot();
      const u = await this.verifyTaskOutcome(e, r, d);
      if (u.ok)
        return e.status = "verified", e.errorInfo = void 0, e.observedEvidence = u.evidence, this.addLog(e.requiredAction, e.targetElement, "verified", u.evidence), !0;
      if (e.retryCount += 1, e.errorInfo = u.reason, this.addLog(
        `Retry ${e.retryCount}/${o}`,
        e.targetElement,
        "warning",
        u.reason
      ), we(e.retryCount, { maxAttempts: o }))
        return e.status = "failed", this.lastError = `Failed after ${e.retryCount} attempts: ${u.reason}`, this.recommendedSolution = u.suggestedRecovery || "Verify the guest VM state manually, recalibrate desktop, and click Retry Failed Step.", this.safeTransition("NEEDS_USER_INPUT", "Max retries reached"), this.addLog(e.requiredAction, e.targetElement, "failed", this.lastError), !1;
      this.safeTransition("RETRYING", `Backoff retry #${e.retryCount}`), this.emitSnapshot(), await w(ve(e.retryCount));
    }
    return !1;
  }
  async performTaskAction(e, t) {
    var a, o;
    if (!this.boundTabId || !this.lab) throw new Error("No bound lab tab.");
    if (e.requiredAction === "click_dom" || e.requiredAction === "navigate_next" || e.requiredAction === "navigate_prev") {
      const r = e.domSelector || (e.requiredAction === "navigate_next" ? "[data-labpilot='next-page'], #nextPageBtn, button.next-page" : "[data-labpilot='prev-page'], #prevPageBtn, button.prev-page"), d = await this.sendToTab(this.boundTabId, {
        type: "EXECUTE_DOM_CLICK",
        selector: r
      });
      if (!(d != null && d.ok)) throw new Error((d == null ? void 0 : d.error) || `DOM click failed for ${e.targetElement}`);
      return;
    }
    if (e.requiredAction === "verify_dom" || e.requiredAction === "read" || e.requiredAction === "inspect_result") {
      await this.refreshActiveLab(this.boundTabId);
      return;
    }
    if (e.requiredAction === "select_vm") {
      const r = await this.sendToTab(this.boundTabId, {
        type: "SELECT_VM",
        vmName: e.inputValue || e.targetVm
      });
      if (!(r != null && r.ok)) throw new Error((r == null ? void 0 : r.error) || `Unable to select VM ${e.targetVm}`);
      return;
    }
    if (e.requiredAction === "check_task") {
      const r = await this.sendToTab(this.boundTabId, {
        type: "CHECK_INSTRUCTION_BOX",
        selector: e.domSelector,
        textHint: e.originalInstruction
      });
      if (!(r != null && r.ok)) throw new Error((r == null ? void 0 : r.error) || "Unable to check instruction box");
      return;
    }
    const i = this.lab.desktopSurface;
    if (!i.detected)
      throw new Error("Virtual desktop surface not detected. Click Recalibrate Desktop.");
    if (await this.cdp.attach(this.boundTabId), e.requiredAction === "login_vm") {
      const r = this.vmManager.canAttemptLogin(e.targetVm);
      if (!r.allowed)
        throw new Error(r.reason);
      const d = await this.resolveGuestTargetCoords("Password field", i, t, { normX: 0.5, normY: 0.56 });
      await this.highlightIfEnabled(d.x, d.y, "Password field"), await this.cdp.click(d.x, d.y), await w(120);
      const u = await this.sendToTab(this.boundTabId, {
        type: "GET_TRANSIENT_CREDENTIAL",
        vmName: e.targetVm
      });
      if ((a = u == null ? void 0 : u.credential) != null && a.hasTypeTextControl) {
        await this.sendToTab(this.boundTabId, { type: "CLICK_TYPE_PASSWORD", vmName: e.targetVm }), await w(180), await this.cdp.pressKey("Enter");
        return;
      }
      if (!((o = u == null ? void 0 : u.credential) != null && o.password))
        throw new Error("No lab-supplied password found in Resources tab. LabPilot never invents passwords.");
      await this.cdp.typeText(u.credential.password, 25), await w(80), await this.cdp.pressKey("Enter");
      return;
    }
    if (e.requiredAction === "open_app") {
      const r = await this.resolveGuestTargetCoords(e.targetElement, i, t, { normX: 0.08, normY: 0.25 });
      await this.highlightIfEnabled(r.x, r.y, e.targetElement), await this.cdp.click(r.x, r.y, { clickCount: 2 });
      return;
    }
    if (e.requiredAction === "run_command" || e.requiredAction === "type_text") {
      const r = await this.resolveGuestTargetCoords(e.targetElement, i, t, { normX: 0.5, normY: 0.5 });
      await this.highlightIfEnabled(r.x, r.y, e.targetElement), await this.cdp.click(r.x, r.y), await w(100);
      const d = e.inputValue || "";
      d && (await this.cdp.typeText(d, 22), e.requiredAction === "run_command" && (await w(60), await this.cdp.pressKey("Enter")));
      return;
    }
    if (e.requiredAction === "key_combo" && e.inputValue) {
      const r = e.inputValue.split("+").map((d) => d.trim());
      await this.cdp.pressKeyCombo(r);
      return;
    }
    const n = await this.resolveGuestTargetCoords(e.targetElement, i, t, { normX: 0.5, normY: 0.5 });
    await this.highlightIfEnabled(n.x, n.y, e.targetElement), e.requiredAction === "double_click" ? await this.cdp.click(n.x, n.y, { clickCount: 2 }) : e.requiredAction === "right_click" ? await this.cdp.click(n.x, n.y, { button: "right" }) : await this.cdp.click(n.x, n.y);
  }
  async verifyTaskOutcome(e, t, i) {
    if (!this.boundTabId) return { ok: !1, reason: "No bound tab", evidence: "" };
    const n = await this.refreshActiveLab(this.boundTabId);
    if (!n) return { ok: !1, reason: "Could not read updated lab state", evidence: "" };
    switch (e.verificationMethod) {
      case "dom_settings_dialog_open":
        return {
          ok: n.settingsDialogOpen,
          reason: n.settingsDialogOpen ? "Settings dialog opened" : "Settings dialog did not open",
          evidence: `settingsDialogOpen=${n.settingsDialogOpen}`,
          suggestedRecovery: "Click the Settings gear icon in the instructions pane."
        };
      case "dom_display_options_visible": {
        const a = n.hasTextSizeOption && n.hasColorModeOption;
        return {
          ok: a,
          reason: a ? "Verified text-size and color-mode options visible (left unchanged)" : "Display options not both visible in Settings dialog",
          evidence: `hasTextSizeOption=${n.hasTextSizeOption}, hasColorModeOption=${n.hasColorModeOption}`
        };
      }
      case "dom_settings_dialog_closed": {
        const a = !n.settingsDialogOpen && n.instructionsPaneVisible;
        return {
          ok: a,
          reason: a ? "Settings dialog closed and instructions pane restored" : "Settings dialog still open",
          evidence: `settingsDialogOpen=${n.settingsDialogOpen}, instructionsPaneVisible=${n.instructionsPaneVisible}`
        };
      }
      case "dom_page_incremented": {
        const a = n.currentPage > i;
        return {
          ok: a,
          reason: a ? `Page increased from ${i} to ${n.currentPage}` : `Page remained at ${n.currentPage}`,
          evidence: `page=${n.currentPage}/${n.totalPages}`
        };
      }
      case "dom_active_vm_matches": {
        const a = n.activeVm.toLowerCase() === e.targetVm.toLowerCase();
        return {
          ok: a,
          reason: a ? `Active VM is ${n.activeVm}` : `Active VM is ${n.activeVm}, expected ${e.targetVm}`,
          evidence: `activeVm=${n.activeVm}`
        };
      }
      case "dom_checkbox_checked": {
        const a = n.instructionBlocks.find(
          (r) => r.isCheckbox && r.text.toLowerCase().includes(e.originalInstruction.toLowerCase().slice(0, 20))
        ), o = !!(a != null && a.checked);
        return {
          ok: o,
          reason: o ? "Instruction checkbox confirmed checked" : "Checkbox did not become checked",
          evidence: `checked=${o}`
        };
      }
      default: {
        const a = await this.captureDesktopFrame();
        if (a && this.backendHealth.connected && this.settings.backendToken)
          try {
            const o = await this.backend.verifyTask({
              task: {
                task_id: e.taskId,
                instruction_page: e.instructionPage,
                original_instruction: e.originalInstruction,
                target_vm: e.targetVm,
                required_application: e.requiredApplication,
                required_action: e.requiredAction,
                target_element: e.targetElement,
                input_value: e.inputValue ?? null,
                expected_result: e.expectedResult,
                verification_method: e.verificationMethod
              },
              before_image_base64: t == null ? void 0 : t.dataUrl,
              after_image_base64: a.dataUrl
            });
            return e.requiredAction === "login_vm" && (o.verified ? this.vmManager.updateLoginState(e.targetVm, "logged_in") : this.vmManager.recordFailedLogin(e.targetVm)), {
              ok: o.verified,
              reason: o.reason,
              evidence: o.observed_evidence,
              suggestedRecovery: o.suggested_recovery ?? void 0
            };
          } catch (o) {
            return {
              ok: !1,
              reason: `Backend verification error: ${v(String(o))}`,
              evidence: ""
            };
          }
        return t && a && t.dataUrl !== a.dataUrl ? {
          ok: !0,
          reason: "Guest desktop visual frame updated (local pixel change check; start backend for full OCR verification).",
          evidence: "canvas_frame_changed=true"
        } : {
          ok: !1,
          reason: "No visual change detected on guest desktop after action.",
          evidence: "canvas_frame_changed=false"
        };
      }
    }
  }
  async resolveGuestTargetCoords(e, t, i, n) {
    if (i && this.backendHealth.connected && this.settings.backendToken)
      try {
        const a = await this.backend.analyzeVision({
          image_base64: i.dataUrl,
          target_query: e,
          run_ocr: !0
        });
        if (a.matched_target)
          return re(
            { x: a.matched_target.center_x, y: a.matched_target.center_y },
            a.image_width,
            a.image_height,
            t,
            i.isFullTab
          );
      } catch {
      }
    return M(n.normX, n.normY, t);
  }
  async highlightIfEnabled(e, t, i) {
    !this.settings.calibrationHighlightEnabled || !this.boundTabId || (await this.sendToTab(this.boundTabId, {
      type: "HIGHLIGHT_TARGET",
      x: e,
      y: t,
      label: i,
      durationMs: 700
    }).catch(() => {
    }), await w(160));
  }
  async captureDesktopFrame() {
    var e, t, i, n;
    if (!this.boundTabId) return null;
    try {
      const a = await this.sendToTab(this.boundTabId, { type: "CAPTURE_DESKTOP_CANVAS" });
      if (a != null && a.ok && a.dataUrl)
        return {
          dataUrl: a.dataUrl,
          width: a.width ?? ((e = this.lab) == null ? void 0 : e.desktopSurface.intrinsicWidth) ?? 1,
          height: a.height ?? ((t = this.lab) == null ? void 0 : t.desktopSurface.intrinsicHeight) ?? 1,
          isFullTab: !1
        };
    } catch {
    }
    if (this.cdp.isAttached)
      try {
        return {
          dataUrl: await this.cdp.captureScreenshotPng(),
          width: ((i = this.lab) == null ? void 0 : i.desktopSurface.viewportWidth) ?? 1280,
          height: ((n = this.lab) == null ? void 0 : n.desktopSurface.viewportHeight) ?? 800,
          isFullTab: !0
        };
      } catch {
        return null;
      }
    return null;
  }
  async resolveLabTab(e) {
    if (typeof e == "number")
      try {
        return await chrome.tabs.get(e);
      } catch {
      }
    return (await chrome.tabs.query({ active: !0, currentWindow: !0 }))[0] ?? null;
  }
  async requestLabSnapshot(e) {
    try {
      const t = await this.sendToTab(e, {
        type: "GET_LAB_SNAPSHOT",
        tabId: e
      });
      if (t != null && t.ok) return t.snapshot;
    } catch {
      try {
        await chrome.scripting.executeScript({ target: { tabId: e }, files: ["content.js"] });
        const t = await this.sendToTab(e, {
          type: "GET_LAB_SNAPSHOT",
          tabId: e
        });
        if (t != null && t.ok) return t.snapshot;
      } catch {
        return null;
      }
    }
    return null;
  }
  sendToTab(e, t) {
    return new Promise((i, n) => {
      chrome.tabs.sendMessage(e, t, (a) => {
        chrome.runtime.lastError ? n(new Error(chrome.runtime.lastError.message)) : i(a);
      });
    });
  }
  safeTransition(e, t) {
    try {
      this.fsm.transition(e, t);
    } catch {
      e === "STOPPED" ? this.fsm.forceStop(t) : this.fsm = new D(e);
    }
  }
  addLog(e, t, i, n) {
    this.logs.push({
      id: `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      timestamp: (/* @__PURE__ */ new Date()).toISOString(),
      action: v(e),
      target: v(t),
      verification: i,
      detail: n ? v(n) : void 0
    }), this.logs.length > 150 && (this.logs = this.logs.slice(-150));
  }
  persistCheckpoint() {
    const e = {
      state: this.fsm.state,
      mode: this.mode,
      sessionId: this.sessionId,
      tasks: this.tasks,
      logs: this.logs.slice(-60),
      pagesProcessed: Array.from(this.pagesProcessed),
      updatedAt: (/* @__PURE__ */ new Date()).toISOString()
    };
    chrome.storage.local.set({ [I]: e }).catch(() => {
    });
  }
  emitSnapshot() {
    var e;
    (e = this.onSnapshotChanged) == null || e.call(this, this.getSnapshot());
  }
}
function ke(s) {
  chrome.runtime.sendMessage({ type: "ENGINE_SNAPSHOT", snapshot: s }).catch(() => {
  });
}
const p = new Ae(ke), _e = p.hydrate();
var C, H;
(H = (C = chrome.sidePanel) == null ? void 0 : C.setPanelBehavior) == null || H.call(C, { openPanelOnActionClick: !0 }).catch(() => {
});
chrome.runtime.onInstalled.addListener(() => {
  var s, e;
  (e = (s = chrome.alarms) == null ? void 0 : s.create) == null || e.call(s, "labpilot_health_check", { periodInMinutes: 1 });
});
var Y, B;
(B = (Y = chrome.alarms) == null ? void 0 : Y.onAlarm) == null || B.addListener((s) => {
  s.name === "labpilot_health_check" && p.checkBackendHealth();
});
var z, F;
(F = (z = chrome.commands) == null ? void 0 : z.onCommand) == null || F.addListener((s) => {
  var e, t;
  s === "emergency-stop" && (p.stop("Emergency stop keyboard shortcut triggered", !0), (t = (e = chrome.notifications) == null ? void 0 : e.create) == null || t.call(e, "labpilot_emergency_stop", {
    type: "basic",
    iconUrl: "icons/icon48.png",
    title: "LabPilot Emergency Stop",
    message: "Automation halted, inputs released, and debugger detached safely."
  }));
});
var X, W;
(W = (X = chrome.debugger) == null ? void 0 : X.onDetach) == null || W.addListener((s, e) => {
  typeof s.tabId == "number" && p.handleDebuggerDetached(s.tabId, e);
});
chrome.runtime.onMessage.addListener((s, e, t) => ((async () => {
  var n;
  switch (await _e, s == null ? void 0 : s.type) {
    case "GET_STATE":
      return await p.refreshActiveLab(s.tabId), { ok: !0, snapshot: p.getSnapshot(), settings: p.getSettings() };
    case "REFRESH_LAB":
      return await p.refreshActiveLab(s.tabId), { ok: !0, snapshot: p.getSnapshot() };
    case "CHECK_BACKEND":
      return await p.checkBackendHealth(), { ok: !0, snapshot: p.getSnapshot() };
    case "SET_MODE":
      return p.setMode(s.mode), { ok: !0, snapshot: p.getSnapshot() };
    case "START_AUTOMATION":
      return { ok: !0, snapshot: await p.start(s.mode, s.tabId) };
    case "PAUSE_AUTOMATION":
      return { ok: !0, snapshot: await p.pause(s.reason) };
    case "RESUME_AUTOMATION":
      return { ok: !0, snapshot: await p.resume() };
    case "STOP_AUTOMATION":
      return { ok: !0, snapshot: await p.stop(s.reason || "Stopped by user", !!s.emergency) };
    case "EXECUTE_NEXT_STEP":
      return { ok: !0, snapshot: await p.executeSingleStep(s.tabId) };
    case "RETRY_FAILED_STEP":
      return { ok: !0, snapshot: await p.retryFailedStep() };
    case "REANALYZE_SCREEN":
      return { ok: !0, snapshot: await p.reanalyzeScreen(s.tabId) };
    case "RECALIBRATE_DESKTOP":
      return await p.recalibrateDesktop(s.tabId), { ok: !0, snapshot: p.getSnapshot() };
    case "RETURN_CONTROL":
      return { ok: !0, snapshot: await p.returnControlToUser() };
    case "APPROVE_PROPOSAL":
      return p.approvePendingAction(!!s.approved), { ok: !0, snapshot: p.getSnapshot() };
    case "GENERATE_REPORT":
      return { ok: !0, report: p.generateReport(), snapshot: p.getSnapshot() };
    case "GET_SETTINGS":
      return { ok: !0, settings: p.getSettings() };
    case "SAVE_SETTINGS":
      return { ok: !0, settings: await p.updateSettings(s.settings), snapshot: p.getSnapshot() };
    case "TEST_AI_CONNECTION":
      return { ok: !0, result: await p.testAiProviderConnection(s.aiConfig) };
    case "DESKTOP_LAYOUT_CHANGED":
      return (n = e.tab) != null && n.id && s.surface && p.handleLayoutChanged(s.surface), { ok: !0 };
    default:
      return { ok: !1, error: `Unknown message type: ${String(s == null ? void 0 : s.type)}` };
  }
})().then((n) => t(n)).catch((n) => t({ ok: !1, error: n instanceof Error ? n.message : String(n) })), !0));

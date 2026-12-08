var ee = Object.defineProperty;
var te = (n, e, t) => e in n ? ee(n, e, { enumerable: !0, configurable: !0, writable: !0, value: t }) : n[e] = t;
var u = (n, e, t) => te(n, typeof e != "symbol" ? e + "" : e, t);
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
]), ne = [
  /\bend\s+lab\b/i,
  /\bsubmit\s+(?:lab|assessment|final|exam|quiz)\b/i,
  /\breset\s+(?:machine|vm|virtual\s+machine|lab)\b/i,
  /\bformat\s+[a-z]:/i,
  /\brm\s+-rf\b/i,
  /\bdel\s+\/f\s+\/s\b/i,
  /\bshutdown\s+\/[sr]\b/i,
  /\bgrade\s+lab\b/i
], se = [
  /\bchrome:\/\//i,
  /\baddress\s+bar\b/i,
  /\bhost\s+(?:os|desktop|machine|computer|explorer)\b/i,
  /\bother\s+tab\b/i,
  /\bgmail\b/i,
  /\bbrowser\s+passwords?\b/i
];
function ae(n, e) {
  const t = [], i = [];
  let s = !!n.requiresConfirmation;
  ie.has(n.action) || t.push(`Unsupported action type: '${String(n.action)}'`), (!n.target || n.target.trim().length === 0) && t.push("Action target must be non-empty."), typeof n.confidence != "number" || Number.isNaN(n.confidence) || n.confidence < 0 || n.confidence > 1 ? t.push("Confidence must be a number between 0 and 1.") : n.confidence < 0.5 && (i.push(`Low confidence (${Math.round(n.confidence * 100)}%); confirmation required.`), s = !0);
  const o = `${n.target} ${n.inputValue ?? ""} ${n.expectedResult} ${n.rationale}`;
  for (const a of se)
    if (a.test(o)) {
      t.push("Action appears to target host OS or unauthorized browser surfaces outside the lab.");
      break;
    }
  for (const a of ne)
    if (a.test(o)) {
      s = !0, i.push("Potentially irreversible or assessed submission action detected; explicit confirmation required.");
      break;
    }
  if (n.targetCoords && e && e.detected && !["click_dom", "verify_dom", "navigate_next", "navigate_prev", "select_vm", "check_task"].includes(n.action)) {
    const a = e.viewportRect.x + e.iframeOffsetX, r = e.viewportRect.y + e.iframeOffsetY, d = a + e.viewportRect.width, l = r + e.viewportRect.height, { x: h, y: m } = n.targetCoords;
    (h < a || h > d || m < r || m > l) && t.push(
      `Target coordinates (${h}, ${m}) fall outside virtual desktop bounds [${a},${r}..${d},${l}].`
    );
  }
  return {
    valid: t.length === 0,
    requiresConfirmation: s,
    errors: t,
    warnings: i
  };
}
class oe {
  constructor(e = "http://127.0.0.1:8765", t = "") {
    u(this, "baseUrl");
    u(this, "token");
    u(this, "activeControllers", /* @__PURE__ */ new Set());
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
    const { method: i = "GET", body: s, timeoutMs: o = 15e3, requireAuth: a = !0 } = t, r = new AbortController();
    this.activeControllers.add(r);
    const d = setTimeout(() => r.abort(), o);
    try {
      const l = {
        "Content-Type": "application/json",
        "X-LabPilot-Extension-Version": "1.0.0"
      };
      a && this.token && (l.Authorization = `Bearer ${this.token}`);
      const h = await fetch(`${this.baseUrl}${e}`, {
        method: i,
        headers: l,
        body: s !== void 0 ? JSON.stringify(s) : void 0,
        signal: r.signal
      });
      if (!h.ok) {
        const m = await h.text().catch(() => "");
        throw new Error(`HTTP ${h.status}: ${m || h.statusText}`);
      }
      return await h.json();
    } finally {
      clearTimeout(d), this.activeControllers.delete(r);
    }
  }
  async checkHealth() {
    var t;
    const e = (/* @__PURE__ */ new Date()).toISOString();
    try {
      const i = await this.request("/health", { method: "GET", timeoutMs: 4e3, requireAuth: !1 });
      let s = "local_deterministic";
      if (this.token)
        try {
          const o = await this.request("/capabilities", {
            method: "GET",
            timeoutMs: 4e3
          });
          (t = o.ai_provider) != null && t.provider && (s = o.ai_provider.provider);
        } catch {
        }
      return {
        connected: i.status === "ok",
        url: this.baseUrl,
        version: i.version ?? null,
        ocrAvailable: !!i.ocr_available,
        ocrEngine: i.ocr_engine ?? "unavailable",
        opencvAvailable: !!i.opencv_available,
        visionProvider: s,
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
function re(n, e, t, i, s = !1) {
  if (e <= 0 || t <= 0)
    throw new Error("Invalid screenshot dimensions for coordinate mapping.");
  if (s) {
    const m = i.viewportWidth > 0 ? i.viewportWidth / e : 1 / (i.devicePixelRatio || 1), T = i.viewportHeight > 0 ? i.viewportHeight / t : 1 / (i.devicePixelRatio || 1), A = n.x * m, c = n.y * T;
    return M({ x: A, y: c }, i);
  }
  const o = Math.max(0, Math.min(1, n.x / e)), a = Math.max(0, Math.min(1, n.y / t)), r = i.viewportRect.x + i.iframeOffsetX + i.letterbox.offsetX, d = i.viewportRect.y + i.iframeOffsetY + i.letterbox.offsetY, l = r + o * i.letterbox.contentWidth, h = d + a * i.letterbox.contentHeight;
  return M({ x: l, y: h }, i);
}
function O(n, e, t) {
  const i = Math.max(0, Math.min(1, n)), s = Math.max(0, Math.min(1, e)), o = t.viewportRect.x + t.iframeOffsetX + t.letterbox.offsetX, a = t.viewportRect.y + t.iframeOffsetY + t.letterbox.offsetY;
  return M(
    {
      x: o + i * t.letterbox.contentWidth,
      y: a + s * t.letterbox.contentHeight
    },
    t
  );
}
function M(n, e) {
  const t = e.viewportRect.x + e.iframeOffsetX + 1, i = e.viewportRect.y + e.iframeOffsetY + 1, s = e.viewportRect.x + e.iframeOffsetX + Math.max(1, e.viewportRect.width - 1), o = e.viewportRect.y + e.iframeOffsetY + Math.max(1, e.viewportRect.height - 1);
  return {
    x: Math.round(Math.max(t, Math.min(s, n.x)) * 100) / 100,
    y: Math.round(Math.max(i, Math.min(o, n.y)) * 100) / 100
  };
}
function ce(n, e) {
  if (!n || n.detected !== e.detected) return !0;
  const t = 2;
  return Math.abs(n.viewportRect.x - e.viewportRect.x) > t || Math.abs(n.viewportRect.y - e.viewportRect.y) > t || Math.abs(n.viewportRect.width - e.viewportRect.width) > t || Math.abs(n.viewportRect.height - e.viewportRect.height) > t || Math.abs(n.devicePixelRatio - e.devicePixelRatio) > 0.01 || Math.abs(n.browserZoom - e.browserZoom) > 0.01 || n.intrinsicWidth !== e.intrinsicWidth || n.intrinsicHeight !== e.intrinsicHeight;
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
], ue = [
  /\bsettings?\b.*\b(instructions?\s+pane|display|text[\s-]?size|color[\s-]?mode|theme|appearance|gear)\b/i,
  /\b(text[\s-]?size|color[\s-]?mode|font[\s-]?size|dark\s+mode|light\s+mode)\b.*\b(settings?|gear|instructions?\s+pane)\b/i,
  /\bchange\s+the\s+display\s+of\s+the\s+instructions\b/i,
  /\bclick\s+(?:the\s+)?settings\s+(?:gear|icon|button)\b/i
], he = [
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
], $ = /(?:`([^`]+)`|"([^"]+)"|'([^']+)'|\b((?:ipconfig|ifconfig|ping|netstat|whoami|hostname|dir|ls|cd|cat|grep|pwd|mkdir|echo|chmod|chown|sudo|systemctl|Get-[A-Za-z0-9]+|Set-[A-Za-z0-9]+|New-[A-Za-z0-9]+|Test-[A-Za-z0-9]+)[^\n.;]*))/g, U = /([A-Za-z]:\\[^\s,;\\"']+|\/(?:etc|var|home|opt|usr|tmp|root)\/[^\s,;\\"']+)/g;
function G(n) {
  return n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
function pe(n) {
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
    if (n.includes(t)) return i;
  return null;
}
function ge(n, e, t, i) {
  return i && !e.isCheckbox ? "read" : e.isCheckbox ? "check_task" : n.includes("next") && (n.includes("button") || n.includes("page") || n.includes("click next")) ? "navigate_next" : n.includes("previous") && (n.includes("button") || n.includes("page")) ? "navigate_prev" : t && (n.includes("settings") || n.includes("gear")) ? "click_dom" : (n.includes("log in") || n.includes("login") || n.includes("sign in")) && n.includes("password") ? "login_vm" : n.includes("switch to") || n.includes("select the") || n.includes("resources tab") ? "select_vm" : e.isCode || n.includes("run ") || n.includes("execute ") || n.includes("command") ? "run_command" : e.isTypeText || n.includes("type ") || n.includes("enter ") || n.includes("input ") ? "type_text" : n.includes("double-click") || n.includes("double click") ? "double_click" : n.includes("right-click") || n.includes("right click") ? "right_click" : n.includes("open ") || n.includes("launch ") || n.includes("start ") ? "open_app" : n.includes("verify") || n.includes("observe") || n.includes("record") || n.includes("confirm") ? "inspect_result" : n.includes("click") || n.includes("select") || n.includes("press") ? "click" : "read";
}
function me(n, e) {
  const t = [], i = /"([^"]{2,40})"|'([^']{2,40})'/g;
  let s;
  for (; (s = i.exec(n)) !== null; ) {
    const a = s[1] || s[2];
    a && !t.includes(a) && t.push(a);
  }
  const o = [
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
  for (const [a, r] of o)
    e.includes(a) && !t.includes(r) && t.push(r);
  return t;
}
function fe(n) {
  const e = n.blocks.length > 0 ? [...n.blocks].sort((c, g) => c.order - g.order) : (n.rawText ?? "").split(/\r?\n/).map((c) => c.trim()).filter(Boolean).map((c, g) => ({
    tag: "p",
    text: c,
    isCode: !1,
    isTypeText: !1,
    isCheckbox: !1,
    checked: !1,
    order: g + 1
  })), t = e.map((c) => c.text).join(`
`), i = t.replace(
    /\b(?:without|do\s+not(?:\s+need\s+to)?|don't(?:\s+need\s+to)?|no\s+need\s+to|not\s+required\s+to)\s+[^.!?\n]*/gi,
    " "
  ), s = i.toLowerCase(), o = ue.some((c) => c.test(t)), a = n.availableVms.map((c) => c.name), r = a.filter((c) => new RegExp(`\\b${G(c)}\\b`, "i").test(i)), d = he.some((c) => s.includes(c)), l = (d || r.length > 0) && !(o && !d && r.length === 0), h = [];
  let m = 0;
  for (const c of e) {
    const g = c.text.trim();
    if (!g) continue;
    m += 1;
    const b = g.toLowerCase(), _ = ["h1", "h2", "h3", "h4"].includes(c.tag.toLowerCase()) || de.some((f) => b.startsWith(f)) || g.length < 4, k = [
      "optional",
      "if you wish",
      "if desired",
      "you may choose",
      "leave unchanged",
      "customize"
    ].some((f) => b.includes(f)), I = g.includes("?") || ["record the", "what is the", "enter the observed", "note the output", "answer:"].some(
      (f) => b.includes(f)
    ), S = I || ["verify", "observe", "confirm", "check that", "notice that"].some((f) => b.includes(f)), j = le.some((f) => b.includes(f)), L = [], P = [];
    if (c.isCode || c.isTypeText)
      L.push(g), P.push(g);
    else {
      $.lastIndex = 0;
      let f;
      for (; (f = $.exec(g)) !== null; ) {
        const D = f[1] || f[2] || f[3] || f[4];
        D && (P.push(D), ["run", "execute", "type", "command", "terminal", "powershell", "prompt", "enter"].some(
          (J) => b.includes(J)
        ) && L.push(D));
      }
      for (U.lastIndex = 0; (f = U.exec(g)) !== null; )
        f[1] && !P.includes(f[1]) && P.push(f[1]);
    }
    let N = a.find((f) => new RegExp(`\\b${G(f)}\\b`, "i").test(g)) ?? null;
    !N && l && (N = r[0] ?? n.activeVm ?? null), h.push({
      stepIndex: m,
      originalInstruction: g,
      isOptional: k,
      isQuestion: I,
      requiresObservation: S,
      isExplanatoryOnly: _ && !c.isCheckbox,
      isDestructive: j,
      targetVm: N,
      requiredApplication: pe(b),
      actionHint: ge(b, c, o, _),
      exactValues: P,
      commands: L,
      uiTargets: me(g, b),
      prerequisites: m > 1 ? [m - 1] : [],
      alreadyCompleted: c.checked,
      domSelector: c.selector
    });
  }
  const T = h.filter((c) => !c.isExplanatoryOnly).length, A = o && !l ? `Page ${n.pageNumber}/${n.totalPages}: Instructions pane display settings (no VM login required)` : `Page ${n.pageNumber}/${n.totalPages}: ${T} actionable instruction step(s)`;
  return {
    pageNumber: n.pageNumber,
    totalPages: n.totalPages,
    summary: A,
    involvesVmInteraction: l,
    involvesPaneSettings: o,
    requiredVms: r,
    steps: h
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
function v(n, e = []) {
  if (!n) return n;
  let t = n;
  for (const [i, s] of be)
    t = t.replace(i, s);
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
}, Q = {
  maxAttempts: 3,
  baseDelayMs: 600,
  maxDelayMs: 4e3
};
class V {
  constructor(e = "IDLE") {
    u(this, "_state");
    u(this, "_history", []);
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
function ve(n, e = Q) {
  const t = Math.max(1, n), i = e.baseDelayMs * Math.pow(2, t - 1);
  return Math.min(e.maxDelayMs, i);
}
function we(n, e = Q) {
  return n >= e.maxAttempts;
}
function Se(n) {
  var A;
  const { parsed: e, activeVm: t, availableVms: i, vmScreenState: s } = n, o = n.hasNextPage ?? e.pageNumber < e.totalPages, a = [], r = [], d = e.pageNumber;
  if (e.involvesPaneSettings && !e.involvesVmInteraction) {
    const c = `p${d}-open-settings`, g = `p${d}-verify-display-options`, b = `p${d}-close-settings`, _ = `p${d}-next-page`;
    return a.push({
      taskId: c,
      instructionPage: d,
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
      taskId: g,
      instructionPage: d,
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
      taskId: b,
      instructionPage: d,
      originalInstruction: "Close the Settings dialog and verify the instructions pane is restored.",
      targetVm: "instructions_pane",
      requiredApplication: "Skillable Instructions Pane",
      requiredAction: "click_dom",
      targetElement: "Close Settings button",
      expectedResult: "Settings dialog is closed and instructions pane is restored",
      verificationMethod: "dom_settings_dialog_closed",
      dependencies: [g],
      status: "pending",
      retryCount: 0,
      confidence: 0.98,
      requiresConfirmation: !1,
      isOptional: !1,
      domSelector: "[data-labpilot='settings-close'], .settings-dialog button[aria-label*='Close' i], #closeSettingsBtn"
    }), o && a.push({
      taskId: _,
      instructionPage: d,
      originalInstruction: `Click Next to proceed from page ${d} to page ${d + 1}.`,
      targetVm: "instructions_pane",
      requiredApplication: "Skillable Instructions Pane",
      requiredAction: "navigate_next",
      targetElement: "Next button",
      expectedResult: `Page advances beyond page ${d}`,
      verificationMethod: "dom_page_incremented",
      dependencies: [b],
      status: "pending",
      retryCount: 0,
      confidence: 0.98,
      requiresConfirmation: !1,
      isOptional: !1,
      domSelector: "[data-labpilot='next-page'], button.next-page, #nextPageBtn"
    }), s === "login_screen" && r.push(
      "Administrator login screen is visible, but current instruction only targets the instructions pane; skipping VM login."
    ), {
      tasks: a,
      nextProposal: q(
        a[0],
        "Current instruction is about changing instructions pane display via Settings gear; VM login is not required."
      ),
      warnings: r
    };
  }
  let l = null, h = t || ((A = i[0]) == null ? void 0 : A.name) || "current_lab_vm", m = !1, T = !1;
  if (e.involvesVmInteraction && e.requiredVms.length > 0) {
    const c = e.requiredVms[0];
    if (c.toLowerCase() !== h.toLowerCase()) {
      const g = `p${d}-select-vm-${c}`;
      a.push({
        taskId: g,
        instructionPage: d,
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
      }), l = g, h = c, m = !0;
    }
  }
  if (e.involvesVmInteraction && s === "login_screen") {
    const c = `p${d}-login-${h}`;
    a.push({
      taskId: c,
      instructionPage: d,
      originalInstruction: `Sign in to ${h} using lab-supplied credentials.`,
      targetVm: h,
      requiredApplication: "Guest OS Login Screen",
      requiredAction: "login_vm",
      targetElement: "Password field",
      expectedResult: "Guest desktop becomes visible after sign-in",
      verificationMethod: "vision_desktop_ready",
      dependencies: l ? [l] : [],
      status: "pending",
      retryCount: 0,
      confidence: 0.9,
      requiresConfirmation: !1,
      isOptional: !1
    }), l = c, T = !0;
  }
  for (const c of e.steps) {
    if (c.isExplanatoryOnly || c.alreadyCompleted || c.actionHint === "read" || c.isOptional && !c.isQuestion || c.actionHint === "navigate_next" || T && c.actionHint === "login_vm" || m && c.actionHint === "select_vm" && (!c.targetVm || c.targetVm.toLowerCase() === h.toLowerCase()))
      continue;
    const g = `p${d}-s${c.stepIndex}`, b = c.targetVm || (e.involvesVmInteraction ? h : "instructions_pane"), _ = c.uiTargets[0] || c.requiredApplication || "active_window";
    let k = c.commands[0] ?? c.exactValues[0];
    !k && c.actionHint === "open_app" && c.requiredApplication && (k = c.requiredApplication);
    const I = c.isDestructive || c.isQuestion;
    let S = "vision_visual_and_ocr";
    c.actionHint === "select_vm" ? S = "dom_active_vm_matches" : c.actionHint === "login_vm" ? S = "vision_desktop_ready" : c.actionHint === "check_task" ? S = "dom_checkbox_checked" : c.actionHint === "inspect_result" && (S = "observation_check"), a.push({
      taskId: g,
      instructionPage: d,
      originalInstruction: c.originalInstruction,
      targetVm: b,
      requiredApplication: c.requiredApplication || (e.involvesVmInteraction ? "Guest OS" : "Instructions Pane"),
      requiredAction: c.actionHint,
      targetElement: _,
      inputValue: k,
      expectedResult: c.actionHint === "run_command" ? "Command executes and output is visible in terminal" : c.actionHint === "open_app" ? `${c.requiredApplication || "Application"} opens on guest desktop` : c.actionHint === "check_task" ? "Instruction checkbox is checked" : c.actionHint === "inspect_result" ? "Observed state recorded from lab environment" : "Expected UI state is visible",
      verificationMethod: S,
      dependencies: l ? [l] : [],
      status: "pending",
      retryCount: 0,
      confidence: c.isQuestion ? 0.78 : 0.9,
      requiresConfirmation: I,
      isOptional: c.isOptional,
      domSelector: c.domSelector
    }), l = g;
  }
  return o && !a.some((c) => c.requiredAction === "navigate_next") && a.push({
    taskId: `p${d}-next-page`,
    instructionPage: d,
    originalInstruction: "Click Next to proceed to the next instruction page.",
    targetVm: "instructions_pane",
    requiredApplication: "Skillable Instructions Pane",
    requiredAction: "navigate_next",
    targetElement: "Next button",
    expectedResult: "Instructions pane advances to the next page",
    verificationMethod: "dom_page_incremented",
    dependencies: l ? [l] : [],
    status: "pending",
    retryCount: 0,
    confidence: 0.96,
    requiresConfirmation: !1,
    isOptional: !1,
    domSelector: "[data-labpilot='next-page'], button.next-page, #nextPageBtn"
  }), {
    tasks: a,
    nextProposal: a[0] ? q(a[0], "Next verified planned step on current instruction page.") : null,
    warnings: r
  };
}
function q(n, e) {
  return {
    action: n.requiredAction,
    target: n.targetElement,
    machine: n.targetVm,
    inputValue: n.inputValue,
    expectedResult: n.expectedResult,
    confidence: n.confidence,
    requiresConfirmation: n.requiresConfirmation,
    rationale: e
  };
}
const K = {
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
function w(n) {
  return new Promise((e) => setTimeout(e, n));
}
class Ee {
  constructor() {
    u(this, "attachedTabId", null);
    u(this, "heldKeys", []);
    u(this, "mousePressedAt", null);
    u(this, "aborted", !1);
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
    return new Promise((s, o) => {
      chrome.debugger.sendCommand({ tabId: e }, t, i, (a) => {
        chrome.runtime.lastError ? o(new Error(chrome.runtime.lastError.message)) : s(a);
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
    const s = i.button ?? "left", o = i.clickCount ?? 1;
    await this.moveMouse(e, t), await w(30);
    for (let a = 1; a <= o; a++)
      this.mousePressedAt = { x: e, y: t, button: s }, await this.send("Input.dispatchMouseEvent", {
        type: "mousePressed",
        x: e,
        y: t,
        button: s,
        clickCount: a
      }), await w(35), await this.send("Input.dispatchMouseEvent", {
        type: "mouseReleased",
        x: e,
        y: t,
        button: s,
        clickCount: a
      }), this.mousePressedAt = null, a < o && await w(55);
  }
  async drag(e, t, i, s, o = 10) {
    await this.moveMouse(e, t), this.mousePressedAt = { x: e, y: t, button: "left" }, await this.send("Input.dispatchMouseEvent", {
      type: "mousePressed",
      x: e,
      y: t,
      button: "left",
      clickCount: 1
    });
    for (let a = 1; a <= o; a++) {
      const r = e + (i - e) * a / o, d = t + (s - t) * a / o;
      await this.send("Input.dispatchMouseEvent", {
        type: "mouseMoved",
        x: r,
        y: d,
        button: "left",
        buttons: 1
      }), await w(20);
    }
    await this.send("Input.dispatchMouseEvent", {
      type: "mouseReleased",
      x: i,
      y: s,
      button: "left",
      clickCount: 1
    }), this.mousePressedAt = null;
  }
  async scroll(e, t, i, s) {
    await this.send("Input.dispatchMouseEvent", {
      type: "mouseWheel",
      x: e,
      y: t,
      deltaX: i,
      deltaY: s
    });
  }
  async pressKey(e) {
    const t = K[e] ?? this.charToKeySpec(e);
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
    }), await w(20), await this.send("Input.dispatchKeyEvent", {
      type: "keyUp",
      key: t.key,
      code: t.code,
      windowsVirtualKeyCode: t.windowsVirtualKeyCode,
      nativeVirtualKeyCode: t.windowsVirtualKeyCode
    }), this.heldKeys = this.heldKeys.filter((i) => i !== t);
  }
  async pressKeyCombo(e) {
    const t = e.map((s) => K[s] ?? this.charToKeySpec(s));
    let i = 0;
    for (const s of t)
      s.key === "Alt" && (i |= 1), s.key === "Control" && (i |= 2), s.key === "Meta" && (i |= 4), s.key === "Shift" && (i |= 8);
    for (const s of t)
      this.heldKeys.push(s), await this.send("Input.dispatchKeyEvent", {
        type: "rawKeyDown",
        key: s.key,
        code: s.code,
        windowsVirtualKeyCode: s.windowsVirtualKeyCode,
        modifiers: i
      }), await w(20);
    for (const s of [...t].reverse())
      await this.send("Input.dispatchKeyEvent", {
        type: "keyUp",
        key: s.key,
        code: s.code,
        windowsVirtualKeyCode: s.windowsVirtualKeyCode,
        modifiers: i
      }), this.heldKeys = this.heldKeys.filter((o) => o !== s), await w(15);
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
      const s = this.charToKeySpec(i), a = /[A-Z~!@#$%^&*()_+{}|:"<>?]/.test(i) ? 8 : 0;
      await this.send("Input.dispatchKeyEvent", {
        type: "rawKeyDown",
        key: i,
        code: s.code,
        windowsVirtualKeyCode: s.windowsVirtualKeyCode,
        modifiers: a
      }), await this.send("Input.dispatchKeyEvent", {
        type: "char",
        text: i,
        unmodifiedText: i,
        key: i,
        code: s.code,
        windowsVirtualKeyCode: s.windowsVirtualKeyCode,
        modifiers: a
      }), await this.send("Input.dispatchKeyEvent", {
        type: "keyUp",
        key: i,
        code: s.code,
        windowsVirtualKeyCode: s.windowsVirtualKeyCode,
        modifiers: a
      }), t > 0 && await w(t);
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
    const o = {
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
    return o ? { key: e, code: o[0], windowsVirtualKeyCode: o[1], text: e } : { key: e, code: "", windowsVirtualKeyCode: e.charCodeAt(0), text: e };
  }
}
const H = 2;
class Te {
  constructor() {
    u(this, "vms", /* @__PURE__ */ new Map());
  }
  syncFromResources(e, t) {
    for (const i of e) {
      const s = i.name.toLowerCase(), o = this.vms.get(s);
      this.vms.set(s, {
        ...i,
        isActive: i.name.toLowerCase() === t.toLowerCase() || i.isActive,
        loginState: (o == null ? void 0 : o.loginState) ?? i.loginState ?? "unknown",
        failedLoginAttempts: (o == null ? void 0 : o.failedLoginAttempts) ?? 0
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
    const i = e.toLowerCase(), s = this.vms.get(i);
    s && (s.loginState = t, t === "logged_in" && (s.failedLoginAttempts = 0));
  }
  recordFailedLogin(e) {
    const t = e.toLowerCase(), i = this.vms.get(t);
    if (!i)
      return { lockedOut: !1, attempts: 1 };
    i.failedLoginAttempts = (i.failedLoginAttempts ?? 0) + 1;
    const s = i.failedLoginAttempts >= H;
    return s && (i.loginState = "locked"), { lockedOut: s, attempts: i.failedLoginAttempts };
  }
  canAttemptLogin(e) {
    const t = this.getVm(e);
    return t ? (t.failedLoginAttempts ?? 0) >= H ? {
      allowed: !1,
      reason: `Login halted for ${t.name} after ${t.failedLoginAttempts} failed attempts to prevent account lockout.`
    } : { allowed: !0 } : { allowed: !0 };
  }
}
const C = "labpilot_checkpoint_v1", x = "labpilot_settings_v1", E = {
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
function y(n) {
  return new Promise((e) => setTimeout(e, n));
}
class Ae {
  constructor(e) {
    u(this, "fsm", new V("IDLE"));
    u(this, "mode", "FULL_AUTOMATION");
    u(this, "settings", { ...E, aiConfig: { ...E.aiConfig } });
    u(this, "backend", new oe(E.backendUrl, E.backendToken));
    u(this, "cdp", new Ee());
    u(this, "vmManager", new Te());
    u(this, "sessionId", null);
    u(this, "boundTabId", null);
    u(this, "lab", null);
    u(this, "lastSurface", null);
    u(this, "tasks", []);
    u(this, "plannedPageSignature", null);
    u(this, "currentTaskId", null);
    u(this, "pendingProposal", null);
    u(this, "pendingApprovalReason", null);
    u(this, "screenState", "unknown");
    u(this, "lastError", null);
    u(this, "recommendedSolution", null);
    u(this, "calibrationStatus", "uncalibrated");
    u(this, "report", null);
    u(this, "logs", []);
    u(this, "pagesProcessed", /* @__PURE__ */ new Set());
    u(this, "backendHealth", {
      connected: !1,
      url: E.backendUrl,
      version: null,
      ocrAvailable: !1,
      ocrEngine: "unavailable",
      opencvAvailable: !1,
      visionProvider: "offline",
      lastCheckedAt: null,
      error: "Not checked yet"
    });
    u(this, "stopRequested", !1);
    u(this, "pauseRequested", !1);
    u(this, "loopRunning", !1);
    u(this, "approvalResolver", null);
    u(this, "onSnapshotChanged");
    this.onSnapshotChanged = e;
  }
  async hydrate() {
    try {
      const e = await chrome.storage.local.get([x, C]);
      if (e[x]) {
        const t = e[x];
        this.settings = {
          ...E,
          ...t,
          aiConfig: { ...E.aiConfig, ...t.aiConfig ?? {} }
        }, this.backend.configure(this.settings.backendUrl, this.settings.backendToken);
      }
      if (e[C]) {
        const t = e[C];
        t.mode && (this.mode = t.mode), Array.isArray(t.tasks) && (this.tasks = t.tasks), Array.isArray(t.logs) && (this.logs = t.logs.slice(-80)), Array.isArray(t.pagesProcessed) && (this.pagesProcessed = new Set(t.pagesProcessed)), t.sessionId && (this.sessionId = t.sessionId), t.state && ["ANALYZING", "PLANNING", "EXECUTING", "WAITING", "VERIFYING", "RETRYING"].includes(t.state) && (this.fsm = new V("PAUSED"), this.addLog("Service worker restored", "Session checkpoint", "info", "Resumed safely in PAUSED state after worker restart."));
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
    }, this.backend.configure(this.settings.backendUrl, this.settings.backendToken), await chrome.storage.local.set({ [x]: this.settings }).catch(() => {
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
      const s = O(0.5, 0.5, i);
      await this.sendToTab(this.boundTabId, {
        type: "HIGHLIGHT_TARGET",
        x: s.x,
        y: s.y,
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
    this.stopRequested = !1, this.pauseRequested = !1, this.lastError = null, this.recommendedSolution = null, this.plannedPageSignature = null, this.cdp.resetAbort(), this.safeTransition("CONNECTING", "Starting automation"), this.emitSnapshot();
    const i = await this.refreshActiveLab(t);
    if (!i || !i.supported || !this.boundTabId)
      return this.lastError = "No supported Cengage / Skillable laboratory tab detected.", this.recommendedSolution = "Open an authorized labclient.labondemand.com or simulator tab and click Start again.", this.safeTransition("FAILED", "Unsupported tab"), this.addLog("Start failed", "Active tab", "failed", this.lastError), this.emitSnapshot(), this.getSnapshot();
    if (i.connectionStatus === "ended")
      return this.lastError = "Laboratory session has already ended.", this.safeTransition("STOPPED", "Lab ended"), this.emitSnapshot(), this.getSnapshot();
    if (await this.checkBackendHealth(), this.backendHealth.connected && this.settings.backendToken)
      try {
        const s = await this.backend.startSession({
          lab_title: i.labTitle,
          tab_id: this.boundTabId,
          mode: this.mode,
          current_page: i.currentPage,
          total_pages: i.totalPages,
          active_vm: i.activeVm
        });
        this.sessionId = s.session_id;
      } catch (s) {
        this.sessionId = `local_${Date.now()}`, this.addLog("Backend session fallback", "Local engine", "warning", v(String(s)));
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
    return this.boundTabId ? (this.stopRequested = !1, this.pauseRequested = !1, this.lastError = null, this.recommendedSolution = null, this.plannedPageSignature = null, this.cdp.resetAbort(), this.backendHealth.connected && this.settings.backendToken && await this.backend.resumeSession("Resumed by user").catch(() => {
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
    this.stopRequested = !1, this.pauseRequested = !1, this.cdp.resetAbort(), (!this.lab || this.plannedPageSignature !== this.lab.pageSignature || this.tasks.every((i) => i.status === "verified" || i.status === "skipped")) && (await this.refreshActiveLab(e), await this.analyzeAndPlanCurrentPage());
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
    var o;
    const e = this.tasks.filter((a) => a.status === "verified").length, t = this.tasks.filter((a) => a.status === "failed").length, i = this.tasks.filter((a) => a.status === "needs_review").length, s = this.tasks.filter((a) => a.status === "pending" || a.status === "in_progress").length;
    return this.report = {
      generatedAt: (/* @__PURE__ */ new Date()).toISOString(),
      labTitle: ((o = this.lab) == null ? void 0 : o.labTitle) ?? "Unknown Laboratory",
      pagesProcessed: Array.from(this.pagesProcessed).sort((a, r) => a - r),
      verifiedCount: e,
      failedCount: t,
      needsReviewCount: i,
      remainingCount: s,
      tasks: this.tasks.map((a) => ({
        taskId: a.taskId,
        page: a.instructionPage,
        instruction: v(a.originalInstruction),
        status: a.status,
        evidence: a.observedEvidence ? v(a.observedEvidence) : void 0,
        error: a.errorInfo ? v(a.errorInfo) : void 0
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
            this.safeTransition("WAITING", `Lab is ${e.connectionStatus}`), this.emitSnapshot(), await y(1500);
            continue;
          }
          (this.plannedPageSignature === e.pageSignature ? this.tasks.filter((o) => o.instructionPage === e.currentPage) : []).length === 0 && await this.analyzeAndPlanCurrentPage();
          const i = this.tasks.find(
            (o) => o.instructionPage === e.currentPage && o.status === "pending"
          );
          if (!i) {
            if (!e.hasNextPage && e.currentPage >= e.totalPages) {
              this.safeTransition("COMPLETED", "All authorized pages completed"), this.addLog("Completed", `${e.labTitle}`, "verified", "All planned pages verified."), this.generateReport();
              break;
            }
            this.safeTransition("PAUSED", "Page tasks complete; awaiting next page");
            break;
          }
          if (!await this.executeAndVerifyTask(i, !1) || this.stopRequested || this.pauseRequested)
            break;
          await y(250);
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
    var o;
    if (!this.lab || !this.boundTabId) return;
    this.safeTransition("ANALYZING", `Analyzing page ${this.lab.currentPage}`), this.emitSnapshot();
    const e = await this.captureDesktopFrame();
    if (e && this.backendHealth.connected && this.settings.backendToken)
      try {
        const a = await this.backend.analyzeVision({
          image_base64: e.dataUrl,
          os_hint: ((o = this.lab.availableVms.find((r) => {
            var d;
            return r.name === ((d = this.lab) == null ? void 0 : d.activeVm);
          })) == null ? void 0 : o.osType) ?? "unknown",
          run_ocr: !0
        });
        this.screenState = a.screen_state, a.is_login_screen ? this.vmManager.updateLoginState(this.lab.activeVm, "login_screen") : (a.screen_state === "desktop_ready" || a.screen_state === "terminal_active") && this.vmManager.updateLoginState(this.lab.activeVm, "logged_in");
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
      vmScreenState: this.screenState,
      hasNextPage: this.lab.hasNextPage
    }), s = this.tasks.filter(
      (a) => a.status === "verified" && a.instructionPage !== this.lab.currentPage
    );
    this.tasks = [...s, ...i.tasks], this.plannedPageSignature = this.lab.pageSignature, this.pagesProcessed.add(this.lab.currentPage), this.pendingProposal = i.nextProposal;
    for (const a of i.warnings)
      this.addLog("Planner notice", `Page ${this.lab.currentPage}`, "info", a);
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
    const i = q(e, e.originalInstruction), s = ae(i, this.lab.desktopSurface);
    if (!s.valid)
      return e.status = "failed", e.errorInfo = s.errors.join("; "), this.lastError = e.errorInfo, this.safeTransition("NEEDS_USER_INPUT", "Action blocked by safety validator"), this.addLog("Blocked unsafe action", e.targetElement, "failed", e.errorInfo), !1;
    if (!t && (this.mode === "ASSISTED_AUTOMATION" || s.requiresConfirmation || e.requiresConfirmation)) {
      this.pendingProposal = i, this.pendingApprovalReason = s.requiresConfirmation ? "Confirmation required for sensitive/graded/destructive action." : "Assisted mode: approve proposed action to execute.", this.safeTransition("NEEDS_USER_INPUT", "Awaiting user approval"), this.emitSnapshot();
      const r = await new Promise((d) => {
        this.approvalResolver = d;
      });
      if (this.pendingProposal = null, this.pendingApprovalReason = null, !r || this.stopRequested)
        return e.status = "pending", this.stopRequested || this.safeTransition("PAUSED", "Action not approved"), !1;
    }
    const a = Math.max(1, this.settings.maxRetriesPerTask);
    for (; e.retryCount < a && !this.stopRequested && !this.pauseRequested; ) {
      this.safeTransition("EXECUTING", e.targetElement), this.emitSnapshot();
      const r = await this.captureDesktopFrame(), d = this.lab.currentPage, l = this.lab.pageSignature;
      try {
        await this.performTaskAction(e, r);
      } catch (m) {
        e.errorInfo = v(m instanceof Error ? m.message : String(m));
      }
      if (this.stopRequested) return !1;
      this.safeTransition("WAITING", "Waiting for expected result"), this.emitSnapshot(), await y(350), this.safeTransition("VERIFYING", e.verificationMethod), this.emitSnapshot();
      const h = await this.verifyTaskOutcome(e, r, d, l);
      if (h.ok)
        return e.status = "verified", e.errorInfo = void 0, e.observedEvidence = h.evidence, this.addLog(e.requiredAction, e.targetElement, "verified", h.evidence), !0;
      if (e.retryCount += 1, e.errorInfo = h.reason, this.addLog(
        `Retry ${e.retryCount}/${a}`,
        e.targetElement,
        "warning",
        h.reason
      ), we(e.retryCount, { maxAttempts: a }))
        return e.status = "failed", this.lastError = `Failed after ${e.retryCount} attempts: ${h.reason}`, this.recommendedSolution = h.suggestedRecovery || "Verify the guest VM state manually, recalibrate desktop, and click Retry Failed Step.", this.safeTransition("NEEDS_USER_INPUT", "Max retries reached"), this.addLog(e.requiredAction, e.targetElement, "failed", this.lastError), !1;
      this.safeTransition("RETRYING", `Backoff retry #${e.retryCount}`), this.emitSnapshot(), await y(ve(e.retryCount));
    }
    return !1;
  }
  async performTaskAction(e, t) {
    var o, a;
    if (!this.boundTabId || !this.lab) throw new Error("No bound lab tab.");
    if (e.requiredAction === "click_dom" || e.requiredAction === "navigate_next" || e.requiredAction === "navigate_prev") {
      let r;
      e.requiredAction === "navigate_next" ? r = "next-page" : e.requiredAction === "navigate_prev" ? r = "prev-page" : e.verificationMethod === "dom_settings_dialog_open" || /settings\s*gear/i.test(e.targetElement) ? r = "settings-gear" : (e.verificationMethod === "dom_settings_dialog_closed" || /close\s*settings/i.test(e.targetElement)) && (r = "settings-close");
      const d = e.domSelector || (e.requiredAction === "navigate_next" ? "[data-labpilot='next-page'], #nextPageBtn, button.next-page" : "[data-labpilot='prev-page'], #prevPageBtn, button.prev-page"), l = await this.sendToTab(this.boundTabId, {
        type: "EXECUTE_DOM_CLICK",
        selector: d,
        semanticTarget: r
      });
      if (!(l != null && l.ok)) throw new Error((l == null ? void 0 : l.error) || `DOM click failed for ${e.targetElement}`);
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
      const d = await this.resolveGuestTargetCoords("Password field", i, t, { normX: 0.48, normY: 0.54 });
      await this.highlightIfEnabled(d.x, d.y, "Password field"), await this.cdp.click(d.x, d.y), await y(140);
      const l = await this.sendToTab(this.boundTabId, {
        type: "GET_TRANSIENT_CREDENTIAL",
        vmName: e.targetVm
      });
      if ((o = l == null ? void 0 : l.credential) != null && o.hasTypeTextControl) {
        await this.sendToTab(this.boundTabId, { type: "CLICK_TYPE_PASSWORD", vmName: e.targetVm }), await y(220), await this.cdp.pressKey("Enter");
        return;
      }
      if (!((a = l == null ? void 0 : l.credential) != null && a.password))
        throw new Error("No lab-supplied password found in Resources tab. LabPilot never invents passwords.");
      await this.cdp.typeText(l.credential.password, 28), await y(100), await this.cdp.pressKey("Enter");
      return;
    }
    if (e.requiredAction === "open_app") {
      const r = await this.tryResolveVisualTargetOnly(e.targetElement, i, t);
      if (r) {
        await this.highlightIfEnabled(r.x, r.y, e.targetElement), await this.cdp.click(r.x, r.y, { clickCount: 2 });
        return;
      }
      const d = this.lab.availableVms.find((m) => m.name.toLowerCase() === e.targetVm.toLowerCase()), l = O(0.5, 0.5, i);
      await this.highlightIfEnabled(l.x, l.y, `Launch ${e.requiredApplication}`), await this.cdp.click(l.x, l.y), await y(150);
      const h = (e.inputValue || e.requiredApplication || e.targetElement || "").trim();
      if ((d == null ? void 0 : d.osType) === "linux" && /terminal|bash/i.test(h)) {
        await this.cdp.pressKeyCombo(["Control", "Alt", "t"]);
        return;
      }
      await this.cdp.pressKeyCombo(["Control", "Escape"]), await y(650), h && !/start\s*menu/i.test(h) && (await this.cdp.typeText(h, 30), await y(550), await this.cdp.pressKey("Enter"));
      return;
    }
    if (e.requiredAction === "run_command" || e.requiredAction === "type_text") {
      const r = await this.resolveGuestTargetCoords(e.targetElement, i, t, { normX: 0.5, normY: 0.5 });
      await this.highlightIfEnabled(r.x, r.y, e.targetElement), await this.cdp.click(r.x, r.y), await y(100);
      const d = e.inputValue || "";
      d && (await this.cdp.typeText(d, 22), e.requiredAction === "run_command" && (await y(60), await this.cdp.pressKey("Enter")));
      return;
    }
    if (e.requiredAction === "key_combo" && e.inputValue) {
      const r = e.inputValue.split("+").map((d) => d.trim());
      await this.cdp.pressKeyCombo(r);
      return;
    }
    const s = await this.resolveGuestTargetCoords(e.targetElement, i, t, { normX: 0.5, normY: 0.5 });
    await this.highlightIfEnabled(s.x, s.y, e.targetElement), e.requiredAction === "double_click" ? await this.cdp.click(s.x, s.y, { clickCount: 2 }) : e.requiredAction === "right_click" ? await this.cdp.click(s.x, s.y, { button: "right" }) : await this.cdp.click(s.x, s.y);
  }
  async verifyTaskOutcome(e, t, i, s) {
    if (!this.boundTabId) return { ok: !1, reason: "No bound tab", evidence: "" };
    const o = await this.refreshActiveLab(this.boundTabId);
    if (!o) return { ok: !1, reason: "Could not read updated lab state", evidence: "" };
    switch (e.verificationMethod) {
      case "observation_check":
        return {
          ok: !0,
          reason: "Observed current laboratory state",
          evidence: `page=${o.currentPage}, screen=${this.screenState}`
        };
      case "dom_settings_dialog_open":
        return {
          ok: o.settingsDialogOpen,
          reason: o.settingsDialogOpen ? "Settings dialog opened" : "Settings dialog did not open",
          evidence: `settingsDialogOpen=${o.settingsDialogOpen}`,
          suggestedRecovery: "Click the Settings gear icon in the instructions pane."
        };
      case "dom_display_options_visible": {
        const a = o.hasTextSizeOption && o.hasColorModeOption;
        return {
          ok: a,
          reason: a ? "Verified text-size and color-mode options visible (left unchanged)" : "Display options not both visible in Settings dialog",
          evidence: `hasTextSizeOption=${o.hasTextSizeOption}, hasColorModeOption=${o.hasColorModeOption}`
        };
      }
      case "dom_settings_dialog_closed": {
        const a = !o.settingsDialogOpen && o.instructionsPaneVisible;
        return {
          ok: a,
          reason: a ? "Settings dialog closed and instructions pane restored" : "Settings dialog still open",
          evidence: `settingsDialogOpen=${o.settingsDialogOpen}, instructionsPaneVisible=${o.instructionsPaneVisible}`
        };
      }
      case "dom_page_incremented": {
        const a = !!(s && o.pageSignature !== s), r = o.currentPage > i || a;
        return {
          ok: r,
          reason: r ? `Advanced to next instruction page (page ${o.currentPage}/${o.totalPages})` : `Instructions pane remained on page ${o.currentPage}`,
          evidence: `page=${o.currentPage}/${o.totalPages}, contentChanged=${a}`
        };
      }
      case "dom_active_vm_matches": {
        const a = o.activeVm.toLowerCase() === e.targetVm.toLowerCase();
        return {
          ok: a,
          reason: a ? `Active VM is ${o.activeVm}` : `Active VM is ${o.activeVm}, expected ${e.targetVm}`,
          evidence: `activeVm=${o.activeVm}`
        };
      }
      case "dom_checkbox_checked": {
        const a = o.instructionBlocks.find(
          (d) => d.isCheckbox && d.text.toLowerCase().includes(e.originalInstruction.toLowerCase().slice(0, 20))
        ), r = !!(a != null && a.checked);
        return {
          ok: r,
          reason: r ? "Instruction checkbox confirmed checked" : "Checkbox did not become checked",
          evidence: `checked=${r}`
        };
      }
      default: {
        const a = await this.captureDesktopFrame();
        if (a && this.backendHealth.connected && this.settings.backendToken)
          try {
            const r = await this.backend.verifyTask({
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
            return e.requiredAction === "login_vm" && (r.verified ? this.vmManager.updateLoginState(e.targetVm, "logged_in") : this.vmManager.recordFailedLogin(e.targetVm)), {
              ok: r.verified,
              reason: r.reason,
              evidence: r.observed_evidence,
              suggestedRecovery: r.suggested_recovery ?? void 0
            };
          } catch (r) {
            return {
              ok: !1,
              reason: `Backend verification error: ${v(String(r))}`,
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
  async tryResolveVisualTargetOnly(e, t, i) {
    if (i && this.backendHealth.connected && this.settings.backendToken)
      try {
        const s = await this.backend.analyzeVision({
          image_base64: i.dataUrl,
          target_query: e,
          run_ocr: !0
        });
        if (s.matched_target)
          return re(
            { x: s.matched_target.center_x, y: s.matched_target.center_y },
            s.image_width,
            s.image_height,
            t,
            i.isFullTab
          );
      } catch {
        return null;
      }
    return null;
  }
  async resolveGuestTargetCoords(e, t, i, s) {
    const o = await this.tryResolveVisualTargetOnly(e, t, i);
    return o || O(s.normX, s.normY, t);
  }
  async highlightIfEnabled(e, t, i) {
    !this.settings.calibrationHighlightEnabled || !this.boundTabId || (await this.sendToTab(this.boundTabId, {
      type: "HIGHLIGHT_TARGET",
      x: e,
      y: t,
      label: i,
      durationMs: 700
    }).catch(() => {
    }), await y(160));
  }
  async captureDesktopFrame() {
    var e, t, i, s;
    if (!this.boundTabId) return null;
    try {
      const o = await this.sendToTab(this.boundTabId, { type: "CAPTURE_DESKTOP_CANVAS" });
      if (o != null && o.ok && o.dataUrl)
        return {
          dataUrl: o.dataUrl,
          width: o.width ?? ((e = this.lab) == null ? void 0 : e.desktopSurface.intrinsicWidth) ?? 1,
          height: o.height ?? ((t = this.lab) == null ? void 0 : t.desktopSurface.intrinsicHeight) ?? 1,
          isFullTab: !1
        };
    } catch {
    }
    if (this.cdp.isAttached)
      try {
        return {
          dataUrl: await this.cdp.captureScreenshotPng(),
          width: ((i = this.lab) == null ? void 0 : i.desktopSurface.viewportWidth) ?? 1280,
          height: ((s = this.lab) == null ? void 0 : s.desktopSurface.viewportHeight) ?? 800,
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
    return new Promise((i, s) => {
      chrome.tabs.sendMessage(e, t, (o) => {
        chrome.runtime.lastError ? s(new Error(chrome.runtime.lastError.message)) : i(o);
      });
    });
  }
  safeTransition(e, t) {
    try {
      this.fsm.transition(e, t);
    } catch {
      e === "STOPPED" ? this.fsm.forceStop(t) : this.fsm = new V(e);
    }
  }
  addLog(e, t, i, s) {
    this.logs.push({
      id: `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      timestamp: (/* @__PURE__ */ new Date()).toISOString(),
      action: v(e),
      target: v(t),
      verification: i,
      detail: s ? v(s) : void 0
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
    chrome.storage.local.set({ [C]: e }).catch(() => {
    });
  }
  emitSnapshot() {
    var e;
    (e = this.onSnapshotChanged) == null || e.call(this, this.getSnapshot());
  }
}
function _e(n) {
  chrome.runtime.sendMessage({ type: "ENGINE_SNAPSHOT", snapshot: n }).catch(() => {
  });
}
const p = new Ae(_e), ke = p.hydrate();
var R, Y;
(Y = (R = chrome.sidePanel) == null ? void 0 : R.setPanelBehavior) == null || Y.call(R, { openPanelOnActionClick: !0 }).catch(() => {
});
chrome.runtime.onInstalled.addListener(() => {
  var n, e;
  (e = (n = chrome.alarms) == null ? void 0 : n.create) == null || e.call(n, "labpilot_health_check", { periodInMinutes: 1 });
});
var B, z;
(z = (B = chrome.alarms) == null ? void 0 : B.onAlarm) == null || z.addListener((n) => {
  n.name === "labpilot_health_check" && p.checkBackendHealth();
});
var F, X;
(X = (F = chrome.commands) == null ? void 0 : F.onCommand) == null || X.addListener((n) => {
  var e, t;
  n === "emergency-stop" && (p.stop("Emergency stop keyboard shortcut triggered", !0), (t = (e = chrome.notifications) == null ? void 0 : e.create) == null || t.call(e, "labpilot_emergency_stop", {
    type: "basic",
    iconUrl: "icons/icon48.png",
    title: "LabPilot Emergency Stop",
    message: "Automation halted, inputs released, and debugger detached safely."
  }));
});
var W, Z;
(Z = (W = chrome.debugger) == null ? void 0 : W.onDetach) == null || Z.addListener((n, e) => {
  typeof n.tabId == "number" && p.handleDebuggerDetached(n.tabId, e);
});
chrome.runtime.onMessage.addListener((n, e, t) => ((async () => {
  var s;
  switch (await ke, n == null ? void 0 : n.type) {
    case "GET_STATE":
      return await p.refreshActiveLab(n.tabId), { ok: !0, snapshot: p.getSnapshot(), settings: p.getSettings() };
    case "REFRESH_LAB":
      return await p.refreshActiveLab(n.tabId), { ok: !0, snapshot: p.getSnapshot() };
    case "CHECK_BACKEND":
      return await p.checkBackendHealth(), { ok: !0, snapshot: p.getSnapshot() };
    case "SET_MODE":
      return p.setMode(n.mode), { ok: !0, snapshot: p.getSnapshot() };
    case "START_AUTOMATION":
      return { ok: !0, snapshot: await p.start(n.mode, n.tabId) };
    case "PAUSE_AUTOMATION":
      return { ok: !0, snapshot: await p.pause(n.reason) };
    case "RESUME_AUTOMATION":
      return { ok: !0, snapshot: await p.resume() };
    case "STOP_AUTOMATION":
      return { ok: !0, snapshot: await p.stop(n.reason || "Stopped by user", !!n.emergency) };
    case "EXECUTE_NEXT_STEP":
      return { ok: !0, snapshot: await p.executeSingleStep(n.tabId) };
    case "RETRY_FAILED_STEP":
      return { ok: !0, snapshot: await p.retryFailedStep() };
    case "REANALYZE_SCREEN":
      return { ok: !0, snapshot: await p.reanalyzeScreen(n.tabId) };
    case "RECALIBRATE_DESKTOP":
      return await p.recalibrateDesktop(n.tabId), { ok: !0, snapshot: p.getSnapshot() };
    case "RETURN_CONTROL":
      return { ok: !0, snapshot: await p.returnControlToUser() };
    case "APPROVE_PROPOSAL":
      return p.approvePendingAction(!!n.approved), { ok: !0, snapshot: p.getSnapshot() };
    case "GENERATE_REPORT":
      return { ok: !0, report: p.generateReport(), snapshot: p.getSnapshot() };
    case "GET_SETTINGS":
      return { ok: !0, settings: p.getSettings() };
    case "SAVE_SETTINGS":
      return { ok: !0, settings: await p.updateSettings(n.settings), snapshot: p.getSnapshot() };
    case "TEST_AI_CONNECTION":
      return { ok: !0, result: await p.testAiProviderConnection(n.aiConfig) };
    case "DESKTOP_LAYOUT_CHANGED":
      return (s = e.tab) != null && s.id && n.surface && p.handleLayoutChanged(n.surface), { ok: !0 };
    default:
      return { ok: !1, error: `Unknown message type: ${String(n == null ? void 0 : n.type)}` };
  }
})().then((s) => t(s)).catch((s) => t({ ok: !1, error: s instanceof Error ? s.message : String(s) })), !0));

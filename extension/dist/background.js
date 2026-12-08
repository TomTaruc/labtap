var ee = Object.defineProperty;
var te = (n, e, t) => e in n ? ee(n, e, { enumerable: !0, configurable: !0, writable: !0, value: t }) : n[e] = t;
var p = (n, e, t) => te(n, typeof e != "symbol" ? e + "" : e, t);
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
  "verify_lab_checks",
  "fill_instruction_input",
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
  for (const r of se)
    if (r.test(o)) {
      t.push("Action appears to target host OS or unauthorized browser surfaces outside the lab.");
      break;
    }
  for (const r of ne)
    if (r.test(o)) {
      s = !0, i.push("Potentially irreversible or assessed submission action detected; explicit confirmation required.");
      break;
    }
  if (n.targetCoords && e && e.detected && !["click_dom", "verify_dom", "navigate_next", "navigate_prev", "select_vm", "check_task", "verify_lab_checks", "fill_instruction_input"].includes(n.action)) {
    const r = e.viewportRect.x + e.iframeOffsetX, a = e.viewportRect.y + e.iframeOffsetY, d = r + e.viewportRect.width, l = a + e.viewportRect.height, { x: u, y: g } = n.targetCoords;
    (u < r || u > d || g < a || g > l) && t.push(
      `Target coordinates (${u}, ${g}) fall outside virtual desktop bounds [${r},${a}..${d},${l}].`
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
    p(this, "baseUrl");
    p(this, "token");
    p(this, "activeControllers", /* @__PURE__ */ new Set());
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
    const { method: i = "GET", body: s, timeoutMs: o = 15e3, requireAuth: r = !0 } = t, a = new AbortController();
    this.activeControllers.add(a);
    const d = setTimeout(() => a.abort(), o);
    try {
      const l = {
        "Content-Type": "application/json",
        "X-LabPilot-Extension-Version": "1.0.0"
      };
      r && this.token && (l.Authorization = `Bearer ${this.token}`);
      const u = await fetch(`${this.baseUrl}${e}`, {
        method: i,
        headers: l,
        body: s !== void 0 ? JSON.stringify(s) : void 0,
        signal: a.signal
      });
      if (!u.ok) {
        const g = await u.text().catch(() => "");
        throw new Error(`HTTP ${u.status}: ${g || u.statusText}`);
      }
      return await u.json();
    } finally {
      clearTimeout(d), this.activeControllers.delete(a);
    }
  }
  async checkHealth() {
    var t;
    const e = (/* @__PURE__ */ new Date()).toISOString();
    try {
      const i = await this.request("/health", { method: "GET", timeoutMs: 4e3, requireAuth: !1 });
      let s = "local_deterministic", o = !1;
      if (this.token)
        try {
          const r = await this.request("/capabilities", {
            method: "GET",
            timeoutMs: 4e3
          });
          o = !0, (t = r.ai_provider) != null && t.provider && (s = r.ai_provider.provider);
        } catch {
          o = !1;
        }
      return {
        connected: i.status === "ok",
        authenticated: o,
        url: this.baseUrl,
        version: i.version ?? null,
        ocrAvailable: !!i.ocr_available,
        ocrEngine: i.ocr_engine ?? "unavailable",
        opencvAvailable: !!i.opencv_available,
        visionProvider: s,
        lastCheckedAt: e,
        error: o ? null : "Backend token missing or invalid — paste token from backend/.labpilot_token in Settings."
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
    const g = i.viewportWidth > 0 ? i.viewportWidth / e : 1 / (i.devicePixelRatio || 1), T = i.viewportHeight > 0 ? i.viewportHeight / t : 1 / (i.devicePixelRatio || 1), S = n.x * g, h = n.y * T;
    return q({ x: S, y: h }, i);
  }
  const o = Math.max(0, Math.min(1, n.x / e)), r = Math.max(0, Math.min(1, n.y / t)), a = i.viewportRect.x + i.iframeOffsetX + i.letterbox.offsetX, d = i.viewportRect.y + i.iframeOffsetY + i.letterbox.offsetY, l = a + o * i.letterbox.contentWidth, u = d + r * i.letterbox.contentHeight;
  return q({ x: l, y: u }, i);
}
function x(n, e, t) {
  const i = Math.max(0, Math.min(1, n)), s = Math.max(0, Math.min(1, e)), o = t.viewportRect.x + t.iframeOffsetX + t.letterbox.offsetX, r = t.viewportRect.y + t.iframeOffsetY + t.letterbox.offsetY;
  return q(
    {
      x: o + i * t.letterbox.contentWidth,
      y: r + s * t.letterbox.contentHeight
    },
    t
  );
}
function q(n, e) {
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
  "for more information",
  "expand this hint",
  "collapse this hint"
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
], K = /(?:`([^`]+)`|"([^"]{1,80})"|'([^']{1,80})')/g, G = /([A-Za-z]:\\[^\s,;\\"']+|\/(?:etc|var|home|opt|usr|tmp|root)\/[^\s,;\\"']+)/g;
function H(n) {
  return n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
function pe(n) {
  const e = [
    ["powershell", "PowerShell"],
    ["command prompt", "Command Prompt"],
    ["cmd.exe", "Command Prompt"],
    ["terminal", "Linux Terminal"],
    ["bash", "Linux Terminal"],
    ["file explorer", "File Explorer"],
    ["notepad", "Notepad"],
    ["windows settings", "Windows Settings"],
    ["control panel", "Control Panel"],
    ["server manager", "Server Manager"],
    ["start menu", "Start Menu"],
    ["resources tab", "Skillable Resources"]
  ];
  for (const [t, i] of e)
    if (n.includes(t)) return i;
  return null;
}
function ge(n, e, t, i, s, o) {
  return e.isTextInput ? "fill_instruction_input" : e.isVerifyCheckbox || i && !e.isCheckbox ? "read" : e.isCheckbox ? "check_task" : n.includes("next") && (n.includes("button") || n.includes("page") || n.includes("click next")) ? "navigate_next" : n.includes("previous") && (n.includes("button") || n.includes("page")) ? "navigate_prev" : t && (n.includes("settings") || n.includes("gear")) ? "click_dom" : (n.includes("log in") || n.includes("login") || n.includes("sign in")) && n.includes("password") ? "login_vm" : /\b(?:switch\s+to|select\s+the\s+(?:vm|machine)|resources\s+tab)\b/i.test(n) ? "select_vm" : e.isCode || s && /\b(?:run|execute|command|terminal|powershell|prompt)\b/i.test(n) ? "run_command" : e.isTypeText ? /^(sudo|su|cd|ls|cat|grep|sed|awk|nano|vi|vim|ip|ifconfig|ipconfig|hostname|systemctl|service|curl|wget|ping|chmod|chown|mkdir|rm|cp|mv|echo|apt|yum|dnf|whoami|pwd|netstat|ss|ps|journalctl|tail|head|find)\b/i.test(n.trim()) ? "run_command" : "type_text" : o && /\b(?:type|enter|input)\b/i.test(n) ? "type_text" : n.includes("double-click") || n.includes("double click") ? "double_click" : n.includes("right-click") || n.includes("right click") ? "right_click" : /\b(?:open|launch|start)\s+(?:the\s+)?(?:powershell|command\s+prompt|cmd|terminal|bash|file\s+explorer|notepad|windows\s+settings|control\s+panel|server\s+manager|browser|start\s+menu)\b/i.test(n) ? "open_app" : /\b(?:click|select|press)\s+(?:the\s+)?["'`a-z]/i.test(n) && !/\b(?:in\s+this\s+lab|you\s+do\s+not\s+need|are\s+already\s+installed|will\s+be\s+accessed)\b/i.test(n) ? "click" : "read";
}
function me(n, e) {
  const t = [], i = /"([^"]{2,40})"|'([^']{2,40})'/g;
  let s;
  for (; (s = i.exec(n)) !== null; ) {
    const r = s[1] || s[2];
    r && !t.includes(r) && t.push(r);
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
  for (const [r, a] of o)
    e.includes(r) && !t.includes(a) && t.push(a);
  return t;
}
function fe(n) {
  const e = n.blocks.length > 0 ? [...n.blocks].sort((h, f) => h.order - f.order) : (n.rawText ?? "").split(/\r?\n/).map((h) => h.trim()).filter(Boolean).map((h, f) => ({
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
  ), s = i.toLowerCase(), o = ue.some((h) => h.test(t)), r = n.availableVms.map((h) => h.name), a = r.filter((h) => new RegExp(`\\b${H(h)}\\b`, "i").test(i)), d = he.some((h) => s.includes(h)), l = (d || a.length > 0) && !(o && !d && a.length === 0), u = [];
  let g = 0;
  for (const h of e) {
    const f = h.text.trim();
    if (!f) continue;
    g += 1;
    const c = f.toLowerCase(), w = ["h1", "h2", "h3", "h4"].includes(h.tag.toLowerCase()) || de.some((b) => c.startsWith(b)) || f.length < 4, I = [
      "optional",
      "if you wish",
      "if desired",
      "you may choose",
      "leave unchanged",
      "customize"
    ].some((b) => c.includes(b)), P = !h.isTextInput && (f.includes("?") || ["record the", "what is the", "enter the observed", "note the output", "answer:"].some(
      (b) => c.includes(b)
    )), k = P || ["verify", "observe", "confirm", "check that", "notice that"].some((b) => c.includes(b)), V = le.some((b) => c.includes(b)), v = [], _ = [];
    if (h.isCode || h.isTypeText)
      v.push(f), _.push(f);
    else {
      K.lastIndex = 0;
      let b;
      for (; (b = K.exec(f)) !== null; ) {
        const O = b[1] || b[2] || b[3];
        O && (_.push(O), ["run", "execute", "command", "terminal", "powershell", "prompt"].some(
          (J) => c.includes(J)
        ) && v.push(O));
      }
      for (G.lastIndex = 0; (b = G.exec(f)) !== null; )
        b[1] && !_.includes(b[1]) && _.push(b[1]);
    }
    let D = r.find((b) => new RegExp(`\\b${H(b)}\\b`, "i").test(f)) ?? null;
    !D && l && (D = a[0] ?? n.activeVm ?? null), u.push({
      stepIndex: g,
      originalInstruction: f,
      isOptional: I,
      isQuestion: P,
      requiresObservation: k,
      isExplanatoryOnly: w && !h.isCheckbox,
      isDestructive: V,
      targetVm: D,
      requiredApplication: pe(c),
      actionHint: ge(
        c,
        h,
        o,
        w,
        v.length > 0,
        _.length > 0
      ),
      exactValues: _,
      commands: v,
      uiTargets: me(f, c),
      prerequisites: g > 1 ? [g - 1] : [],
      alreadyCompleted: h.checked,
      isVerifyCheckbox: h.isVerifyCheckbox,
      domSelector: h.selector,
      nativeTypeButtonSelector: h.nativeTypeButtonSelector
    });
  }
  const T = u.filter((h) => !h.isExplanatoryOnly).length, S = o && !l ? `Page ${n.pageNumber}/${n.totalPages}: Instructions pane display settings (no VM login required)` : `Page ${n.pageNumber}/${n.totalPages}: ${T} actionable instruction step(s)`;
  return {
    pageNumber: n.pageNumber,
    totalPages: n.totalPages,
    summary: S,
    involvesVmInteraction: l,
    involvesPaneSettings: o,
    requiredVms: a,
    steps: u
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
function E(n, e = []) {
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
class M {
  constructor(e = "IDLE") {
    p(this, "_state");
    p(this, "_history", []);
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
function we(n, e = Q) {
  const t = Math.max(1, n), i = e.baseDelayMs * Math.pow(2, t - 1);
  return Math.min(e.maxDelayMs, i);
}
function ve(n, e = Q) {
  return n >= e.maxAttempts;
}
function Te(n) {
  var f;
  const { parsed: e, activeVm: t, availableVms: i, vmScreenState: s, checkYourWork: o } = n, r = n.hasNextPage ?? e.pageNumber < e.totalPages, a = [], d = [], l = e.pageNumber;
  if (e.involvesPaneSettings && !e.involvesVmInteraction) {
    const c = `p${l}-open-settings`, w = `p${l}-verify-display-options`, I = `p${l}-close-settings`, P = `p${l}-next-page`;
    return a.push({
      taskId: c,
      instructionPage: l,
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
      taskId: w,
      instructionPage: l,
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
      taskId: I,
      instructionPage: l,
      originalInstruction: "Close the Settings dialog and verify the instructions pane is restored.",
      targetVm: "instructions_pane",
      requiredApplication: "Skillable Instructions Pane",
      requiredAction: "click_dom",
      targetElement: "Close Settings button",
      expectedResult: "Settings dialog is closed and instructions pane is restored",
      verificationMethod: "dom_settings_dialog_closed",
      dependencies: [w],
      status: "pending",
      retryCount: 0,
      confidence: 0.98,
      requiresConfirmation: !1,
      isOptional: !1,
      domSelector: "[data-labpilot='settings-close'], .settings-dialog button[aria-label*='Close' i], #closeSettingsBtn"
    }), r && a.push({
      taskId: P,
      instructionPage: l,
      originalInstruction: `Click Next to proceed from page ${l} to page ${l + 1}.`,
      targetVm: "instructions_pane",
      requiredApplication: "Skillable Instructions Pane",
      requiredAction: "navigate_next",
      targetElement: "Next button",
      expectedResult: `Page advances beyond page ${l}`,
      verificationMethod: "dom_page_incremented",
      dependencies: [I],
      status: "pending",
      retryCount: 0,
      confidence: 0.98,
      requiresConfirmation: !1,
      isOptional: !1,
      domSelector: "[data-labpilot='next-page'], button.next-page, #nextPageBtn"
    }), s === "login_screen" && d.push(
      "Administrator login screen is visible, but current instruction only targets the instructions pane; skipping VM login."
    ), {
      tasks: a,
      nextProposal: U(
        a[0],
        "Current instruction is about changing instructions pane display via Settings gear; VM login is not required."
      ),
      warnings: d
    };
  }
  let u = null, g = t || ((f = i[0]) == null ? void 0 : f.name) || "current_lab_vm", T = !1, S = !1;
  if (e.involvesVmInteraction && e.requiredVms.length > 0) {
    const c = e.requiredVms[0];
    if (c.toLowerCase() !== g.toLowerCase()) {
      const w = `p${l}-select-vm-${c}`;
      a.push({
        taskId: w,
        instructionPage: l,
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
      }), u = w, g = c, T = !0;
    }
  }
  if (e.involvesVmInteraction && s === "login_screen") {
    const c = `p${l}-login-${g}`;
    a.push({
      taskId: c,
      instructionPage: l,
      originalInstruction: `Sign in to ${g} using lab-supplied credentials.`,
      targetVm: g,
      requiredApplication: "Guest OS Login Screen",
      requiredAction: "login_vm",
      targetElement: "Password field",
      expectedResult: "Guest desktop becomes visible after sign-in",
      verificationMethod: "vision_desktop_ready",
      dependencies: u ? [u] : [],
      status: "pending",
      retryCount: 0,
      confidence: 0.9,
      requiresConfirmation: !1,
      isOptional: !1
    }), u = c, S = !0;
  }
  const h = /* @__PURE__ */ new Set();
  for (const c of e.steps) {
    if (c.isExplanatoryOnly || c.alreadyCompleted || c.actionHint === "read" || c.isVerifyCheckbox || c.isOptional && !c.isQuestion || c.actionHint === "navigate_next" || S && c.actionHint === "login_vm" || T && c.actionHint === "select_vm" && (!c.targetVm || c.targetVm.toLowerCase() === g.toLowerCase()))
      continue;
    const w = `p${l}-s${c.stepIndex}`, I = c.targetVm || (e.involvesVmInteraction ? g : "instructions_pane"), P = c.uiTargets[0] || c.requiredApplication || "active_window";
    let k = c.commands[0] ?? c.exactValues[0];
    if (!k && c.actionHint === "open_app" && c.requiredApplication && (k = c.requiredApplication), (c.actionHint === "run_command" || c.actionHint === "type_text") && !k)
      continue;
    if ((c.actionHint === "run_command" || c.actionHint === "type_text") && k) {
      const _ = `${I.toLowerCase()}::${k.trim()}`;
      if (h.has(_)) continue;
      h.add(_);
    }
    const V = c.isDestructive || c.isQuestion;
    let v = "vision_visual_and_ocr";
    c.actionHint === "select_vm" ? v = "dom_active_vm_matches" : c.actionHint === "login_vm" ? v = "vision_desktop_ready" : c.actionHint === "check_task" ? v = "dom_checkbox_checked" : c.actionHint === "fill_instruction_input" ? v = "dom_input_filled" : c.actionHint === "inspect_result" && (v = "observation_check"), a.push({
      taskId: w,
      instructionPage: l,
      originalInstruction: c.originalInstruction,
      targetVm: c.actionHint === "fill_instruction_input" ? g : I,
      requiredApplication: c.actionHint === "fill_instruction_input" ? "Terminal + Instructions Textbox" : c.requiredApplication || (e.involvesVmInteraction ? "Guest OS" : "Instructions Pane"),
      requiredAction: c.actionHint,
      targetElement: c.actionHint === "fill_instruction_input" ? "Instruction textbox" : P,
      inputValue: k,
      expectedResult: c.actionHint === "run_command" ? "Command executes cleanly in terminal without errors" : c.actionHint === "open_app" ? `${c.requiredApplication || "Application"} opens on guest desktop` : c.actionHint === "check_task" ? "Instruction checkbox is checked" : c.actionHint === "fill_instruction_input" ? "Observed value from VM is entered into the instruction textbox" : c.actionHint === "inspect_result" ? "Observed state recorded from lab environment" : "Expected UI state is visible",
      verificationMethod: v,
      dependencies: u ? [u] : [],
      status: "pending",
      retryCount: 0,
      confidence: c.isQuestion ? 0.78 : 0.9,
      requiresConfirmation: V,
      isOptional: c.isOptional,
      domSelector: c.domSelector,
      nativeTypeButtonSelector: c.nativeTypeButtonSelector
    }), u = w;
  }
  if (o != null && o.hasVerifyButton && (o.total === 0 || o.passed < o.total)) {
    const c = `p${l}-verify-checks`;
    a.push({
      taskId: c,
      instructionPage: l,
      originalInstruction: `Click Verify under 'Check your work' and confirm all ${o.total || "lab"} requirement checks pass before proceeding.`,
      targetVm: "instructions_pane",
      requiredApplication: "Skillable Check Your Work",
      requiredAction: "verify_lab_checks",
      targetElement: "Verify button",
      expectedResult: "All 'Check your work' requirements are checked and verified",
      verificationMethod: "dom_all_checks_passed",
      dependencies: u ? [u] : [],
      status: "pending",
      retryCount: 0,
      confidence: 0.97,
      requiresConfirmation: !1,
      isOptional: !1
    }), u = c;
  }
  return r && !a.some((c) => c.requiredAction === "navigate_next") && a.push({
    taskId: `p${l}-next-page`,
    instructionPage: l,
    originalInstruction: "Click Next to proceed to the next instruction page.",
    targetVm: "instructions_pane",
    requiredApplication: "Skillable Instructions Pane",
    requiredAction: "navigate_next",
    targetElement: "Next button",
    expectedResult: "Instructions pane advances to the next page",
    verificationMethod: "dom_page_incremented",
    dependencies: u ? [u] : [],
    status: "pending",
    retryCount: 0,
    confidence: 0.96,
    requiresConfirmation: !1,
    isOptional: !1,
    domSelector: "[data-labpilot='next-page'], button.next-page, #nextPageBtn"
  }), {
    tasks: a,
    nextProposal: a[0] ? U(a[0], "Next verified planned step on current instruction page.") : null,
    warnings: d
  };
}
function U(n, e) {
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
const $ = {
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
function A(n) {
  return new Promise((e) => setTimeout(e, n));
}
class Se {
  constructor() {
    p(this, "attachedTabId", null);
    p(this, "heldKeys", []);
    p(this, "mousePressedAt", null);
    p(this, "aborted", !1);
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
      chrome.debugger.sendCommand({ tabId: e }, t, i, (r) => {
        chrome.runtime.lastError ? o(new Error(chrome.runtime.lastError.message)) : s(r);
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
    await this.moveMouse(e, t), await A(30);
    for (let r = 1; r <= o; r++)
      this.mousePressedAt = { x: e, y: t, button: s }, await this.send("Input.dispatchMouseEvent", {
        type: "mousePressed",
        x: e,
        y: t,
        button: s,
        clickCount: r
      }), await A(35), await this.send("Input.dispatchMouseEvent", {
        type: "mouseReleased",
        x: e,
        y: t,
        button: s,
        clickCount: r
      }), this.mousePressedAt = null, r < o && await A(55);
  }
  async drag(e, t, i, s, o = 10) {
    await this.moveMouse(e, t), this.mousePressedAt = { x: e, y: t, button: "left" }, await this.send("Input.dispatchMouseEvent", {
      type: "mousePressed",
      x: e,
      y: t,
      button: "left",
      clickCount: 1
    });
    for (let r = 1; r <= o; r++) {
      const a = e + (i - e) * r / o, d = t + (s - t) * r / o;
      await this.send("Input.dispatchMouseEvent", {
        type: "mouseMoved",
        x: a,
        y: d,
        button: "left",
        buttons: 1
      }), await A(20);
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
    const t = $[e] ?? this.charToKeySpec(e);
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
    }), await A(20), await this.send("Input.dispatchKeyEvent", {
      type: "keyUp",
      key: t.key,
      code: t.code,
      windowsVirtualKeyCode: t.windowsVirtualKeyCode,
      nativeVirtualKeyCode: t.windowsVirtualKeyCode
    }), this.heldKeys = this.heldKeys.filter((i) => i !== t);
  }
  async pressKeyCombo(e) {
    const t = e.map((s) => $[s] ?? this.charToKeySpec(s));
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
      }), await A(20);
    for (const s of [...t].reverse())
      await this.send("Input.dispatchKeyEvent", {
        type: "keyUp",
        key: s.key,
        code: s.code,
        windowsVirtualKeyCode: s.windowsVirtualKeyCode,
        modifiers: i
      }), this.heldKeys = this.heldKeys.filter((o) => o !== s), await A(15);
  }
  /**
   * Types text reliably into streamed remote desktops using character-by-character
   * keyDown/char/keyUp with explicit ShiftLeft press/release for uppercase & shifted symbols
   * (e.g., Passw0rd!) so HTML5 RDP/VNC/Hyper-V keyboard handlers never drop Shift.
   */
  async typeText(e, t = 32) {
    const i = $.Shift;
    for (const s of e) {
      if (this.aborted)
        throw new Error("Text typing cancelled by emergency stop.");
      if (s === `
` || s === "\r") {
        await this.pressKey("Enter");
        continue;
      }
      const o = this.charToKeySpec(s), r = /[A-Z~!@#$%^&*()_+{}|:"<>?]/.test(s), a = r ? 8 : 0;
      r && (this.heldKeys.push(i), await this.send("Input.dispatchKeyEvent", {
        type: "rawKeyDown",
        key: i.key,
        code: i.code,
        windowsVirtualKeyCode: i.windowsVirtualKeyCode,
        modifiers: 8
      })), await this.send("Input.dispatchKeyEvent", {
        type: "rawKeyDown",
        key: s,
        code: o.code,
        windowsVirtualKeyCode: o.windowsVirtualKeyCode,
        modifiers: a
      }), await this.send("Input.dispatchKeyEvent", {
        type: "char",
        text: s,
        unmodifiedText: s,
        key: s,
        code: o.code,
        windowsVirtualKeyCode: o.windowsVirtualKeyCode,
        modifiers: a
      }), await this.send("Input.dispatchKeyEvent", {
        type: "keyUp",
        key: s,
        code: o.code,
        windowsVirtualKeyCode: o.windowsVirtualKeyCode,
        modifiers: a
      }), r && (await this.send("Input.dispatchKeyEvent", {
        type: "keyUp",
        key: i.key,
        code: i.code,
        windowsVirtualKeyCode: i.windowsVirtualKeyCode,
        modifiers: 0
      }), this.heldKeys = this.heldKeys.filter((d) => d !== i)), t > 0 && await A(t);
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
const B = 2;
class Ee {
  constructor() {
    p(this, "vms", /* @__PURE__ */ new Map());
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
    const s = i.failedLoginAttempts >= B;
    return s && (i.loginState = "locked"), { lockedOut: s, attempts: i.failedLoginAttempts };
  }
  canAttemptLogin(e) {
    const t = this.getVm(e);
    return t ? (t.failedLoginAttempts ?? 0) >= B ? {
      allowed: !1,
      reason: `Login halted for ${t.name} after ${t.failedLoginAttempts} failed attempts to prevent account lockout.`
    } : { allowed: !0 } : { allowed: !0 };
  }
}
const R = "labpilot_checkpoint_v1", L = "labpilot_settings_v1", C = {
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
class _e {
  constructor(e) {
    p(this, "fsm", new M("IDLE"));
    p(this, "mode", "FULL_AUTOMATION");
    p(this, "settings", { ...C, aiConfig: { ...C.aiConfig } });
    p(this, "backend", new oe(C.backendUrl, C.backendToken));
    p(this, "cdp", new Se());
    p(this, "vmManager", new Ee());
    p(this, "sessionId", null);
    p(this, "boundTabId", null);
    p(this, "lab", null);
    p(this, "lastSurface", null);
    p(this, "tasks", []);
    p(this, "plannedPageSignature", null);
    p(this, "currentTaskId", null);
    p(this, "pendingProposal", null);
    p(this, "pendingApprovalReason", null);
    p(this, "screenState", "unknown");
    p(this, "lastError", null);
    p(this, "recommendedSolution", null);
    p(this, "calibrationStatus", "uncalibrated");
    p(this, "report", null);
    p(this, "logs", []);
    p(this, "pagesProcessed", /* @__PURE__ */ new Set());
    p(this, "backendHealth", {
      connected: !1,
      url: C.backendUrl,
      version: null,
      ocrAvailable: !1,
      ocrEngine: "unavailable",
      opencvAvailable: !1,
      visionProvider: "offline",
      lastCheckedAt: null,
      error: "Not checked yet"
    });
    p(this, "stopRequested", !1);
    p(this, "pauseRequested", !1);
    p(this, "loopRunning", !1);
    p(this, "approvalResolver", null);
    p(this, "onSnapshotChanged");
    this.onSnapshotChanged = e;
  }
  async hydrate() {
    try {
      const e = await chrome.storage.local.get([L, R]);
      if (e[L]) {
        const t = e[L];
        this.settings = {
          ...C,
          ...t,
          aiConfig: { ...C.aiConfig, ...t.aiConfig ?? {} }
        }, this.backend.configure(this.settings.backendUrl, this.settings.backendToken);
      }
      if (e[R]) {
        const t = e[R];
        t.mode && (this.mode = t.mode), Array.isArray(t.tasks) && (this.tasks = t.tasks), Array.isArray(t.logs) && (this.logs = t.logs.slice(-80)), Array.isArray(t.pagesProcessed) && (this.pagesProcessed = new Set(t.pagesProcessed)), t.sessionId && (this.sessionId = t.sessionId), t.state && ["ANALYZING", "PLANNING", "EXECUTING", "WAITING", "VERIFYING", "RETRYING"].includes(t.state) && (this.fsm = new M("PAUSED"), this.addLog("Service worker restored", "Session checkpoint", "info", "Resumed safely in PAUSED state after worker restart."));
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
    }, this.backend.configure(this.settings.backendUrl, this.settings.backendToken), await chrome.storage.local.set({ [L]: this.settings }).catch(() => {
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
    if (this.mode = e, this.addLog("Mode changed", e, "info"), e === "FULL_AUTOMATION" && this.approvalResolver) {
      const t = this.approvalResolver;
      this.approvalResolver = null, this.pendingProposal = null, this.pendingApprovalReason = null, t(!0);
    }
    this.persistCheckpoint(), this.emitSnapshot();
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
      const s = x(0.5, 0.5, i);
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
        this.sessionId = `local_${Date.now()}`, this.addLog("Backend session fallback", "Local engine", "warning", E(String(s)));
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
    const e = this.tasks.filter((r) => r.status === "verified").length, t = this.tasks.filter((r) => r.status === "failed").length, i = this.tasks.filter((r) => r.status === "needs_review").length, s = this.tasks.filter((r) => r.status === "pending" || r.status === "in_progress").length;
    return this.report = {
      generatedAt: (/* @__PURE__ */ new Date()).toISOString(),
      labTitle: ((o = this.lab) == null ? void 0 : o.labTitle) ?? "Unknown Laboratory",
      pagesProcessed: Array.from(this.pagesProcessed).sort((r, a) => r - a),
      verifiedCount: e,
      failedCount: t,
      needsReviewCount: i,
      remainingCount: s,
      tasks: this.tasks.map((r) => ({
        taskId: r.taskId,
        page: r.instructionPage,
        instruction: E(r.originalInstruction),
        status: r.status,
        evidence: r.observedEvidence ? E(r.observedEvidence) : void 0,
        error: r.errorInfo ? E(r.errorInfo) : void 0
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
          const t = E(e instanceof Error ? e.message : String(e));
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
    try {
      const r = await this.sendToTab(this.boundTabId, {
        type: "EXPAND_INSTRUCTION_HINTS"
      });
      r != null && r.expanded && r.expanded > 0 && (await y(250), await this.refreshActiveLab(this.boundTabId), this.addLog("Expanded hints", `${r.expanded} hint panel(s)`, "info"));
    } catch {
    }
    if (!this.lab) return;
    const e = await this.captureDesktopFrame();
    if (e && this.backendHealth.connected && this.settings.backendToken)
      try {
        const r = await this.backend.analyzeVision({
          image_base64: e.dataUrl,
          os_hint: ((o = this.lab.availableVms.find((a) => {
            var d;
            return a.name === ((d = this.lab) == null ? void 0 : d.activeVm);
          })) == null ? void 0 : o.osType) ?? "unknown",
          run_ocr: !0
        });
        this.screenState = r.screen_state, r.is_login_screen ? this.vmManager.updateLoginState(this.lab.activeVm, "login_screen") : (r.screen_state === "desktop_ready" || r.screen_state === "terminal_active") && this.vmManager.updateLoginState(this.lab.activeVm, "logged_in");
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
    }), i = Te({
      parsed: t,
      activeVm: this.lab.activeVm,
      availableVms: this.lab.availableVms,
      vmScreenState: this.screenState,
      hasNextPage: this.lab.hasNextPage,
      checkYourWork: this.lab.checkYourWork
    }), s = this.tasks.filter(
      (r) => r.status === "verified" && r.instructionPage !== this.lab.currentPage
    );
    this.tasks = [...s, ...i.tasks], this.plannedPageSignature = this.lab.pageSignature, this.pagesProcessed.add(this.lab.currentPage), this.pendingProposal = i.nextProposal;
    for (const r of i.warnings)
      this.addLog("Planner notice", `Page ${this.lab.currentPage}`, "info", r);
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
    const i = U(e, e.originalInstruction), s = ae(i, this.lab.desktopSurface);
    if (!s.valid)
      return e.status = "failed", e.errorInfo = s.errors.join("; "), this.lastError = e.errorInfo, this.safeTransition("NEEDS_USER_INPUT", "Action blocked by safety validator"), this.addLog("Blocked unsafe action", e.targetElement, "failed", e.errorInfo), !1;
    if (!t && (this.mode === "ASSISTED_AUTOMATION" || s.requiresConfirmation || e.requiresConfirmation)) {
      this.pendingProposal = i, this.pendingApprovalReason = s.requiresConfirmation ? "Confirmation required for sensitive/graded/destructive action." : "Assisted mode: approve proposed action to execute.", this.safeTransition("NEEDS_USER_INPUT", "Awaiting user approval"), this.emitSnapshot();
      const a = await new Promise((d) => {
        this.approvalResolver = d;
      });
      if (this.pendingProposal = null, this.pendingApprovalReason = null, !a || this.stopRequested)
        return e.status = "pending", this.stopRequested || this.safeTransition("PAUSED", "Action not approved"), !1;
    }
    const r = Math.max(1, this.settings.maxRetriesPerTask);
    for (; e.retryCount < r && !this.stopRequested && !this.pauseRequested; ) {
      this.safeTransition("EXECUTING", e.targetElement), this.emitSnapshot();
      const a = await this.captureDesktopFrame(), d = this.lab.currentPage, l = this.lab.pageSignature;
      try {
        await this.performTaskAction(e, a);
      } catch (g) {
        e.errorInfo = E(g instanceof Error ? g.message : String(g));
      }
      if (this.stopRequested) return !1;
      this.safeTransition("WAITING", "Waiting for expected result"), this.emitSnapshot(), await y(350), this.safeTransition("VERIFYING", e.verificationMethod), this.emitSnapshot();
      const u = await this.verifyTaskOutcome(e, a, d, l);
      if (u.ok)
        return e.status = "verified", e.errorInfo = void 0, e.observedEvidence = u.evidence, this.addLog(e.requiredAction, e.targetElement, "verified", u.evidence), !0;
      if (e.retryCount += 1, e.errorInfo = u.reason, this.addLog(
        `Retry ${e.retryCount}/${r}`,
        e.targetElement,
        "warning",
        u.reason
      ), ve(e.retryCount, { maxAttempts: r }))
        return e.status = "failed", this.lastError = `Failed after ${e.retryCount} attempts: ${u.reason}`, this.recommendedSolution = u.suggestedRecovery || "Verify the guest VM state manually, recalibrate desktop, and click Retry Failed Step.", this.safeTransition("NEEDS_USER_INPUT", "Max retries reached"), this.addLog(e.requiredAction, e.targetElement, "failed", this.lastError), !1;
      this.safeTransition("RETRYING", `Backoff retry #${e.retryCount}`), this.emitSnapshot(), await y(we(e.retryCount));
    }
    return !1;
  }
  async performTaskAction(e, t) {
    var o, r;
    if (!this.boundTabId || !this.lab) throw new Error("No bound lab tab.");
    if (e.requiredAction === "click_dom" || e.requiredAction === "navigate_next" || e.requiredAction === "navigate_prev") {
      let a;
      e.requiredAction === "navigate_next" ? a = "next-page" : e.requiredAction === "navigate_prev" ? a = "prev-page" : e.verificationMethod === "dom_settings_dialog_open" || /settings\s*gear/i.test(e.targetElement) ? a = "settings-gear" : (e.verificationMethod === "dom_settings_dialog_closed" || /close\s*settings/i.test(e.targetElement)) && (a = "settings-close");
      const d = e.domSelector || (e.requiredAction === "navigate_next" ? "[data-labpilot='next-page'], #nextPageBtn, button.next-page" : "[data-labpilot='prev-page'], #prevPageBtn, button.prev-page"), l = await this.sendToTab(this.boundTabId, {
        type: "EXECUTE_DOM_CLICK",
        selector: d,
        semanticTarget: a
      });
      if (!(l != null && l.ok)) throw new Error((l == null ? void 0 : l.error) || `DOM click failed for ${e.targetElement}`);
      return;
    }
    if (e.requiredAction === "verify_dom" || e.requiredAction === "read" || e.requiredAction === "inspect_result") {
      await this.refreshActiveLab(this.boundTabId);
      return;
    }
    if (e.requiredAction === "select_vm") {
      const a = await this.sendToTab(this.boundTabId, {
        type: "SELECT_VM",
        vmName: e.inputValue || e.targetVm
      });
      if (!(a != null && a.ok)) throw new Error((a == null ? void 0 : a.error) || `Unable to select VM ${e.targetVm}`);
      return;
    }
    if (e.requiredAction === "check_task") {
      const a = await this.sendToTab(this.boundTabId, {
        type: "CHECK_INSTRUCTION_BOX",
        selector: e.domSelector,
        textHint: e.originalInstruction
      });
      if (!(a != null && a.ok)) throw new Error((a == null ? void 0 : a.error) || "Unable to check instruction box");
      return;
    }
    if (e.requiredAction === "verify_lab_checks") {
      const a = await this.sendToTab(this.boundTabId, {
        type: "CLICK_VERIFY_BUTTON"
      });
      if (!(a != null && a.ok)) throw new Error((a == null ? void 0 : a.error) || "Unable to click Skillable Verify button");
      await y(3500);
      return;
    }
    const i = this.lab.desktopSurface;
    if (!i.detected)
      throw new Error("Virtual desktop surface not detected. Click Recalibrate Desktop.");
    if (await this.cdp.attach(this.boundTabId), e.requiredAction === "login_vm") {
      const a = this.vmManager.canAttemptLogin(e.targetVm);
      if (!a.allowed)
        throw new Error(a.reason);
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
      if (!((r = l == null ? void 0 : l.credential) != null && r.password))
        throw new Error("No lab-supplied password found in Resources tab. LabPilot never invents passwords.");
      await this.cdp.typeText(l.credential.password, 28), await y(100), await this.cdp.pressKey("Enter");
      return;
    }
    if (e.requiredAction === "open_app") {
      const a = await this.tryResolveVisualTargetOnly(e.targetElement, i, t);
      if (a) {
        await this.highlightIfEnabled(a.x, a.y, e.targetElement), await this.cdp.click(a.x, a.y, { clickCount: 2 });
        return;
      }
      const d = this.lab.availableVms.find((T) => T.name.toLowerCase() === e.targetVm.toLowerCase()), l = (d == null ? void 0 : d.osType) === "linux" || /kali|linux|ubuntu|centos/i.test(`${this.lab.activeVm} ${e.targetVm}`), u = x(0.5, 0.5, i);
      await this.highlightIfEnabled(u.x, u.y, `Launch ${e.requiredApplication}`), await this.cdp.click(u.x, u.y), await y(150);
      const g = (e.inputValue || e.requiredApplication || e.targetElement || "").trim();
      if (l)
        return /terminal|bash/i.test(g), void 0;
      if (!g || /skillable|settings/i.test(g) && !/windows\s+settings/i.test(g))
        return;
      await this.cdp.pressKeyCombo(["Control", "Escape"]), await y(650), /start\s*menu/i.test(g) || (await this.cdp.typeText(g, 30), await y(550), await this.cdp.pressKey("Enter"));
      return;
    }
    if (e.requiredAction === "fill_instruction_input") {
      if (!e.domSelector)
        throw new Error("Instruction textbox selector not found.");
      const a = e.originalInstruction.toLowerCase(), d = this.lab.availableVms.find((f) => f.name.toLowerCase() === e.targetVm.toLowerCase()), l = (d == null ? void 0 : d.osType) === "linux" || /kali|linux|ubuntu|centos/i.test(this.lab.activeVm);
      let u = "";
      if (/ipv4|ip\s*address|manager.*address/i.test(a) ? u = l ? "hostname -I" : "ipconfig" : /hostname|computer\s*name/i.test(a) ? u = "hostname" : /username|current\s*user|whoami/i.test(a) && (u = "whoami"), u) {
        const f = x(0.45, 0.45, i);
        await this.highlightIfEnabled(f.x, f.y, `Query terminal: ${u}`), await this.cdp.click(f.x, f.y), await y(120), await this.cdp.typeText(u, 25), await y(80), await this.cdp.pressKey("Enter"), await y(950);
      }
      if (!this.backendHealth.connected || !this.settings.backendToken)
        throw new Error(
          "Local CV/OCR backend is offline — start scripts\\start-backend.bat and set the token in Settings so LabPilot can read the terminal output and fill this textbox (LabPilot never fabricates answers)."
        );
      const g = await this.captureDesktopFrame();
      if (!g)
        throw new Error("Unable to capture guest desktop frame for OCR observation.");
      const T = await this.backend.extractOcr(g.dataUrl), S = this.extractObservedAnswer(a, T.full_text);
      if (!S)
        throw new Error(
          "Could not locate expected observed value in guest terminal OCR output. Check terminal output and enter value manually."
        );
      const h = await this.sendToTab(this.boundTabId, {
        type: "FILL_INSTRUCTION_INPUT",
        selector: e.domSelector,
        value: S
      });
      if (!(h != null && h.ok))
        throw new Error((h == null ? void 0 : h.error) || "Failed to fill instruction textbox.");
      e.inputValue = S;
      return;
    }
    if (e.requiredAction === "run_command" || e.requiredAction === "type_text") {
      const a = await this.resolveGuestTargetCoords(e.targetElement, i, t, { normX: 0.45, normY: 0.45 });
      await this.highlightIfEnabled(a.x, a.y, e.targetElement), await this.cdp.click(a.x, a.y), await y(120);
      const d = e.inputValue || "";
      let l = !1;
      if (e.nativeTypeButtonSelector)
        try {
          const u = await this.sendToTab(this.boundTabId, {
            type: "EXECUTE_DOM_CLICK",
            selector: e.nativeTypeButtonSelector
          });
          u != null && u.ok && (l = !0, await y(350));
        } catch {
          l = !1;
        }
      !l && d && await this.cdp.typeText(d, 32), d && (e.requiredAction === "run_command" || this.screenState === "terminal_active" || /kali|linux|ubuntu|terminal|powershell|cmd|sudo|password|passw0rd/i.test(
        `${this.lab.activeVm} ${e.originalInstruction} ${d}`
      )) && (await y(110), await this.cdp.pressKey("Enter"), /^(sudo|su|systemctl)\b/i.test(d.trim()) && await y(850));
      return;
    }
    if (e.requiredAction === "key_combo" && e.inputValue) {
      const a = e.inputValue.split("+").map((d) => d.trim());
      await this.cdp.pressKeyCombo(a);
      return;
    }
    const s = await this.resolveGuestTargetCoords(e.targetElement, i, t, { normX: 0.5, normY: 0.5 });
    await this.highlightIfEnabled(s.x, s.y, e.targetElement), e.requiredAction === "double_click" ? await this.cdp.click(s.x, s.y, { clickCount: 2 }) : e.requiredAction === "right_click" ? await this.cdp.click(s.x, s.y, { button: "right" }) : await this.cdp.click(s.x, s.y);
  }
  async verifyTaskOutcome(e, t, i, s) {
    var r;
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
        const a = !!(s && o.pageSignature !== s), d = o.currentPage > i || a;
        return {
          ok: d,
          reason: d ? `Advanced to next instruction page (page ${o.currentPage}/${o.totalPages})` : `Instructions pane remained on page ${o.currentPage}`,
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
          (l) => l.isCheckbox && l.text.toLowerCase().includes(e.originalInstruction.toLowerCase().slice(0, 20))
        ), d = !!(a != null && a.checked);
        return {
          ok: d,
          reason: d ? "Instruction checkbox confirmed checked" : "Checkbox did not become checked",
          evidence: `checked=${d}`
        };
      }
      case "dom_input_filled": {
        const a = o.instructionBlocks.find(
          (u) => u.isTextInput && (!e.domSelector || u.selector === e.domSelector)
        ), d = ((r = a == null ? void 0 : a.inputValue) == null ? void 0 : r.trim()) || "", l = d.length > 0;
        return {
          ok: l,
          reason: l ? `Entered observed value '${d}' into instruction textbox` : "Instruction textbox is still empty",
          evidence: `textboxValue=${d || "(empty)"}`
        };
      }
      case "dom_all_checks_passed": {
        const a = o.checkYourWork;
        if (!a || a.total === 0)
          return {
            ok: !0,
            reason: "Verify clicked; no unchecked requirements detected.",
            evidence: "verify_clicked=true"
          };
        const d = a.uncheckedLabels.length === 0 && a.passed >= a.total;
        return {
          ok: d,
          reason: d ? `All ${a.passed}/${a.total} 'Check your work' requirements verified!` : `${a.uncheckedLabels.length} of ${a.total} requirement(s) not yet verified: ${a.uncheckedLabels.join(" | ")}`,
          evidence: `passed=${a.passed}/${a.total}`,
          suggestedRecovery: d ? void 0 : `Complete remaining unmet checks before clicking Next: ${a.uncheckedLabels.join("; ")}`
        };
      }
      default: {
        const a = await this.captureDesktopFrame();
        if (a && this.backendHealth.connected && this.settings.backendToken)
          try {
            const d = await this.backend.verifyTask({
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
            return e.requiredAction === "login_vm" && (d.verified ? this.vmManager.updateLoginState(e.targetVm, "logged_in") : this.vmManager.recordFailedLogin(e.targetVm)), {
              ok: d.verified,
              reason: d.reason,
              evidence: d.observed_evidence,
              suggestedRecovery: d.suggested_recovery ?? void 0
            };
          } catch (d) {
            return {
              ok: !1,
              reason: `Backend verification error: ${E(String(d))}`,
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
  extractObservedAnswer(e, t) {
    if (!t.trim()) return null;
    if (/ipv4|ip\s*address|manager.*address/i.test(e)) {
      const o = (t.match(/\b(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)\b/g) ?? []).filter(
        (r) => !r.startsWith("127.") && !r.startsWith("255.") && !r.endsWith(".255") && r !== "0.0.0.0"
      );
      return o.length > 0 ? o[o.length - 1] : null;
    }
    const i = t.split(/\r?\n/).map((s) => s.trim()).filter((s) => s.length > 0 && !s.endsWith("$") && !s.endsWith("#") && !s.endsWith(">"));
    return i.length > 0 ? i[i.length - 1] : null;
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
    return o || x(s.normX, s.normY, t);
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
      e === "STOPPED" ? this.fsm.forceStop(t) : this.fsm = new M(e);
    }
  }
  addLog(e, t, i, s) {
    this.logs.push({
      id: `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      timestamp: (/* @__PURE__ */ new Date()).toISOString(),
      action: E(e),
      target: E(t),
      verification: i,
      detail: s ? E(s) : void 0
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
    chrome.storage.local.set({ [R]: e }).catch(() => {
    });
  }
  emitSnapshot() {
    var e;
    (e = this.onSnapshotChanged) == null || e.call(this, this.getSnapshot());
  }
}
function ke(n) {
  chrome.runtime.sendMessage({ type: "ENGINE_SNAPSHOT", snapshot: n }).catch(() => {
  });
}
const m = new _e(ke), Ae = m.hydrate();
var N, Y;
(Y = (N = chrome.sidePanel) == null ? void 0 : N.setPanelBehavior) == null || Y.call(N, { openPanelOnActionClick: !0 }).catch(() => {
});
chrome.runtime.onInstalled.addListener(() => {
  var n, e;
  (e = (n = chrome.alarms) == null ? void 0 : n.create) == null || e.call(n, "labpilot_health_check", { periodInMinutes: 1 });
});
var F, W;
(W = (F = chrome.alarms) == null ? void 0 : F.onAlarm) == null || W.addListener((n) => {
  n.name === "labpilot_health_check" && m.checkBackendHealth();
});
var z, X;
(X = (z = chrome.commands) == null ? void 0 : z.onCommand) == null || X.addListener((n) => {
  var e, t;
  n === "emergency-stop" && (m.stop("Emergency stop keyboard shortcut triggered", !0), (t = (e = chrome.notifications) == null ? void 0 : e.create) == null || t.call(e, "labpilot_emergency_stop", {
    type: "basic",
    iconUrl: "icons/icon48.png",
    title: "LabPilot Emergency Stop",
    message: "Automation halted, inputs released, and debugger detached safely."
  }));
});
var Z, j;
(j = (Z = chrome.debugger) == null ? void 0 : Z.onDetach) == null || j.addListener((n, e) => {
  typeof n.tabId == "number" && m.handleDebuggerDetached(n.tabId, e);
});
chrome.runtime.onMessage.addListener((n, e, t) => ((async () => {
  var s;
  switch (await Ae, n == null ? void 0 : n.type) {
    case "GET_STATE":
      return await m.refreshActiveLab(n.tabId), { ok: !0, snapshot: m.getSnapshot(), settings: m.getSettings() };
    case "REFRESH_LAB":
      return await m.refreshActiveLab(n.tabId), { ok: !0, snapshot: m.getSnapshot() };
    case "CHECK_BACKEND":
      return await m.checkBackendHealth(), { ok: !0, snapshot: m.getSnapshot() };
    case "SET_MODE":
      return m.setMode(n.mode), { ok: !0, snapshot: m.getSnapshot() };
    case "START_AUTOMATION":
      return { ok: !0, snapshot: await m.start(n.mode, n.tabId) };
    case "PAUSE_AUTOMATION":
      return { ok: !0, snapshot: await m.pause(n.reason) };
    case "RESUME_AUTOMATION":
      return { ok: !0, snapshot: await m.resume() };
    case "STOP_AUTOMATION":
      return { ok: !0, snapshot: await m.stop(n.reason || "Stopped by user", !!n.emergency) };
    case "EXECUTE_NEXT_STEP":
      return { ok: !0, snapshot: await m.executeSingleStep(n.tabId) };
    case "RETRY_FAILED_STEP":
      return { ok: !0, snapshot: await m.retryFailedStep() };
    case "REANALYZE_SCREEN":
      return { ok: !0, snapshot: await m.reanalyzeScreen(n.tabId) };
    case "RECALIBRATE_DESKTOP":
      return await m.recalibrateDesktop(n.tabId), { ok: !0, snapshot: m.getSnapshot() };
    case "RETURN_CONTROL":
      return { ok: !0, snapshot: await m.returnControlToUser() };
    case "APPROVE_PROPOSAL":
      return m.approvePendingAction(!!n.approved), { ok: !0, snapshot: m.getSnapshot() };
    case "GENERATE_REPORT":
      return { ok: !0, report: m.generateReport(), snapshot: m.getSnapshot() };
    case "GET_SETTINGS":
      return { ok: !0, settings: m.getSettings() };
    case "SAVE_SETTINGS":
      return { ok: !0, settings: await m.updateSettings(n.settings), snapshot: m.getSnapshot() };
    case "TEST_AI_CONNECTION":
      return { ok: !0, result: await m.testAiProviderConnection(n.aiConfig) };
    case "DESKTOP_LAYOUT_CHANGED":
      return (s = e.tab) != null && s.id && n.surface && m.handleLayoutChanged(n.surface), { ok: !0 };
    default:
      return { ok: !1, error: `Unknown message type: ${String(n == null ? void 0 : n.type)}` };
  }
})().then((s) => t(s)).catch((s) => t({ ok: !1, error: s instanceof Error ? s.message : String(s) })), !0));

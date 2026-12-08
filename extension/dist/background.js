var ee = Object.defineProperty;
var te = (n, e, t) => e in n ? ee(n, e, { enumerable: !0, configurable: !0, writable: !0, value: t }) : n[e] = t;
var h = (n, e, t) => te(n, typeof e != "symbol" ? e + "" : e, t);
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
  const a = `${n.target} ${n.inputValue ?? ""} ${n.expectedResult} ${n.rationale}`;
  for (const o of se)
    if (o.test(a)) {
      t.push("Action appears to target host OS or unauthorized browser surfaces outside the lab.");
      break;
    }
  for (const o of ne)
    if (o.test(a)) {
      s = !0, i.push("Potentially irreversible or assessed submission action detected; explicit confirmation required.");
      break;
    }
  if (n.targetCoords && e && e.detected && !["click_dom", "verify_dom", "navigate_next", "navigate_prev", "select_vm", "check_task", "fill_instruction_input"].includes(n.action)) {
    const o = e.viewportRect.x + e.iframeOffsetX, r = e.viewportRect.y + e.iframeOffsetY, d = o + e.viewportRect.width, l = r + e.viewportRect.height, { x: u, y: m } = n.targetCoords;
    (u < o || u > d || m < r || m > l) && t.push(
      `Target coordinates (${u}, ${m}) fall outside virtual desktop bounds [${o},${r}..${d},${l}].`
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
    h(this, "baseUrl");
    h(this, "token");
    h(this, "activeControllers", /* @__PURE__ */ new Set());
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
    const { method: i = "GET", body: s, timeoutMs: a = 15e3, requireAuth: o = !0 } = t, r = new AbortController();
    this.activeControllers.add(r);
    const d = setTimeout(() => r.abort(), a);
    try {
      const l = {
        "Content-Type": "application/json",
        "X-LabPilot-Extension-Version": "1.0.0"
      };
      o && this.token && (l.Authorization = `Bearer ${this.token}`);
      const u = await fetch(`${this.baseUrl}${e}`, {
        method: i,
        headers: l,
        body: s !== void 0 ? JSON.stringify(s) : void 0,
        signal: r.signal
      });
      if (!u.ok) {
        const m = await u.text().catch(() => "");
        throw new Error(`HTTP ${u.status}: ${m || u.statusText}`);
      }
      return await u.json();
    } finally {
      clearTimeout(d), this.activeControllers.delete(r);
    }
  }
  async checkHealth() {
    var t;
    const e = (/* @__PURE__ */ new Date()).toISOString();
    try {
      const i = await this.request("/health", { method: "GET", timeoutMs: 4e3, requireAuth: !1 });
      let s = "local_deterministic", a = !1;
      if (this.token)
        try {
          const o = await this.request("/capabilities", {
            method: "GET",
            timeoutMs: 4e3
          });
          a = !0, (t = o.ai_provider) != null && t.provider && (s = o.ai_provider.provider);
        } catch {
          a = !1;
        }
      return {
        connected: i.status === "ok",
        authenticated: a,
        url: this.baseUrl,
        version: i.version ?? null,
        ocrAvailable: !!i.ocr_available,
        ocrEngine: i.ocr_engine ?? "unavailable",
        opencvAvailable: !!i.opencv_available,
        visionProvider: s,
        lastCheckedAt: e,
        error: a ? null : "Backend token missing or invalid — paste token from backend/.labpilot_token in Settings."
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
    const m = i.viewportWidth > 0 ? i.viewportWidth / e : 1 / (i.devicePixelRatio || 1), w = i.viewportHeight > 0 ? i.viewportHeight / t : 1 / (i.devicePixelRatio || 1), v = n.x * m, c = n.y * w;
    return q({ x: v, y: c }, i);
  }
  const a = Math.max(0, Math.min(1, n.x / e)), o = Math.max(0, Math.min(1, n.y / t)), r = i.viewportRect.x + i.iframeOffsetX + i.letterbox.offsetX, d = i.viewportRect.y + i.iframeOffsetY + i.letterbox.offsetY, l = r + a * i.letterbox.contentWidth, u = d + o * i.letterbox.contentHeight;
  return q({ x: l, y: u }, i);
}
function x(n, e, t) {
  const i = Math.max(0, Math.min(1, n)), s = Math.max(0, Math.min(1, e)), a = t.viewportRect.x + t.iframeOffsetX + t.letterbox.offsetX, o = t.viewportRect.y + t.iframeOffsetY + t.letterbox.offsetY;
  return q(
    {
      x: a + i * t.letterbox.contentWidth,
      y: o + s * t.letterbox.contentHeight
    },
    t
  );
}
function q(n, e) {
  const t = e.viewportRect.x + e.iframeOffsetX + 1, i = e.viewportRect.y + e.iframeOffsetY + 1, s = e.viewportRect.x + e.iframeOffsetX + Math.max(1, e.viewportRect.width - 1), a = e.viewportRect.y + e.iframeOffsetY + Math.max(1, e.viewportRect.height - 1);
  return {
    x: Math.round(Math.max(t, Math.min(s, n.x)) * 100) / 100,
    y: Math.round(Math.max(i, Math.min(a, n.y)) * 100) / 100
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
], U = /(?:`([^`]+)`|"([^"]+)"|'([^']+)'|\b((?:ipconfig|ifconfig|ping|netstat|whoami|hostname|dir|ls|cd|cat|grep|pwd|mkdir|echo|chmod|chown|sudo|systemctl|Get-[A-Za-z0-9]+|Set-[A-Za-z0-9]+|New-[A-Za-z0-9]+|Test-[A-Za-z0-9]+)[^\n.;]*))/g, K = /([A-Za-z]:\\[^\s,;\\"']+|\/(?:etc|var|home|opt|usr|tmp|root)\/[^\s,;\\"']+)/g;
function G(n) {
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
function ge(n, e, t, i, s, a) {
  return e.isTextInput ? "fill_instruction_input" : i && !e.isCheckbox ? "read" : e.isCheckbox ? "check_task" : n.includes("next") && (n.includes("button") || n.includes("page") || n.includes("click next")) ? "navigate_next" : n.includes("previous") && (n.includes("button") || n.includes("page")) ? "navigate_prev" : t && (n.includes("settings") || n.includes("gear")) ? "click_dom" : (n.includes("log in") || n.includes("login") || n.includes("sign in")) && n.includes("password") ? "login_vm" : /\b(?:switch\s+to|select\s+the\s+(?:vm|machine)|resources\s+tab)\b/i.test(n) ? "select_vm" : e.isCode || s && /\b(?:run|execute|command|terminal|powershell|prompt)\b/i.test(n) ? "run_command" : e.isTypeText ? /^(sudo|su|cd|ls|cat|grep|sed|awk|nano|vi|vim|ip|ifconfig|ipconfig|hostname|systemctl|service|curl|wget|ping|chmod|chown|mkdir|rm|cp|mv|echo|apt|yum|dnf|whoami|pwd|netstat|ss|ps|journalctl|tail|head|find)\b/i.test(n.trim()) ? "run_command" : "type_text" : a && /\b(?:type|enter|input)\b/i.test(n) ? "type_text" : n.includes("double-click") || n.includes("double click") ? "double_click" : n.includes("right-click") || n.includes("right click") ? "right_click" : /\b(?:open|launch|start)\s+(?:the\s+)?(?:powershell|command\s+prompt|cmd|terminal|bash|file\s+explorer|notepad|windows\s+settings|control\s+panel|server\s+manager|browser|start\s+menu)\b/i.test(n) ? "open_app" : /\b(?:click|select|press)\s+(?:the\s+)?["'`a-z]/i.test(n) && !/\b(?:in\s+this\s+lab|you\s+do\s+not\s+need|are\s+already\s+installed|will\s+be\s+accessed)\b/i.test(n) ? "click" : "read";
}
function me(n, e) {
  const t = [], i = /"([^"]{2,40})"|'([^']{2,40})'/g;
  let s;
  for (; (s = i.exec(n)) !== null; ) {
    const o = s[1] || s[2];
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
  ), s = i.toLowerCase(), a = ue.some((c) => c.test(t)), o = n.availableVms.map((c) => c.name), r = o.filter((c) => new RegExp(`\\b${G(c)}\\b`, "i").test(i)), d = he.some((c) => s.includes(c)), l = (d || r.length > 0) && !(a && !d && r.length === 0), u = [];
  let m = 0;
  for (const c of e) {
    const g = c.text.trim();
    if (!g) continue;
    m += 1;
    const y = g.toLowerCase(), A = ["h1", "h2", "h3", "h4"].includes(c.tag.toLowerCase()) || de.some((f) => y.startsWith(f)) || g.length < 4, k = [
      "optional",
      "if you wish",
      "if desired",
      "you may choose",
      "leave unchanged",
      "customize"
    ].some((f) => y.includes(f)), P = !c.isTextInput && (g.includes("?") || ["record the", "what is the", "enter the observed", "note the output", "answer:"].some(
      (f) => y.includes(f)
    )), T = P || ["verify", "observe", "confirm", "check that", "notice that"].some((f) => y.includes(f)), j = le.some((f) => y.includes(f)), C = [], I = [];
    if (c.isCode || c.isTypeText)
      C.push(g), I.push(g);
    else {
      U.lastIndex = 0;
      let f;
      for (; (f = U.exec(g)) !== null; ) {
        const D = f[1] || f[2] || f[3] || f[4];
        D && (I.push(D), ["run", "execute", "type", "command", "terminal", "powershell", "prompt", "enter"].some(
          (J) => y.includes(J)
        ) && C.push(D));
      }
      for (K.lastIndex = 0; (f = K.exec(g)) !== null; )
        f[1] && !I.includes(f[1]) && I.push(f[1]);
    }
    let V = o.find((f) => new RegExp(`\\b${G(f)}\\b`, "i").test(g)) ?? null;
    !V && l && (V = r[0] ?? n.activeVm ?? null), u.push({
      stepIndex: m,
      originalInstruction: g,
      isOptional: k,
      isQuestion: P,
      requiresObservation: T,
      isExplanatoryOnly: A && !c.isCheckbox,
      isDestructive: j,
      targetVm: V,
      requiredApplication: pe(y),
      actionHint: ge(
        y,
        c,
        a,
        A,
        C.length > 0,
        I.length > 0
      ),
      exactValues: I,
      commands: C,
      uiTargets: me(g, y),
      prerequisites: m > 1 ? [m - 1] : [],
      alreadyCompleted: c.checked,
      domSelector: c.selector
    });
  }
  const w = u.filter((c) => !c.isExplanatoryOnly).length, v = a && !l ? `Page ${n.pageNumber}/${n.totalPages}: Instructions pane display settings (no VM login required)` : `Page ${n.pageNumber}/${n.totalPages}: ${w} actionable instruction step(s)`;
  return {
    pageNumber: n.pageNumber,
    totalPages: n.totalPages,
    summary: v,
    involvesVmInteraction: l,
    involvesPaneSettings: a,
    requiredVms: r,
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
function S(n, e = []) {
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
class O {
  constructor(e = "IDLE") {
    h(this, "_state");
    h(this, "_history", []);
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
function Se(n) {
  var v;
  const { parsed: e, activeVm: t, availableVms: i, vmScreenState: s } = n, a = n.hasNextPage ?? e.pageNumber < e.totalPages, o = [], r = [], d = e.pageNumber;
  if (e.involvesPaneSettings && !e.involvesVmInteraction) {
    const c = `p${d}-open-settings`, g = `p${d}-verify-display-options`, y = `p${d}-close-settings`, A = `p${d}-next-page`;
    return o.push({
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
    }), o.push({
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
    }), o.push({
      taskId: y,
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
    }), a && o.push({
      taskId: A,
      instructionPage: d,
      originalInstruction: `Click Next to proceed from page ${d} to page ${d + 1}.`,
      targetVm: "instructions_pane",
      requiredApplication: "Skillable Instructions Pane",
      requiredAction: "navigate_next",
      targetElement: "Next button",
      expectedResult: `Page advances beyond page ${d}`,
      verificationMethod: "dom_page_incremented",
      dependencies: [y],
      status: "pending",
      retryCount: 0,
      confidence: 0.98,
      requiresConfirmation: !1,
      isOptional: !1,
      domSelector: "[data-labpilot='next-page'], button.next-page, #nextPageBtn"
    }), s === "login_screen" && r.push(
      "Administrator login screen is visible, but current instruction only targets the instructions pane; skipping VM login."
    ), {
      tasks: o,
      nextProposal: $(
        o[0],
        "Current instruction is about changing instructions pane display via Settings gear; VM login is not required."
      ),
      warnings: r
    };
  }
  let l = null, u = t || ((v = i[0]) == null ? void 0 : v.name) || "current_lab_vm", m = !1, w = !1;
  if (e.involvesVmInteraction && e.requiredVms.length > 0) {
    const c = e.requiredVms[0];
    if (c.toLowerCase() !== u.toLowerCase()) {
      const g = `p${d}-select-vm-${c}`;
      o.push({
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
      }), l = g, u = c, m = !0;
    }
  }
  if (e.involvesVmInteraction && s === "login_screen") {
    const c = `p${d}-login-${u}`;
    o.push({
      taskId: c,
      instructionPage: d,
      originalInstruction: `Sign in to ${u} using lab-supplied credentials.`,
      targetVm: u,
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
    }), l = c, w = !0;
  }
  for (const c of e.steps) {
    if (c.isExplanatoryOnly || c.alreadyCompleted || c.actionHint === "read" || c.isOptional && !c.isQuestion || c.actionHint === "navigate_next" || w && c.actionHint === "login_vm" || m && c.actionHint === "select_vm" && (!c.targetVm || c.targetVm.toLowerCase() === u.toLowerCase()))
      continue;
    const g = `p${d}-s${c.stepIndex}`, y = c.targetVm || (e.involvesVmInteraction ? u : "instructions_pane"), A = c.uiTargets[0] || c.requiredApplication || "active_window";
    let k = c.commands[0] ?? c.exactValues[0];
    if (!k && c.actionHint === "open_app" && c.requiredApplication && (k = c.requiredApplication), (c.actionHint === "run_command" || c.actionHint === "type_text") && !k)
      continue;
    const P = c.isDestructive || c.isQuestion;
    let T = "vision_visual_and_ocr";
    c.actionHint === "select_vm" ? T = "dom_active_vm_matches" : c.actionHint === "login_vm" ? T = "vision_desktop_ready" : c.actionHint === "check_task" ? T = "dom_checkbox_checked" : c.actionHint === "fill_instruction_input" ? T = "dom_input_filled" : c.actionHint === "inspect_result" && (T = "observation_check"), o.push({
      taskId: g,
      instructionPage: d,
      originalInstruction: c.originalInstruction,
      targetVm: c.actionHint === "fill_instruction_input" ? u : y,
      requiredApplication: c.actionHint === "fill_instruction_input" ? "Terminal + Instructions Textbox" : c.requiredApplication || (e.involvesVmInteraction ? "Guest OS" : "Instructions Pane"),
      requiredAction: c.actionHint,
      targetElement: c.actionHint === "fill_instruction_input" ? "Instruction textbox" : A,
      inputValue: k,
      expectedResult: c.actionHint === "run_command" ? "Command executes and output is visible in terminal" : c.actionHint === "open_app" ? `${c.requiredApplication || "Application"} opens on guest desktop` : c.actionHint === "check_task" ? "Instruction checkbox is checked" : c.actionHint === "fill_instruction_input" ? "Observed value from VM is entered into the instruction textbox" : c.actionHint === "inspect_result" ? "Observed state recorded from lab environment" : "Expected UI state is visible",
      verificationMethod: T,
      dependencies: l ? [l] : [],
      status: "pending",
      retryCount: 0,
      confidence: c.isQuestion ? 0.78 : 0.9,
      requiresConfirmation: P,
      isOptional: c.isOptional,
      domSelector: c.domSelector
    }), l = g;
  }
  return a && !o.some((c) => c.requiredAction === "navigate_next") && o.push({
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
    tasks: o,
    nextProposal: o[0] ? $(o[0], "Next verified planned step on current instruction page.") : null,
    warnings: r
  };
}
function $(n, e) {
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
const M = {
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
function E(n) {
  return new Promise((e) => setTimeout(e, n));
}
class Te {
  constructor() {
    h(this, "attachedTabId", null);
    h(this, "heldKeys", []);
    h(this, "mousePressedAt", null);
    h(this, "aborted", !1);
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
    return new Promise((s, a) => {
      chrome.debugger.sendCommand({ tabId: e }, t, i, (o) => {
        chrome.runtime.lastError ? a(new Error(chrome.runtime.lastError.message)) : s(o);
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
    const s = i.button ?? "left", a = i.clickCount ?? 1;
    await this.moveMouse(e, t), await E(30);
    for (let o = 1; o <= a; o++)
      this.mousePressedAt = { x: e, y: t, button: s }, await this.send("Input.dispatchMouseEvent", {
        type: "mousePressed",
        x: e,
        y: t,
        button: s,
        clickCount: o
      }), await E(35), await this.send("Input.dispatchMouseEvent", {
        type: "mouseReleased",
        x: e,
        y: t,
        button: s,
        clickCount: o
      }), this.mousePressedAt = null, o < a && await E(55);
  }
  async drag(e, t, i, s, a = 10) {
    await this.moveMouse(e, t), this.mousePressedAt = { x: e, y: t, button: "left" }, await this.send("Input.dispatchMouseEvent", {
      type: "mousePressed",
      x: e,
      y: t,
      button: "left",
      clickCount: 1
    });
    for (let o = 1; o <= a; o++) {
      const r = e + (i - e) * o / a, d = t + (s - t) * o / a;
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
    const t = M[e] ?? this.charToKeySpec(e);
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
    const t = e.map((s) => M[s] ?? this.charToKeySpec(s));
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
      }), await E(20);
    for (const s of [...t].reverse())
      await this.send("Input.dispatchKeyEvent", {
        type: "keyUp",
        key: s.key,
        code: s.code,
        windowsVirtualKeyCode: s.windowsVirtualKeyCode,
        modifiers: i
      }), this.heldKeys = this.heldKeys.filter((a) => a !== s), await E(15);
  }
  /**
   * Types text reliably into streamed remote desktops using character-by-character
   * keyDown/char/keyUp with explicit ShiftLeft press/release for uppercase & shifted symbols
   * (e.g., Passw0rd!) so HTML5 RDP/VNC/Hyper-V keyboard handlers never drop Shift.
   */
  async typeText(e, t = 32) {
    const i = M.Shift;
    for (const s of e) {
      if (this.aborted)
        throw new Error("Text typing cancelled by emergency stop.");
      if (s === `
` || s === "\r") {
        await this.pressKey("Enter");
        continue;
      }
      const a = this.charToKeySpec(s), o = /[A-Z~!@#$%^&*()_+{}|:"<>?]/.test(s), r = o ? 8 : 0;
      o && (this.heldKeys.push(i), await this.send("Input.dispatchKeyEvent", {
        type: "rawKeyDown",
        key: i.key,
        code: i.code,
        windowsVirtualKeyCode: i.windowsVirtualKeyCode,
        modifiers: 8
      })), await this.send("Input.dispatchKeyEvent", {
        type: "rawKeyDown",
        key: s,
        code: a.code,
        windowsVirtualKeyCode: a.windowsVirtualKeyCode,
        modifiers: r
      }), await this.send("Input.dispatchKeyEvent", {
        type: "char",
        text: s,
        unmodifiedText: s,
        key: s,
        code: a.code,
        windowsVirtualKeyCode: a.windowsVirtualKeyCode,
        modifiers: r
      }), await this.send("Input.dispatchKeyEvent", {
        type: "keyUp",
        key: s,
        code: a.code,
        windowsVirtualKeyCode: a.windowsVirtualKeyCode,
        modifiers: r
      }), o && (await this.send("Input.dispatchKeyEvent", {
        type: "keyUp",
        key: i.key,
        code: i.code,
        windowsVirtualKeyCode: i.windowsVirtualKeyCode,
        modifiers: 0
      }), this.heldKeys = this.heldKeys.filter((d) => d !== i)), t > 0 && await E(t);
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
const H = 2;
class Ee {
  constructor() {
    h(this, "vms", /* @__PURE__ */ new Map());
  }
  syncFromResources(e, t) {
    for (const i of e) {
      const s = i.name.toLowerCase(), a = this.vms.get(s);
      this.vms.set(s, {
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
const R = "labpilot_checkpoint_v1", L = "labpilot_settings_v1", _ = {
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
function b(n) {
  return new Promise((e) => setTimeout(e, n));
}
class _e {
  constructor(e) {
    h(this, "fsm", new O("IDLE"));
    h(this, "mode", "FULL_AUTOMATION");
    h(this, "settings", { ..._, aiConfig: { ..._.aiConfig } });
    h(this, "backend", new oe(_.backendUrl, _.backendToken));
    h(this, "cdp", new Te());
    h(this, "vmManager", new Ee());
    h(this, "sessionId", null);
    h(this, "boundTabId", null);
    h(this, "lab", null);
    h(this, "lastSurface", null);
    h(this, "tasks", []);
    h(this, "plannedPageSignature", null);
    h(this, "currentTaskId", null);
    h(this, "pendingProposal", null);
    h(this, "pendingApprovalReason", null);
    h(this, "screenState", "unknown");
    h(this, "lastError", null);
    h(this, "recommendedSolution", null);
    h(this, "calibrationStatus", "uncalibrated");
    h(this, "report", null);
    h(this, "logs", []);
    h(this, "pagesProcessed", /* @__PURE__ */ new Set());
    h(this, "backendHealth", {
      connected: !1,
      url: _.backendUrl,
      version: null,
      ocrAvailable: !1,
      ocrEngine: "unavailable",
      opencvAvailable: !1,
      visionProvider: "offline",
      lastCheckedAt: null,
      error: "Not checked yet"
    });
    h(this, "stopRequested", !1);
    h(this, "pauseRequested", !1);
    h(this, "loopRunning", !1);
    h(this, "approvalResolver", null);
    h(this, "onSnapshotChanged");
    this.onSnapshotChanged = e;
  }
  async hydrate() {
    try {
      const e = await chrome.storage.local.get([L, R]);
      if (e[L]) {
        const t = e[L];
        this.settings = {
          ..._,
          ...t,
          aiConfig: { ..._.aiConfig, ...t.aiConfig ?? {} }
        }, this.backend.configure(this.settings.backendUrl, this.settings.backendToken);
      }
      if (e[R]) {
        const t = e[R];
        t.mode && (this.mode = t.mode), Array.isArray(t.tasks) && (this.tasks = t.tasks), Array.isArray(t.logs) && (this.logs = t.logs.slice(-80)), Array.isArray(t.pagesProcessed) && (this.pagesProcessed = new Set(t.pagesProcessed)), t.sessionId && (this.sessionId = t.sessionId), t.state && ["ANALYZING", "PLANNING", "EXECUTING", "WAITING", "VERIFYING", "RETRYING"].includes(t.state) && (this.fsm = new O("PAUSED"), this.addLog("Service worker restored", "Session checkpoint", "info", "Resumed safely in PAUSED state after worker restart."));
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
        this.sessionId = `local_${Date.now()}`, this.addLog("Backend session fallback", "Local engine", "warning", S(String(s)));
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
    var a;
    const e = this.tasks.filter((o) => o.status === "verified").length, t = this.tasks.filter((o) => o.status === "failed").length, i = this.tasks.filter((o) => o.status === "needs_review").length, s = this.tasks.filter((o) => o.status === "pending" || o.status === "in_progress").length;
    return this.report = {
      generatedAt: (/* @__PURE__ */ new Date()).toISOString(),
      labTitle: ((a = this.lab) == null ? void 0 : a.labTitle) ?? "Unknown Laboratory",
      pagesProcessed: Array.from(this.pagesProcessed).sort((o, r) => o - r),
      verifiedCount: e,
      failedCount: t,
      needsReviewCount: i,
      remainingCount: s,
      tasks: this.tasks.map((o) => ({
        taskId: o.taskId,
        page: o.instructionPage,
        instruction: S(o.originalInstruction),
        status: o.status,
        evidence: o.observedEvidence ? S(o.observedEvidence) : void 0,
        error: o.errorInfo ? S(o.errorInfo) : void 0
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
            this.safeTransition("WAITING", `Lab is ${e.connectionStatus}`), this.emitSnapshot(), await b(1500);
            continue;
          }
          (this.plannedPageSignature === e.pageSignature ? this.tasks.filter((a) => a.instructionPage === e.currentPage) : []).length === 0 && await this.analyzeAndPlanCurrentPage();
          const i = this.tasks.find(
            (a) => a.instructionPage === e.currentPage && a.status === "pending"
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
          await b(250);
        }
      } catch (e) {
        if (!this.stopRequested) {
          const t = S(e instanceof Error ? e.message : String(e));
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
    try {
      const o = await this.sendToTab(this.boundTabId, {
        type: "EXPAND_INSTRUCTION_HINTS"
      });
      o != null && o.expanded && o.expanded > 0 && (await b(250), await this.refreshActiveLab(this.boundTabId), this.addLog("Expanded hints", `${o.expanded} hint panel(s)`, "info"));
    } catch {
    }
    if (!this.lab) return;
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
      vmScreenState: this.screenState,
      hasNextPage: this.lab.hasNextPage
    }), s = this.tasks.filter(
      (o) => o.status === "verified" && o.instructionPage !== this.lab.currentPage
    );
    this.tasks = [...s, ...i.tasks], this.plannedPageSignature = this.lab.pageSignature, this.pagesProcessed.add(this.lab.currentPage), this.pendingProposal = i.nextProposal;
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
    const i = $(e, e.originalInstruction), s = ae(i, this.lab.desktopSurface);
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
    const o = Math.max(1, this.settings.maxRetriesPerTask);
    for (; e.retryCount < o && !this.stopRequested && !this.pauseRequested; ) {
      this.safeTransition("EXECUTING", e.targetElement), this.emitSnapshot();
      const r = await this.captureDesktopFrame(), d = this.lab.currentPage, l = this.lab.pageSignature;
      try {
        await this.performTaskAction(e, r);
      } catch (m) {
        e.errorInfo = S(m instanceof Error ? m.message : String(m));
      }
      if (this.stopRequested) return !1;
      this.safeTransition("WAITING", "Waiting for expected result"), this.emitSnapshot(), await b(350), this.safeTransition("VERIFYING", e.verificationMethod), this.emitSnapshot();
      const u = await this.verifyTaskOutcome(e, r, d, l);
      if (u.ok)
        return e.status = "verified", e.errorInfo = void 0, e.observedEvidence = u.evidence, this.addLog(e.requiredAction, e.targetElement, "verified", u.evidence), !0;
      if (e.retryCount += 1, e.errorInfo = u.reason, this.addLog(
        `Retry ${e.retryCount}/${o}`,
        e.targetElement,
        "warning",
        u.reason
      ), ve(e.retryCount, { maxAttempts: o }))
        return e.status = "failed", this.lastError = `Failed after ${e.retryCount} attempts: ${u.reason}`, this.recommendedSolution = u.suggestedRecovery || "Verify the guest VM state manually, recalibrate desktop, and click Retry Failed Step.", this.safeTransition("NEEDS_USER_INPUT", "Max retries reached"), this.addLog(e.requiredAction, e.targetElement, "failed", this.lastError), !1;
      this.safeTransition("RETRYING", `Backoff retry #${e.retryCount}`), this.emitSnapshot(), await b(we(e.retryCount));
    }
    return !1;
  }
  async performTaskAction(e, t) {
    var a, o;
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
      await this.highlightIfEnabled(d.x, d.y, "Password field"), await this.cdp.click(d.x, d.y), await b(140);
      const l = await this.sendToTab(this.boundTabId, {
        type: "GET_TRANSIENT_CREDENTIAL",
        vmName: e.targetVm
      });
      if ((a = l == null ? void 0 : l.credential) != null && a.hasTypeTextControl) {
        await this.sendToTab(this.boundTabId, { type: "CLICK_TYPE_PASSWORD", vmName: e.targetVm }), await b(220), await this.cdp.pressKey("Enter");
        return;
      }
      if (!((o = l == null ? void 0 : l.credential) != null && o.password))
        throw new Error("No lab-supplied password found in Resources tab. LabPilot never invents passwords.");
      await this.cdp.typeText(l.credential.password, 28), await b(100), await this.cdp.pressKey("Enter");
      return;
    }
    if (e.requiredAction === "open_app") {
      const r = await this.tryResolveVisualTargetOnly(e.targetElement, i, t);
      if (r) {
        await this.highlightIfEnabled(r.x, r.y, e.targetElement), await this.cdp.click(r.x, r.y, { clickCount: 2 });
        return;
      }
      const d = this.lab.availableVms.find((w) => w.name.toLowerCase() === e.targetVm.toLowerCase()), l = (d == null ? void 0 : d.osType) === "linux" || /kali|linux|ubuntu|centos/i.test(`${this.lab.activeVm} ${e.targetVm}`), u = x(0.5, 0.5, i);
      await this.highlightIfEnabled(u.x, u.y, `Launch ${e.requiredApplication}`), await this.cdp.click(u.x, u.y), await b(150);
      const m = (e.inputValue || e.requiredApplication || e.targetElement || "").trim();
      if (l)
        return /terminal|bash/i.test(m), void 0;
      if (!m || /skillable|settings/i.test(m) && !/windows\s+settings/i.test(m))
        return;
      await this.cdp.pressKeyCombo(["Control", "Escape"]), await b(650), /start\s*menu/i.test(m) || (await this.cdp.typeText(m, 30), await b(550), await this.cdp.pressKey("Enter"));
      return;
    }
    if (e.requiredAction === "fill_instruction_input") {
      if (!e.domSelector)
        throw new Error("Instruction textbox selector not found.");
      const r = e.originalInstruction.toLowerCase(), d = this.lab.availableVms.find((g) => g.name.toLowerCase() === e.targetVm.toLowerCase()), l = (d == null ? void 0 : d.osType) === "linux" || /kali|linux|ubuntu|centos/i.test(this.lab.activeVm);
      let u = "";
      if (/ipv4|ip\s*address|manager.*address/i.test(r) ? u = l ? "hostname -I" : "ipconfig" : /hostname|computer\s*name/i.test(r) ? u = "hostname" : /username|current\s*user|whoami/i.test(r) && (u = "whoami"), u) {
        const g = x(0.45, 0.45, i);
        await this.highlightIfEnabled(g.x, g.y, `Query terminal: ${u}`), await this.cdp.click(g.x, g.y), await b(120), await this.cdp.typeText(u, 25), await b(80), await this.cdp.pressKey("Enter"), await b(950);
      }
      if (!this.backendHealth.connected || !this.settings.backendToken)
        throw new Error(
          "Local CV/OCR backend is offline — start scripts\\start-backend.bat and set the token in Settings so LabPilot can read the terminal output and fill this textbox (LabPilot never fabricates answers)."
        );
      const m = await this.captureDesktopFrame();
      if (!m)
        throw new Error("Unable to capture guest desktop frame for OCR observation.");
      const w = await this.backend.extractOcr(m.dataUrl), v = this.extractObservedAnswer(r, w.full_text);
      if (!v)
        throw new Error(
          "Could not locate expected observed value in guest terminal OCR output. Check terminal output and enter value manually."
        );
      const c = await this.sendToTab(this.boundTabId, {
        type: "FILL_INSTRUCTION_INPUT",
        selector: e.domSelector,
        value: v
      });
      if (!(c != null && c.ok))
        throw new Error((c == null ? void 0 : c.error) || "Failed to fill instruction textbox.");
      e.inputValue = v;
      return;
    }
    if (e.requiredAction === "run_command" || e.requiredAction === "type_text") {
      const r = await this.resolveGuestTargetCoords(e.targetElement, i, t, { normX: 0.45, normY: 0.45 });
      await this.highlightIfEnabled(r.x, r.y, e.targetElement), await this.cdp.click(r.x, r.y), await b(100);
      const d = e.inputValue || "";
      d && (await this.cdp.typeText(d, 32), (e.requiredAction === "run_command" || this.screenState === "terminal_active" || /kali|linux|ubuntu|terminal|powershell|cmd|sudo|password/i.test(
        `${this.lab.activeVm} ${e.originalInstruction} ${d}`
      )) && (await b(90), await this.cdp.pressKey("Enter"), /^(sudo|su|systemctl)\b/i.test(d.trim()) && await b(750)));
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
    var o;
    if (!this.boundTabId) return { ok: !1, reason: "No bound tab", evidence: "" };
    const a = await this.refreshActiveLab(this.boundTabId);
    if (!a) return { ok: !1, reason: "Could not read updated lab state", evidence: "" };
    switch (e.verificationMethod) {
      case "observation_check":
        return {
          ok: !0,
          reason: "Observed current laboratory state",
          evidence: `page=${a.currentPage}, screen=${this.screenState}`
        };
      case "dom_settings_dialog_open":
        return {
          ok: a.settingsDialogOpen,
          reason: a.settingsDialogOpen ? "Settings dialog opened" : "Settings dialog did not open",
          evidence: `settingsDialogOpen=${a.settingsDialogOpen}`,
          suggestedRecovery: "Click the Settings gear icon in the instructions pane."
        };
      case "dom_display_options_visible": {
        const r = a.hasTextSizeOption && a.hasColorModeOption;
        return {
          ok: r,
          reason: r ? "Verified text-size and color-mode options visible (left unchanged)" : "Display options not both visible in Settings dialog",
          evidence: `hasTextSizeOption=${a.hasTextSizeOption}, hasColorModeOption=${a.hasColorModeOption}`
        };
      }
      case "dom_settings_dialog_closed": {
        const r = !a.settingsDialogOpen && a.instructionsPaneVisible;
        return {
          ok: r,
          reason: r ? "Settings dialog closed and instructions pane restored" : "Settings dialog still open",
          evidence: `settingsDialogOpen=${a.settingsDialogOpen}, instructionsPaneVisible=${a.instructionsPaneVisible}`
        };
      }
      case "dom_page_incremented": {
        const r = !!(s && a.pageSignature !== s), d = a.currentPage > i || r;
        return {
          ok: d,
          reason: d ? `Advanced to next instruction page (page ${a.currentPage}/${a.totalPages})` : `Instructions pane remained on page ${a.currentPage}`,
          evidence: `page=${a.currentPage}/${a.totalPages}, contentChanged=${r}`
        };
      }
      case "dom_active_vm_matches": {
        const r = a.activeVm.toLowerCase() === e.targetVm.toLowerCase();
        return {
          ok: r,
          reason: r ? `Active VM is ${a.activeVm}` : `Active VM is ${a.activeVm}, expected ${e.targetVm}`,
          evidence: `activeVm=${a.activeVm}`
        };
      }
      case "dom_checkbox_checked": {
        const r = a.instructionBlocks.find(
          (l) => l.isCheckbox && l.text.toLowerCase().includes(e.originalInstruction.toLowerCase().slice(0, 20))
        ), d = !!(r != null && r.checked);
        return {
          ok: d,
          reason: d ? "Instruction checkbox confirmed checked" : "Checkbox did not become checked",
          evidence: `checked=${d}`
        };
      }
      case "dom_input_filled": {
        const r = a.instructionBlocks.find(
          (u) => u.isTextInput && (!e.domSelector || u.selector === e.domSelector)
        ), d = ((o = r == null ? void 0 : r.inputValue) == null ? void 0 : o.trim()) || "", l = d.length > 0;
        return {
          ok: l,
          reason: l ? `Entered observed value '${d}' into instruction textbox` : "Instruction textbox is still empty",
          evidence: `textboxValue=${d || "(empty)"}`
        };
      }
      default: {
        const r = await this.captureDesktopFrame();
        if (r && this.backendHealth.connected && this.settings.backendToken)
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
              after_image_base64: r.dataUrl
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
              reason: `Backend verification error: ${S(String(d))}`,
              evidence: ""
            };
          }
        return t && r && t.dataUrl !== r.dataUrl ? {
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
      const a = (t.match(/\b(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)\b/g) ?? []).filter(
        (o) => !o.startsWith("127.") && !o.startsWith("255.") && !o.endsWith(".255") && o !== "0.0.0.0"
      );
      return a.length > 0 ? a[a.length - 1] : null;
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
    const a = await this.tryResolveVisualTargetOnly(e, t, i);
    return a || x(s.normX, s.normY, t);
  }
  async highlightIfEnabled(e, t, i) {
    !this.settings.calibrationHighlightEnabled || !this.boundTabId || (await this.sendToTab(this.boundTabId, {
      type: "HIGHLIGHT_TARGET",
      x: e,
      y: t,
      label: i,
      durationMs: 700
    }).catch(() => {
    }), await b(160));
  }
  async captureDesktopFrame() {
    var e, t, i, s;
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
      chrome.tabs.sendMessage(e, t, (a) => {
        chrome.runtime.lastError ? s(new Error(chrome.runtime.lastError.message)) : i(a);
      });
    });
  }
  safeTransition(e, t) {
    try {
      this.fsm.transition(e, t);
    } catch {
      e === "STOPPED" ? this.fsm.forceStop(t) : this.fsm = new O(e);
    }
  }
  addLog(e, t, i, s) {
    this.logs.push({
      id: `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      timestamp: (/* @__PURE__ */ new Date()).toISOString(),
      action: S(e),
      target: S(t),
      verification: i,
      detail: s ? S(s) : void 0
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
function Ae(n) {
  chrome.runtime.sendMessage({ type: "ENGINE_SNAPSHOT", snapshot: n }).catch(() => {
  });
}
const p = new _e(Ae), ke = p.hydrate();
var N, B;
(B = (N = chrome.sidePanel) == null ? void 0 : N.setPanelBehavior) == null || B.call(N, { openPanelOnActionClick: !0 }).catch(() => {
});
chrome.runtime.onInstalled.addListener(() => {
  var n, e;
  (e = (n = chrome.alarms) == null ? void 0 : n.create) == null || e.call(n, "labpilot_health_check", { periodInMinutes: 1 });
});
var Y, F;
(F = (Y = chrome.alarms) == null ? void 0 : Y.onAlarm) == null || F.addListener((n) => {
  n.name === "labpilot_health_check" && p.checkBackendHealth();
});
var z, W;
(W = (z = chrome.commands) == null ? void 0 : z.onCommand) == null || W.addListener((n) => {
  var e, t;
  n === "emergency-stop" && (p.stop("Emergency stop keyboard shortcut triggered", !0), (t = (e = chrome.notifications) == null ? void 0 : e.create) == null || t.call(e, "labpilot_emergency_stop", {
    type: "basic",
    iconUrl: "icons/icon48.png",
    title: "LabPilot Emergency Stop",
    message: "Automation halted, inputs released, and debugger detached safely."
  }));
});
var X, Z;
(Z = (X = chrome.debugger) == null ? void 0 : X.onDetach) == null || Z.addListener((n, e) => {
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

var te = Object.defineProperty;
var ie = (s, e, t) => e in s ? te(s, e, { enumerable: !0, configurable: !0, writable: !0, value: t }) : s[e] = t;
var g = (s, e, t) => ie(s, typeof e != "symbol" ? e + "" : e, t);
const ne = /* @__PURE__ */ new Set([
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
]), se = [
  /\bend\s+lab\b/i,
  /\bsubmit\s+(?:lab|assessment|final|exam|quiz)\b/i,
  /\breset\s+(?:machine|vm|virtual\s+machine|lab)\b/i,
  /\bformat\s+[a-z]:/i,
  /\brm\s+-rf\b/i,
  /\bdel\s+\/f\s+\/s\b/i,
  /\bshutdown\s+\/[sr]\b/i,
  /\bgrade\s+lab\b/i
], ae = [
  /\bchrome:\/\//i,
  /\baddress\s+bar\b/i,
  /\bhost\s+(?:os|desktop|machine|computer|explorer)\b/i,
  /\bother\s+tab\b/i,
  /\bgmail\b/i,
  /\bbrowser\s+passwords?\b/i
];
function K(s, e) {
  const t = [], i = [];
  let a = !!s.requiresConfirmation;
  ne.has(s.action) || t.push(`Unsupported action type: '${String(s.action)}'`), (!s.target || s.target.trim().length === 0) && t.push("Action target must be non-empty."), typeof s.confidence != "number" || Number.isNaN(s.confidence) || s.confidence < 0 || s.confidence > 1 ? t.push("Confidence must be a number between 0 and 1.") : s.confidence < 0.5 && (i.push(`Low confidence (${Math.round(s.confidence * 100)}%); confirmation required.`), a = !0);
  const c = `${s.target} ${s.inputValue ?? ""} ${s.expectedResult} ${s.rationale}`;
  for (const l of ae)
    if (l.test(c)) {
      t.push("Action appears to target host OS or unauthorized browser surfaces outside the lab.");
      break;
    }
  for (const l of se)
    if (l.test(c)) {
      a = !0, i.push("Potentially irreversible or assessed submission action detected; explicit confirmation required.");
      break;
    }
  if (s.targetCoords && e && e.detected && !["click_dom", "verify_dom", "navigate_next", "navigate_prev", "select_vm", "check_task", "verify_lab_checks", "fill_instruction_input"].includes(s.action)) {
    const l = e.viewportRect.x + e.iframeOffsetX, r = e.viewportRect.y + e.iframeOffsetY, n = l + e.viewportRect.width, u = r + e.viewportRect.height, { x: d, y: p } = s.targetCoords;
    (d < l || d > n || p < r || p > u) && t.push(
      `Target coordinates (${d}, ${p}) fall outside virtual desktop bounds [${l},${r}..${n},${u}].`
    );
  }
  return {
    valid: t.length === 0,
    requiresConfirmation: a,
    errors: t,
    warnings: i
  };
}
class oe {
  constructor(e = "http://127.0.0.1:8765", t = "") {
    g(this, "baseUrl");
    g(this, "token");
    g(this, "activeControllers", /* @__PURE__ */ new Set());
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
    const { method: i = "GET", body: a, timeoutMs: c = 15e3, requireAuth: l = !0 } = t, r = new AbortController();
    this.activeControllers.add(r);
    const n = setTimeout(() => r.abort(), c);
    try {
      const u = {
        "Content-Type": "application/json",
        "X-LabPilot-Extension-Version": "1.0.0"
      };
      l && this.token && (u.Authorization = `Bearer ${this.token}`);
      const d = await fetch(`${this.baseUrl}${e}`, {
        method: i,
        headers: u,
        body: a !== void 0 ? JSON.stringify(a) : void 0,
        signal: r.signal
      });
      if (!d.ok) {
        const p = await d.text().catch(() => "");
        throw new Error(`HTTP ${d.status}: ${p || d.statusText}`);
      }
      return await d.json();
    } finally {
      clearTimeout(n), this.activeControllers.delete(r);
    }
  }
  async checkHealth() {
    var t;
    const e = (/* @__PURE__ */ new Date()).toISOString();
    try {
      const i = await this.request("/health", { method: "GET", timeoutMs: 4e3, requireAuth: !1 });
      let a = "local_deterministic", c = !1;
      if (this.token)
        try {
          const l = await this.request("/capabilities", {
            method: "GET",
            timeoutMs: 4e3
          });
          c = !0, (t = l.ai_provider) != null && t.provider && (a = l.ai_provider.provider);
        } catch {
          c = !1;
        }
      return {
        connected: i.status === "ok",
        authenticated: c,
        url: this.baseUrl,
        version: i.version ?? null,
        ocrAvailable: !!i.ocr_available,
        ocrEngine: i.ocr_engine ?? "unavailable",
        opencvAvailable: !!i.opencv_available,
        visionProvider: a,
        lastCheckedAt: e,
        error: c ? null : "Backend token missing or invalid — paste token from backend/.labpilot_token in Settings."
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
  async requestAgentNextAction(e) {
    return this.request("/agent/next-action", {
      method: "POST",
      body: e,
      timeoutMs: 12e4
    });
  }
}
function re(s, e, t, i, a = !1) {
  if (e <= 0 || t <= 0)
    throw new Error("Invalid screenshot dimensions for coordinate mapping.");
  if (a) {
    const p = i.viewportWidth > 0 ? i.viewportWidth / e : 1 / (i.devicePixelRatio || 1), _ = i.viewportHeight > 0 ? i.viewportHeight / t : 1 / (i.devicePixelRatio || 1), I = s.x * p, h = s.y * _;
    return q({ x: I, y: h }, i);
  }
  const c = Math.max(0, Math.min(1, s.x / e)), l = Math.max(0, Math.min(1, s.y / t)), r = i.viewportRect.x + i.iframeOffsetX + i.letterbox.offsetX, n = i.viewportRect.y + i.iframeOffsetY + i.letterbox.offsetY, u = r + c * i.letterbox.contentWidth, d = n + l * i.letterbox.contentHeight;
  return q({ x: u, y: d }, i);
}
function P(s, e, t) {
  const i = Math.max(0, Math.min(1, s)), a = Math.max(0, Math.min(1, e)), c = t.viewportRect.x + t.iframeOffsetX + t.letterbox.offsetX, l = t.viewportRect.y + t.iframeOffsetY + t.letterbox.offsetY;
  return q(
    {
      x: c + i * t.letterbox.contentWidth,
      y: l + a * t.letterbox.contentHeight
    },
    t
  );
}
function q(s, e) {
  const t = e.viewportRect.x + e.iframeOffsetX + 1, i = e.viewportRect.y + e.iframeOffsetY + 1, a = e.viewportRect.x + e.iframeOffsetX + Math.max(1, e.viewportRect.width - 1), c = e.viewportRect.y + e.iframeOffsetY + Math.max(1, e.viewportRect.height - 1);
  return {
    x: Math.round(Math.max(t, Math.min(a, s.x)) * 100) / 100,
    y: Math.round(Math.max(i, Math.min(c, s.y)) * 100) / 100
  };
}
function ce(s, e, t) {
  const i = s.viewportWidth > 0 ? e / s.viewportWidth : s.devicePixelRatio || 1, a = s.viewportHeight > 0 ? t / s.viewportHeight : s.devicePixelRatio || 1, c = Math.max(0, Math.floor((s.viewportRect.x + s.iframeOffsetX) * i)), l = Math.max(0, Math.floor((s.viewportRect.y + s.iframeOffsetY) * a)), r = Math.min(e - c, Math.max(1, Math.ceil(s.viewportRect.width * i))), n = Math.min(t - l, Math.max(1, Math.ceil(s.viewportRect.height * a)));
  return { x: c, y: l, width: r, height: n };
}
function le(s, e) {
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
  "for more information",
  "expand this hint",
  "collapse this hint"
], ue = [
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
], pe = [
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
], G = /(?:`([^`]+)`|"([^"]{1,80})"|'([^']{1,80})')/g, H = /([A-Za-z]:\\[^\s,;\\"']+|\/(?:etc|var|home|opt|usr|tmp|root)\/[^\s,;\\"']+)/g;
function B(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
function ge(s) {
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
    if (s.includes(t)) return i;
  return null;
}
function me(s, e, t, i, a, c) {
  return e.isTextInput ? "fill_instruction_input" : e.isVerifyCheckbox || i && !e.isCheckbox ? "read" : e.isCheckbox ? "check_task" : s.includes("next") && (s.includes("button") || s.includes("page") || s.includes("click next")) ? "navigate_next" : s.includes("previous") && (s.includes("button") || s.includes("page")) ? "navigate_prev" : t && (s.includes("settings") || s.includes("gear")) ? "click_dom" : (s.includes("log in") || s.includes("login") || s.includes("sign in")) && s.includes("password") ? "login_vm" : /\b(?:switch\s+to|select\s+the\s+(?:vm|machine)|resources\s+tab)\b/i.test(s) ? "select_vm" : e.isCode || a && /\b(?:run|execute|command|terminal|powershell|prompt)\b/i.test(s) ? "run_command" : e.isTypeText ? /^(sudo|su|cd|ls|cat|grep|sed|awk|nano|vi|vim|ip|ifconfig|ipconfig|hostname|systemctl|service|curl|wget|ping|chmod|chown|mkdir|rm|cp|mv|echo|apt|yum|dnf|whoami|pwd|netstat|ss|ps|journalctl|tail|head|find)\b/i.test(s.trim()) ? "run_command" : "type_text" : c && /\b(?:type|enter|input)\b/i.test(s) ? "type_text" : s.includes("double-click") || s.includes("double click") ? "double_click" : s.includes("right-click") || s.includes("right click") ? "right_click" : /\b(?:open|launch|start)\s+(?:the\s+)?(?:powershell|command\s+prompt|cmd|terminal|bash|file\s+explorer|notepad|windows\s+settings|control\s+panel|server\s+manager|browser|start\s+menu)\b/i.test(s) ? "open_app" : /\b(?:click|select|press)\s+(?:the\s+)?["'`a-z]/i.test(s) && !/\b(?:in\s+this\s+lab|you\s+do\s+not\s+need|are\s+already\s+installed|will\s+be\s+accessed)\b/i.test(s) ? "click" : "read";
}
function fe(s, e) {
  const t = [], i = /"([^"]{2,40})"|'([^']{2,40})'/g;
  let a;
  for (; (a = i.exec(s)) !== null; ) {
    const l = a[1] || a[2];
    l && !t.includes(l) && t.push(l);
  }
  const c = [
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
  for (const [l, r] of c)
    e.includes(l) && !t.includes(r) && t.push(r);
  return t;
}
function be(s) {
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
  ), a = i.toLowerCase(), c = he.some((h) => h.test(t)), l = s.availableVms.map((h) => h.name), r = l.filter((h) => new RegExp(`\\b${B(h)}\\b`, "i").test(i)), n = pe.some((h) => a.includes(h)), u = (n || r.length > 0) && !(c && !n && r.length === 0), d = [];
  let p = 0;
  for (const h of e) {
    const f = h.text.trim();
    if (!f) continue;
    p += 1;
    const A = f.toLowerCase(), v = ["h1", "h2", "h3", "h4"].includes(h.tag.toLowerCase()) || de.some((w) => A.startsWith(w)) || f.length < 4, k = [
      "optional",
      "if you wish",
      "if desired",
      "you may choose",
      "leave unchanged",
      "customize"
    ].some((w) => A.includes(w)), o = !h.isTextInput && (f.includes("?") || ["record the", "what is the", "enter the observed", "note the output", "answer:"].some(
      (w) => A.includes(w)
    )), m = o || ["verify", "observe", "confirm", "check that", "notice that"].some((w) => A.includes(w)), y = ue.some((w) => A.includes(w)), E = [], T = [];
    if (h.isCode || h.isTypeText)
      E.push(f), T.push(f);
    else {
      G.lastIndex = 0;
      let w;
      for (; (w = G.exec(f)) !== null; ) {
        const N = w[1] || w[2] || w[3];
        N && (T.push(N), ["run", "execute", "command", "terminal", "powershell", "prompt"].some(
          (ee) => A.includes(ee)
        ) && E.push(N));
      }
      for (H.lastIndex = 0; (w = H.exec(f)) !== null; )
        w[1] && !T.includes(w[1]) && T.push(w[1]);
    }
    let R = l.find((w) => new RegExp(`\\b${B(w)}\\b`, "i").test(f)) ?? null;
    if (!R && !h.isCode && !h.isTypeText) {
      const w = f.match(/\b(?:switch\s+to|on|select)\s+(?:the\s+)?([A-Z][A-Za-z0-9_-]{2,24})\b/);
      w && !/^(The|This|That|Terminal|Window|Browser|Instructions|Resources|Settings|Next|Previous|Wazuh|Verify|Check|Enter|Click|Open|Run|Select)$/i.test(
        w[1]
      ) && (R = w[1]);
    }
    !R && u && !h.isCode && !h.isTypeText && (R = s.activeVm ?? null), d.push({
      stepIndex: p,
      originalInstruction: f,
      isOptional: k,
      isQuestion: o,
      requiresObservation: m,
      isExplanatoryOnly: v && !h.isCheckbox,
      isDestructive: y,
      targetVm: R,
      requiredApplication: ge(A),
      actionHint: me(
        A,
        h,
        c,
        v,
        E.length > 0,
        T.length > 0
      ),
      exactValues: T,
      commands: E,
      uiTargets: fe(f, A),
      prerequisites: p > 1 ? [p - 1] : [],
      alreadyCompleted: h.checked,
      isVerifyCheckbox: h.isVerifyCheckbox,
      domSelector: h.selector,
      nativeTypeButtonSelector: h.nativeTypeButtonSelector
    });
  }
  const _ = d.filter((h) => !h.isExplanatoryOnly).length, I = c && !u ? `Page ${s.pageNumber}/${s.totalPages}: Instructions pane display settings (no VM login required)` : `Page ${s.pageNumber}/${s.totalPages}: ${_} actionable instruction step(s)`;
  return {
    pageNumber: s.pageNumber,
    totalPages: s.totalPages,
    summary: I,
    involvesVmInteraction: u,
    involvesPaneSettings: c,
    requiredVms: r,
    steps: d
  };
}
const we = [
  [
    /\b(password|passwd|pwd|passcode|secret|api[_-]?key|token|bearer)\s*[:=]\s*(['"]?)([^\s'",;}{]+)\2/gi,
    "$1: [REDACTED]"
  ],
  [/(Pa\$\$w0rd[^\s]*|P@ssw0rd[^\s]*|Admin123[^\s]*|Passw0rd[^\s]*)/gi, "[REDACTED_CREDENTIAL]"],
  [/\bAIza[0-9A-Za-z\-_]{20,}\b/g, "[REDACTED_API_KEY]"],
  [/\blp_[0-9A-Za-z\-_]{20,}\b/g, "[REDACTED_LOCAL_TOKEN]"]
];
function C(s, e = []) {
  if (!s) return s;
  let t = s;
  for (const [i, a] of we)
    t = t.replace(i, a);
  for (const i of e)
    i && i.length >= 3 && (t = t.split(i).join("[REDACTED]"));
  return t;
}
const ve = {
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
}, J = {
  maxAttempts: 3,
  baseDelayMs: 600,
  maxDelayMs: 4e3
};
class M {
  constructor(e = "IDLE") {
    g(this, "_state");
    g(this, "_history", []);
    this._state = e;
  }
  get state() {
    return this._state;
  }
  get history() {
    return [...this._history];
  }
  canTransition(e) {
    return e === this._state ? !0 : ve[this._state].includes(e);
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
function ye(s, e = J) {
  const t = Math.max(1, s), i = e.baseDelayMs * Math.pow(2, t - 1);
  return Math.min(e.maxDelayMs, i);
}
function _e(s, e = J) {
  return s >= e.maxAttempts;
}
function Te(s) {
  var k;
  const { parsed: e, activeVm: t, availableVms: i, vmScreenState: a, checkYourWork: c } = s, l = s.hasNextPage ?? e.pageNumber < e.totalPages, r = [], n = [], u = e.pageNumber;
  if (e.involvesPaneSettings && !e.involvesVmInteraction) {
    const o = `p${u}-open-settings`, m = `p${u}-verify-display-options`, y = `p${u}-close-settings`, E = `p${u}-next-page`;
    return r.push({
      taskId: o,
      instructionPage: u,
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
    }), r.push({
      taskId: m,
      instructionPage: u,
      originalInstruction: "Verify that text-size and color-mode options are visible; leave optional display settings unchanged.",
      targetVm: "instructions_pane",
      requiredApplication: "Skillable Instructions Pane",
      requiredAction: "verify_dom",
      targetElement: "Text size and color mode options",
      expectedResult: "Text size and color mode controls are visible and unchanged",
      verificationMethod: "dom_display_options_visible",
      dependencies: [o],
      status: "pending",
      retryCount: 0,
      confidence: 0.98,
      requiresConfirmation: !1,
      isOptional: !1
    }), r.push({
      taskId: y,
      instructionPage: u,
      originalInstruction: "Close the Settings dialog and verify the instructions pane is restored.",
      targetVm: "instructions_pane",
      requiredApplication: "Skillable Instructions Pane",
      requiredAction: "click_dom",
      targetElement: "Close Settings button",
      expectedResult: "Settings dialog is closed and instructions pane is restored",
      verificationMethod: "dom_settings_dialog_closed",
      dependencies: [m],
      status: "pending",
      retryCount: 0,
      confidence: 0.98,
      requiresConfirmation: !1,
      isOptional: !1,
      domSelector: "[data-labpilot='settings-close'], .settings-dialog button[aria-label*='Close' i], #closeSettingsBtn"
    }), l && r.push({
      taskId: E,
      instructionPage: u,
      originalInstruction: `Click Next to proceed from page ${u} to page ${u + 1}.`,
      targetVm: "instructions_pane",
      requiredApplication: "Skillable Instructions Pane",
      requiredAction: "navigate_next",
      targetElement: "Next button",
      expectedResult: `Page advances beyond page ${u}`,
      verificationMethod: "dom_page_incremented",
      dependencies: [y],
      status: "pending",
      retryCount: 0,
      confidence: 0.98,
      requiresConfirmation: !1,
      isOptional: !1,
      domSelector: "[data-labpilot='next-page'], button.next-page, #nextPageBtn"
    }), a === "login_screen" && n.push(
      "Administrator login screen is visible, but current instruction only targets the instructions pane; skipping VM login."
    ), {
      tasks: r,
      nextProposal: U(
        r[0],
        "Current instruction is about changing instructions pane display via Settings gear; VM login is not required."
      ),
      warnings: n
    };
  }
  let d = null, p = t || ((k = i[0]) == null ? void 0 : k.name) || "current_lab_vm", _ = !1, I = !1;
  const h = e.steps.find(
    (o) => !o.isExplanatoryOnly && !o.alreadyCompleted && o.actionHint !== "read" && !o.isVerifyCheckbox
  ), f = (h == null ? void 0 : h.actionHint) === "select_vm" && h.targetVm || h != null && h.targetVm && h.targetVm.toLowerCase() !== p.toLowerCase() ? h.targetVm : null;
  if (e.involvesVmInteraction && f && f.toLowerCase() !== p.toLowerCase()) {
    const o = f, m = `p${u}-select-vm-${o}`;
    r.push({
      taskId: m,
      instructionPage: u,
      originalInstruction: `Switch active virtual machine to ${o}.`,
      targetVm: o,
      requiredApplication: "Skillable Resources Tab",
      requiredAction: "select_vm",
      targetElement: `VM ${o}`,
      inputValue: o,
      expectedResult: `Active virtual machine changes to ${o}`,
      verificationMethod: "dom_active_vm_matches",
      dependencies: [],
      status: "pending",
      retryCount: 0,
      confidence: 0.94,
      requiresConfirmation: !1,
      isOptional: !1
    }), d = m, p = o, _ = !0;
  }
  if (e.involvesVmInteraction && a === "login_screen") {
    const o = `p${u}-login-${p}`;
    r.push({
      taskId: o,
      instructionPage: u,
      originalInstruction: `Sign in to ${p} using lab-supplied credentials.`,
      targetVm: p,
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
    }), d = o, I = !0;
  }
  const A = /* @__PURE__ */ new Set();
  let v = p;
  for (const o of e.steps) {
    if (o.isExplanatoryOnly || o.alreadyCompleted || o.actionHint === "read" || o.isVerifyCheckbox || o.isOptional && !o.isQuestion || o.actionHint === "navigate_next" || I && o.actionHint === "login_vm") continue;
    if (o.actionHint === "select_vm" && o.targetVm) {
      if (_ && o.targetVm.toLowerCase() === v.toLowerCase())
        continue;
      v = o.targetVm;
    } else if (_ && o.actionHint === "select_vm")
      continue;
    const m = `p${u}-s${o.stepIndex}`, y = o.actionHint === "select_vm" ? o.targetVm || v : e.involvesVmInteraction ? v : "instructions_pane", E = o.uiTargets[0] || o.requiredApplication || "active_window";
    let T = o.commands[0] ?? o.exactValues[0];
    if (o.actionHint === "select_vm" && !T && (T = y), !T && o.actionHint === "open_app" && o.requiredApplication && (T = o.requiredApplication), o.actionHint === "run_command" || o.actionHint === "type_text") {
      if (!T || /^\d{1,5}$/.test(T.trim()))
        continue;
      const N = `${v.toLowerCase()}::${T.trim()}`;
      if (A.has(N)) continue;
      A.add(N);
    }
    const R = o.isDestructive || o.isQuestion;
    let w = "vision_visual_and_ocr";
    o.actionHint === "select_vm" ? w = "dom_active_vm_matches" : o.actionHint === "login_vm" ? w = "vision_desktop_ready" : o.actionHint === "check_task" ? w = "dom_checkbox_checked" : o.actionHint === "fill_instruction_input" ? w = "dom_input_filled" : o.actionHint === "inspect_result" && (w = "observation_check"), r.push({
      taskId: m,
      instructionPage: u,
      originalInstruction: o.originalInstruction,
      targetVm: o.actionHint === "fill_instruction_input" ? p : y,
      requiredApplication: o.actionHint === "fill_instruction_input" ? "Terminal + Instructions Textbox" : o.requiredApplication || (e.involvesVmInteraction ? "Guest OS" : "Instructions Pane"),
      requiredAction: o.actionHint,
      targetElement: o.actionHint === "fill_instruction_input" ? "Instruction textbox" : E,
      inputValue: T,
      expectedResult: o.actionHint === "run_command" ? "Command executes cleanly in terminal without errors" : o.actionHint === "open_app" ? `${o.requiredApplication || "Application"} opens on guest desktop` : o.actionHint === "check_task" ? "Instruction checkbox is checked" : o.actionHint === "fill_instruction_input" ? "Observed value from VM is entered into the instruction textbox" : o.actionHint === "inspect_result" ? "Observed state recorded from lab environment" : "Expected UI state is visible",
      verificationMethod: w,
      dependencies: d ? [d] : [],
      status: "pending",
      retryCount: 0,
      confidence: o.isQuestion ? 0.78 : 0.9,
      requiresConfirmation: R,
      isOptional: o.isOptional,
      domSelector: o.domSelector,
      nativeTypeButtonSelector: o.nativeTypeButtonSelector
    }), d = m;
  }
  if (c != null && c.hasVerifyButton && (c.total === 0 || c.passed < c.total)) {
    const o = `p${u}-verify-checks`;
    r.push({
      taskId: o,
      instructionPage: u,
      originalInstruction: `Click Verify under 'Check your work' and confirm all ${c.total || "lab"} requirement checks pass before proceeding.`,
      targetVm: "instructions_pane",
      requiredApplication: "Skillable Check Your Work",
      requiredAction: "verify_lab_checks",
      targetElement: "Verify button",
      expectedResult: "All 'Check your work' requirements are checked and verified",
      verificationMethod: "dom_all_checks_passed",
      dependencies: d ? [d] : [],
      status: "pending",
      retryCount: 0,
      confidence: 0.97,
      requiresConfirmation: !1,
      isOptional: !1
    }), d = o;
  }
  return l && !r.some((o) => o.requiredAction === "navigate_next") && r.push({
    taskId: `p${u}-next-page`,
    instructionPage: u,
    originalInstruction: "Click Next to proceed to the next instruction page.",
    targetVm: "instructions_pane",
    requiredApplication: "Skillable Instructions Pane",
    requiredAction: "navigate_next",
    targetElement: "Next button",
    expectedResult: "Instructions pane advances to the next page",
    verificationMethod: "dom_page_incremented",
    dependencies: d ? [d] : [],
    status: "pending",
    retryCount: 0,
    confidence: 0.96,
    requiresConfirmation: !1,
    isOptional: !1,
    domSelector: "[data-labpilot='next-page'], button.next-page, #nextPageBtn"
  }), {
    tasks: r,
    nextProposal: r[0] ? U(r[0], "Next verified planned step on current instruction page.") : null,
    warnings: n
  };
}
function U(s, e) {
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
function x(s) {
  return new Promise((e) => setTimeout(e, s));
}
class Se {
  constructor() {
    g(this, "attachedTabId", null);
    g(this, "heldKeys", []);
    g(this, "mousePressedAt", null);
    g(this, "aborted", !1);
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
    return new Promise((a, c) => {
      chrome.debugger.sendCommand({ tabId: e }, t, i, (l) => {
        chrome.runtime.lastError ? c(new Error(chrome.runtime.lastError.message)) : a(l);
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
    const a = i.button ?? "left", c = i.clickCount ?? 1;
    await this.moveMouse(e, t), await x(30);
    for (let l = 1; l <= c; l++)
      this.mousePressedAt = { x: e, y: t, button: a }, await this.send("Input.dispatchMouseEvent", {
        type: "mousePressed",
        x: e,
        y: t,
        button: a,
        clickCount: l
      }), await x(35), await this.send("Input.dispatchMouseEvent", {
        type: "mouseReleased",
        x: e,
        y: t,
        button: a,
        clickCount: l
      }), this.mousePressedAt = null, l < c && await x(55);
  }
  async drag(e, t, i, a, c = 10) {
    await this.moveMouse(e, t), this.mousePressedAt = { x: e, y: t, button: "left" }, await this.send("Input.dispatchMouseEvent", {
      type: "mousePressed",
      x: e,
      y: t,
      button: "left",
      clickCount: 1
    });
    for (let l = 1; l <= c; l++) {
      const r = e + (i - e) * l / c, n = t + (a - t) * l / c;
      await this.send("Input.dispatchMouseEvent", {
        type: "mouseMoved",
        x: r,
        y: n,
        button: "left",
        buttons: 1
      }), await x(20);
    }
    await this.send("Input.dispatchMouseEvent", {
      type: "mouseReleased",
      x: i,
      y: a,
      button: "left",
      clickCount: 1
    }), this.mousePressedAt = null;
  }
  async scroll(e, t, i, a) {
    await this.send("Input.dispatchMouseEvent", {
      type: "mouseWheel",
      x: e,
      y: t,
      deltaX: i,
      deltaY: a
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
    }), await x(20), await this.send("Input.dispatchKeyEvent", {
      type: "keyUp",
      key: t.key,
      code: t.code,
      windowsVirtualKeyCode: t.windowsVirtualKeyCode,
      nativeVirtualKeyCode: t.windowsVirtualKeyCode
    }), this.heldKeys = this.heldKeys.filter((i) => i !== t);
  }
  async pressKeyCombo(e) {
    const t = e.map((a) => $[a] ?? this.charToKeySpec(a));
    let i = 0;
    for (const a of t)
      a.key === "Alt" && (i |= 1), a.key === "Control" && (i |= 2), a.key === "Meta" && (i |= 4), a.key === "Shift" && (i |= 8);
    for (const a of t)
      this.heldKeys.push(a), await this.send("Input.dispatchKeyEvent", {
        type: "rawKeyDown",
        key: a.key,
        code: a.code,
        windowsVirtualKeyCode: a.windowsVirtualKeyCode,
        modifiers: i
      }), await x(20);
    for (const a of [...t].reverse())
      await this.send("Input.dispatchKeyEvent", {
        type: "keyUp",
        key: a.key,
        code: a.code,
        windowsVirtualKeyCode: a.windowsVirtualKeyCode,
        modifiers: i
      }), this.heldKeys = this.heldKeys.filter((c) => c !== a), await x(15);
  }
  /**
   * Types text reliably into streamed remote desktops using character-by-character
   * keyDown/char/keyUp with explicit ShiftLeft press/release for uppercase & shifted symbols
   * (e.g., Passw0rd!) so HTML5 RDP/VNC/Hyper-V keyboard handlers never drop Shift.
   */
  async typeText(e, t = 32) {
    const i = $.Shift;
    for (const a of e) {
      if (this.aborted)
        throw new Error("Text typing cancelled by emergency stop.");
      if (a === `
` || a === "\r") {
        await this.pressKey("Enter");
        continue;
      }
      const c = this.charToKeySpec(a), l = /[A-Z~!@#$%^&*()_+{}|:"<>?]/.test(a), r = l ? 8 : 0;
      l && (this.heldKeys.push(i), await this.send("Input.dispatchKeyEvent", {
        type: "rawKeyDown",
        key: i.key,
        code: i.code,
        windowsVirtualKeyCode: i.windowsVirtualKeyCode,
        modifiers: 8
      })), await this.send("Input.dispatchKeyEvent", {
        type: "rawKeyDown",
        key: a,
        code: c.code,
        windowsVirtualKeyCode: c.windowsVirtualKeyCode,
        modifiers: r
      }), await this.send("Input.dispatchKeyEvent", {
        type: "char",
        text: a,
        unmodifiedText: a,
        key: a,
        code: c.code,
        windowsVirtualKeyCode: c.windowsVirtualKeyCode,
        modifiers: r
      }), await this.send("Input.dispatchKeyEvent", {
        type: "keyUp",
        key: a,
        code: c.code,
        windowsVirtualKeyCode: c.windowsVirtualKeyCode,
        modifiers: r
      }), l && (await this.send("Input.dispatchKeyEvent", {
        type: "keyUp",
        key: i.key,
        code: i.code,
        windowsVirtualKeyCode: i.windowsVirtualKeyCode,
        modifiers: 0
      }), this.heldKeys = this.heldKeys.filter((n) => n !== i)), t > 0 && await x(t);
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
    const c = {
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
    return c ? { key: e, code: c[0], windowsVirtualKeyCode: c[1], text: e } : { key: e, code: "", windowsVirtualKeyCode: e.charCodeAt(0), text: e };
  }
}
const Y = 2;
class ke {
  constructor() {
    g(this, "vms", /* @__PURE__ */ new Map());
  }
  syncFromResources(e, t) {
    for (const i of e) {
      const a = i.name.toLowerCase(), c = this.vms.get(a);
      this.vms.set(a, {
        ...i,
        isActive: i.name.toLowerCase() === t.toLowerCase() || i.isActive,
        loginState: (c == null ? void 0 : c.loginState) ?? i.loginState ?? "unknown",
        failedLoginAttempts: (c == null ? void 0 : c.failedLoginAttempts) ?? 0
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
    const i = e.toLowerCase(), a = this.vms.get(i);
    a && (a.loginState = t, t === "logged_in" && (a.failedLoginAttempts = 0));
  }
  recordFailedLogin(e) {
    const t = e.toLowerCase(), i = this.vms.get(t);
    if (!i)
      return { lockedOut: !1, attempts: 1 };
    i.failedLoginAttempts = (i.failedLoginAttempts ?? 0) + 1;
    const a = i.failedLoginAttempts >= Y;
    return a && (i.loginState = "locked"), { lockedOut: a, attempts: i.failedLoginAttempts };
  }
  canAttemptLogin(e) {
    const t = this.getVm(e);
    return t ? (t.failedLoginAttempts ?? 0) >= Y ? {
      allowed: !1,
      reason: `Login halted for ${t.name} after ${t.failedLoginAttempts} failed attempts to prevent account lockout.`
    } : { allowed: !0 } : { allowed: !0 };
  }
}
const V = "labpilot_checkpoint_v1", D = "labpilot_settings_v1", L = {
  backendUrl: "http://127.0.0.1:8765",
  backendToken: "",
  calibrationHighlightEnabled: !0,
  maxRetriesPerTask: 3,
  lowTimeWarningMinutes: 10,
  aiConfig: {
    provider: "local_deterministic",
    externalAiEnabled: !1,
    model: "gemini-2.5-flash",
    apiBase: "https://generativelanguage.googleapis.com/v1beta",
    apiKey: "",
    timeoutSeconds: 30
  }
};
function S(s) {
  return new Promise((e) => setTimeout(e, s));
}
class Ee {
  constructor(e) {
    g(this, "fsm", new M("IDLE"));
    g(this, "mode", "FULL_AUTOMATION");
    g(this, "settings", { ...L, aiConfig: { ...L.aiConfig } });
    g(this, "backend", new oe(L.backendUrl, L.backendToken));
    g(this, "cdp", new Se());
    g(this, "vmManager", new ke());
    g(this, "sessionId", null);
    g(this, "boundTabId", null);
    g(this, "lab", null);
    g(this, "lastSurface", null);
    g(this, "tasks", []);
    g(this, "plannedPageSignature", null);
    g(this, "currentTaskId", null);
    g(this, "pendingProposal", null);
    g(this, "pendingApprovalReason", null);
    g(this, "screenState", "unknown");
    g(this, "lastAiReasoning", null);
    g(this, "agentHistory", []);
    g(this, "expandedHintPages", /* @__PURE__ */ new Set());
    g(this, "lastAgentFingerprint", "");
    g(this, "repeatedAgentCount", 0);
    g(this, "lastError", null);
    g(this, "recommendedSolution", null);
    g(this, "calibrationStatus", "uncalibrated");
    g(this, "report", null);
    g(this, "logs", []);
    g(this, "pagesProcessed", /* @__PURE__ */ new Set());
    g(this, "backendHealth", {
      connected: !1,
      url: L.backendUrl,
      version: null,
      ocrAvailable: !1,
      ocrEngine: "unavailable",
      opencvAvailable: !1,
      visionProvider: "offline",
      lastCheckedAt: null,
      error: "Not checked yet"
    });
    g(this, "stopRequested", !1);
    g(this, "pauseRequested", !1);
    g(this, "loopRunning", !1);
    g(this, "approvalResolver", null);
    g(this, "onSnapshotChanged");
    this.onSnapshotChanged = e;
  }
  async hydrate() {
    try {
      const e = await chrome.storage.local.get([D, V]);
      if (e[D]) {
        const t = e[D];
        this.settings = {
          ...L,
          ...t,
          aiConfig: { ...L.aiConfig, ...t.aiConfig ?? {} }
        }, this.backend.configure(this.settings.backendUrl, this.settings.backendToken);
      }
      if (e[V]) {
        const t = e[V];
        t.mode && (this.mode = t.mode), Array.isArray(t.tasks) && (this.tasks = t.tasks), Array.isArray(t.logs) && (this.logs = t.logs.slice(-80)), Array.isArray(t.pagesProcessed) && (this.pagesProcessed = new Set(t.pagesProcessed)), t.sessionId && (this.sessionId = t.sessionId), t.state && ["ANALYZING", "PLANNING", "EXECUTING", "WAITING", "VERIFYING", "RETRYING"].includes(t.state) && (this.fsm = new M("PAUSED"), this.addLog("Service worker restored", "Session checkpoint", "info", "Resumed safely in PAUSED state after worker restart."));
      }
    } catch {
    }
    await this.checkBackendHealth(), this.backendHealth.connected && this.settings.backendToken && (await this.backend.configureAiProvider(this.settings.aiConfig).catch(() => {
    }), await this.checkBackendHealth()), this.emitSnapshot();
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
    }, this.backend.configure(this.settings.backendUrl, this.settings.backendToken), await chrome.storage.local.set({ [D]: this.settings }).catch(() => {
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
      lastAiReasoning: this.lastAiReasoning,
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
    le(this.lastSurface, e) && (this.lastSurface = e, this.lab && (this.lab = { ...this.lab, desktopSurface: e }), this.calibrationStatus = e.detected ? "calibrated" : "stale", this.addLog(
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
      const a = P(0.5, 0.5, i);
      await this.sendToTab(this.boundTabId, {
        type: "HIGHLIGHT_TARGET",
        x: a.x,
        y: a.y,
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
    if (await this.checkBackendHealth(), this.backendHealth.connected && this.settings.backendToken) {
      await this.backend.configureAiProvider(this.settings.aiConfig).catch(() => {
      });
      try {
        const a = await this.backend.startSession({
          lab_title: i.labTitle,
          tab_id: this.boundTabId,
          mode: this.mode,
          current_page: i.currentPage,
          total_pages: i.totalPages,
          active_vm: i.activeVm
        });
        this.sessionId = a.session_id;
      } catch (a) {
        this.sessionId = `local_${Date.now()}`, this.addLog("Backend session fallback", "Local engine", "warning", C(String(a)));
      }
    } else
      this.sessionId = `local_${Date.now()}`;
    return this.lastAiReasoning = null, this.repeatedAgentCount = 0, this.lastAgentFingerprint = "", this.addLog(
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
    if (this.stopRequested = !1, this.pauseRequested = !1, this.cdp.resetAbort(), this.isMultimodalAgentActive())
      return await this.refreshActiveLab(e), await this.executeMultimodalAgentTurn(!0), this.fsm.state !== "STOPPED" && this.fsm.state !== "FAILED" && this.fsm.state !== "COMPLETED" && this.safeTransition("PAUSED", "Single AI step completed"), this.persistCheckpoint(), this.emitSnapshot(), this.getSnapshot();
    (!this.lab || this.plannedPageSignature !== this.lab.pageSignature || this.tasks.every((i) => i.status === "verified" || i.status === "skipped")) && (await this.refreshActiveLab(e), await this.analyzeAndPlanCurrentPage());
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
    var c;
    const e = this.tasks.filter((l) => l.status === "verified").length, t = this.tasks.filter((l) => l.status === "failed").length, i = this.tasks.filter((l) => l.status === "needs_review").length, a = this.tasks.filter((l) => l.status === "pending" || l.status === "in_progress").length;
    return this.report = {
      generatedAt: (/* @__PURE__ */ new Date()).toISOString(),
      labTitle: ((c = this.lab) == null ? void 0 : c.labTitle) ?? "Unknown Laboratory",
      pagesProcessed: Array.from(this.pagesProcessed).sort((l, r) => l - r),
      verifiedCount: e,
      failedCount: t,
      needsReviewCount: i,
      remainingCount: a,
      tasks: this.tasks.map((l) => ({
        taskId: l.taskId,
        page: l.instructionPage,
        instruction: C(l.originalInstruction),
        status: l.status,
        evidence: l.observedEvidence ? C(l.observedEvidence) : void 0,
        error: l.errorInfo ? C(l.errorInfo) : void 0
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
            this.safeTransition("WAITING", `Lab is ${e.connectionStatus}`), this.emitSnapshot(), await S(1500);
            continue;
          }
          if (this.isMultimodalAgentActive()) {
            if (!await this.executeMultimodalAgentTurn(!1) || this.stopRequested || this.pauseRequested)
              break;
            await this.interruptibleSleep(350);
            continue;
          }
          (this.plannedPageSignature === e.pageSignature ? this.tasks.filter((c) => c.instructionPage === e.currentPage) : []).length === 0 && await this.analyzeAndPlanCurrentPage();
          const i = this.tasks.find(
            (c) => c.instructionPage === e.currentPage && c.status === "pending"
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
          await S(250);
        }
      } catch (e) {
        if (!this.stopRequested) {
          const t = C(e instanceof Error ? e.message : String(e));
          this.lastError = t, this.recommendedSolution = "Inspect activity log, click Recalibrate Desktop, and Retry Failed Step.", this.safeTransition("FAILED", t), this.addLog("Execution error", "Engine loop", "failed", t);
        }
      } finally {
        this.loopRunning = !1, this.persistCheckpoint(), this.emitSnapshot();
      }
    }
  }
  async analyzeAndPlanCurrentPage() {
    var c;
    if (!this.lab || !this.boundTabId) return;
    this.safeTransition("ANALYZING", `Analyzing page ${this.lab.currentPage}`), this.emitSnapshot();
    try {
      const l = await this.sendToTab(this.boundTabId, {
        type: "EXPAND_INSTRUCTION_HINTS"
      });
      l != null && l.expanded && l.expanded > 0 && (await S(250), await this.refreshActiveLab(this.boundTabId), this.addLog("Expanded hints", `${l.expanded} hint panel(s)`, "info"));
    } catch {
    }
    if (!this.lab) return;
    const e = await this.captureDesktopFrame();
    if (e && this.backendHealth.connected && this.settings.backendToken)
      try {
        const l = await this.backend.analyzeVision({
          image_base64: e.dataUrl,
          os_hint: ((c = this.lab.availableVms.find((r) => {
            var n;
            return r.name === ((n = this.lab) == null ? void 0 : n.activeVm);
          })) == null ? void 0 : c.osType) ?? "unknown",
          run_ocr: !0
        });
        this.screenState = l.screen_state, l.is_login_screen ? this.vmManager.updateLoginState(this.lab.activeVm, "login_screen") : (l.screen_state === "desktop_ready" || l.screen_state === "terminal_active") && this.vmManager.updateLoginState(this.lab.activeVm, "logged_in");
      } catch {
      }
    this.safeTransition("PLANNING", `Planning page ${this.lab.currentPage}`);
    const t = be({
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
    }), a = this.tasks.filter(
      (l) => l.status === "verified" && l.instructionPage !== this.lab.currentPage
    );
    this.tasks = [...a, ...i.tasks], this.plannedPageSignature = this.lab.pageSignature, this.pagesProcessed.add(this.lab.currentPage), this.pendingProposal = i.nextProposal;
    for (const l of i.warnings)
      this.addLog("Planner notice", `Page ${this.lab.currentPage}`, "info", l);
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
    const i = U(e, e.originalInstruction), a = K(i, this.lab.desktopSurface);
    if (!a.valid)
      return e.status = "failed", e.errorInfo = a.errors.join("; "), this.lastError = e.errorInfo, this.safeTransition("NEEDS_USER_INPUT", "Action blocked by safety validator"), this.addLog("Blocked unsafe action", e.targetElement, "failed", e.errorInfo), !1;
    if (!t && (this.mode === "ASSISTED_AUTOMATION" || a.requiresConfirmation || e.requiresConfirmation)) {
      this.pendingProposal = i, this.pendingApprovalReason = a.requiresConfirmation ? "Confirmation required for sensitive/graded/destructive action." : "Assisted mode: approve proposed action to execute.", this.safeTransition("NEEDS_USER_INPUT", "Awaiting user approval"), this.emitSnapshot();
      const r = await new Promise((n) => {
        this.approvalResolver = n;
      });
      if (this.pendingProposal = null, this.pendingApprovalReason = null, !r || this.stopRequested)
        return e.status = "pending", this.stopRequested || this.safeTransition("PAUSED", "Action not approved"), !1;
    }
    const l = Math.max(1, this.settings.maxRetriesPerTask);
    for (; e.retryCount < l && !this.stopRequested && !this.pauseRequested; ) {
      this.safeTransition("EXECUTING", e.targetElement), this.emitSnapshot();
      const r = await this.captureDesktopFrame(), n = this.lab.currentPage, u = this.lab.pageSignature;
      if ((e.requiredAction === "run_command" || e.requiredAction === "type_text") && r && this.backendHealth.connected && this.settings.backendToken) {
        const p = await this.checkTerminalPrecondition(e, r);
        if (p.alreadySatisfied)
          return e.status = "verified", e.errorInfo = void 0, e.observedEvidence = p.reason, this.addLog(e.requiredAction, e.targetElement, "verified", p.reason), !0;
      }
      try {
        await this.performTaskAction(e, r);
      } catch (p) {
        e.errorInfo = C(p instanceof Error ? p.message : String(p));
      }
      if (this.stopRequested) return !1;
      this.safeTransition("WAITING", "Waiting for expected result"), this.emitSnapshot(), await S(350), this.safeTransition("VERIFYING", e.verificationMethod), this.emitSnapshot();
      const d = await this.verifyTaskOutcome(e, r, n, u);
      if (d.ok)
        return e.status = "verified", e.errorInfo = void 0, e.observedEvidence = d.evidence, this.addLog(e.requiredAction, e.targetElement, "verified", d.evidence), !0;
      if (e.retryCount += 1, e.errorInfo = d.reason, this.addLog(
        `Retry ${e.retryCount}/${l}`,
        e.targetElement,
        "warning",
        d.reason
      ), _e(e.retryCount, { maxAttempts: l }))
        return e.status = "failed", this.lastError = `Failed after ${e.retryCount} attempts: ${d.reason}`, this.recommendedSolution = d.suggestedRecovery || "Verify the guest VM state manually, recalibrate desktop, and click Retry Failed Step.", this.safeTransition("NEEDS_USER_INPUT", "Max retries reached"), this.addLog(e.requiredAction, e.targetElement, "failed", this.lastError), !1;
      this.safeTransition("RETRYING", `Backoff retry #${e.retryCount}`), this.emitSnapshot(), await S(ye(e.retryCount));
    }
    return !1;
  }
  async performTaskAction(e, t) {
    var c, l;
    if (!this.boundTabId || !this.lab) throw new Error("No bound lab tab.");
    if (e.requiredAction === "click_dom" || e.requiredAction === "navigate_next" || e.requiredAction === "navigate_prev") {
      let r;
      e.requiredAction === "navigate_next" ? r = "next-page" : e.requiredAction === "navigate_prev" ? r = "prev-page" : e.verificationMethod === "dom_settings_dialog_open" || /settings\s*gear/i.test(e.targetElement) ? r = "settings-gear" : (e.verificationMethod === "dom_settings_dialog_closed" || /close\s*settings/i.test(e.targetElement)) && (r = "settings-close");
      const n = e.domSelector || (e.requiredAction === "navigate_next" ? "[data-labpilot='next-page'], #nextPageBtn, button.next-page" : "[data-labpilot='prev-page'], #prevPageBtn, button.prev-page"), u = await this.sendToTab(this.boundTabId, {
        type: "EXECUTE_DOM_CLICK",
        selector: n,
        semanticTarget: r
      });
      if (!(u != null && u.ok)) throw new Error((u == null ? void 0 : u.error) || `DOM click failed for ${e.targetElement}`);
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
    if (e.requiredAction === "verify_lab_checks") {
      const r = await this.sendToTab(this.boundTabId, {
        type: "CLICK_VERIFY_BUTTON"
      });
      if (!(r != null && r.ok)) throw new Error((r == null ? void 0 : r.error) || "Unable to click Skillable Verify button");
      await S(3500);
      return;
    }
    const i = this.lab.desktopSurface;
    if (!i.detected)
      throw new Error("Virtual desktop surface not detected. Click Recalibrate Desktop.");
    if (await this.cdp.attach(this.boundTabId), e.requiredAction === "login_vm") {
      const r = this.vmManager.canAttemptLogin(e.targetVm);
      if (!r.allowed)
        throw new Error(r.reason);
      const n = await this.resolveGuestTargetCoords("Password field", i, t, { normX: 0.48, normY: 0.54 });
      await this.highlightIfEnabled(n.x, n.y, "Password field"), await this.cdp.click(n.x, n.y), await S(140);
      const u = await this.sendToTab(this.boundTabId, {
        type: "GET_TRANSIENT_CREDENTIAL",
        vmName: e.targetVm
      });
      if ((c = u == null ? void 0 : u.credential) != null && c.hasTypeTextControl) {
        await this.sendToTab(this.boundTabId, { type: "CLICK_TYPE_PASSWORD", vmName: e.targetVm }), await S(220), await this.cdp.pressKey("Enter");
        return;
      }
      if (!((l = u == null ? void 0 : u.credential) != null && l.password))
        throw new Error("No lab-supplied password found in Resources tab. LabPilot never invents passwords.");
      await this.cdp.typeText(u.credential.password, 28), await S(100), await this.cdp.pressKey("Enter");
      return;
    }
    if (e.requiredAction === "open_app") {
      const r = await this.tryResolveVisualTargetOnly(e.targetElement, i, t);
      if (r) {
        await this.highlightIfEnabled(r.x, r.y, e.targetElement), await this.cdp.click(r.x, r.y, { clickCount: 2 });
        return;
      }
      const n = this.lab.availableVms.find((_) => _.name.toLowerCase() === e.targetVm.toLowerCase()), u = (n == null ? void 0 : n.osType) === "linux" || /kali|linux|ubuntu|centos/i.test(`${this.lab.activeVm} ${e.targetVm}`), d = P(0.5, 0.5, i);
      await this.highlightIfEnabled(d.x, d.y, `Launch ${e.requiredApplication}`), await this.cdp.click(d.x, d.y), await S(150);
      const p = (e.inputValue || e.requiredApplication || e.targetElement || "").trim();
      if (u)
        return /terminal|bash/i.test(p), void 0;
      if (!p || /skillable|settings/i.test(p) && !/windows\s+settings/i.test(p))
        return;
      await this.cdp.pressKeyCombo(["Control", "Escape"]), await S(650), /start\s*menu/i.test(p) || (await this.cdp.typeText(p, 30), await S(550), await this.cdp.pressKey("Enter"));
      return;
    }
    if (e.requiredAction === "fill_instruction_input") {
      if (!e.domSelector)
        throw new Error("Instruction textbox selector not found.");
      const r = e.originalInstruction.toLowerCase(), n = this.lab.availableVms.find((f) => f.name.toLowerCase() === e.targetVm.toLowerCase()), u = (n == null ? void 0 : n.osType) === "linux" || /kali|linux|ubuntu|centos/i.test(this.lab.activeVm);
      let d = "";
      if (/ipv4|ip\s*address|manager.*address/i.test(r) ? d = u ? "hostname -I" : "ipconfig" : /hostname|computer\s*name/i.test(r) ? d = "hostname" : /username|current\s*user|whoami/i.test(r) && (d = "whoami"), d) {
        const f = P(0.45, 0.45, i);
        await this.highlightIfEnabled(f.x, f.y, `Query terminal: ${d}`), await this.cdp.click(f.x, f.y), await S(120), await this.cdp.typeText(d, 25), await S(80), await this.cdp.pressKey("Enter"), await S(950);
      }
      if (!this.backendHealth.connected || !this.settings.backendToken)
        throw new Error(
          "Local CV/OCR backend is offline — start scripts\\start-backend.bat and set the token in Settings so LabPilot can read the terminal output and fill this textbox (LabPilot never fabricates answers)."
        );
      const p = await this.captureDesktopFrame();
      if (!p)
        throw new Error("Unable to capture guest desktop frame for OCR observation.");
      const _ = await this.backend.extractOcr(p.dataUrl), I = this.extractObservedAnswer(r, _.full_text);
      if (!I)
        throw new Error(
          "Could not locate expected observed value in guest terminal OCR output. Check terminal output and enter value manually."
        );
      const h = await this.sendToTab(this.boundTabId, {
        type: "FILL_INSTRUCTION_INPUT",
        selector: e.domSelector,
        value: I
      });
      if (!(h != null && h.ok))
        throw new Error((h == null ? void 0 : h.error) || "Failed to fill instruction textbox.");
      e.inputValue = I;
      return;
    }
    if (e.requiredAction === "run_command" || e.requiredAction === "type_text") {
      e.targetVm && e.targetVm !== "current_lab_vm" && e.targetVm !== "instructions_pane" && this.lab.activeVm && this.lab.activeVm !== "current_lab_vm" && this.lab.activeVm.toLowerCase() !== e.targetVm.toLowerCase() && (this.addLog("VM switch guard", `${this.lab.activeVm} → ${e.targetVm}`, "info"), await this.sendToTab(this.boundTabId, { type: "SELECT_VM", vmName: e.targetVm }).catch(() => {
      }), await this.interruptibleSleep(1400), await this.refreshActiveLab(this.boundTabId));
      const r = await this.resolveGuestTargetCoords(e.targetElement, i, t, { normX: 0.45, normY: 0.45 });
      await this.highlightIfEnabled(r.x, r.y, e.targetElement), await this.cdp.click(r.x, r.y), await this.interruptibleSleep(140);
      const n = e.inputValue || "";
      let u = !1;
      if (e.nativeTypeButtonSelector)
        try {
          const d = await this.sendToTab(this.boundTabId, {
            type: "EXECUTE_DOM_CLICK",
            selector: e.nativeTypeButtonSelector
          });
          if (d != null && d.ok) {
            u = !0;
            const p = Math.min(15e3, Math.max(850, n.length * 34));
            await this.interruptibleSleep(p), await this.waitForDesktopToStabilize(6e3);
          }
        } catch {
          u = !1;
        }
      if (!u && n && await this.cdp.typeText(n, 32), n && (e.requiredAction === "run_command" || this.screenState === "terminal_active" || /kali|linux|ubuntu|terminal|powershell|cmd|sudo|password|passw0rd/i.test(
        `${this.lab.activeVm} ${e.originalInstruction} ${n}`
      ))) {
        await this.interruptibleSleep(140), await this.cdp.pressKey("Enter");
        const p = n.includes(`
`) || n.length > 100 ? 1800 : /^(sudo|su|systemctl|curl|apt|yum)\b/i.test(n.trim()) ? 1100 : 450;
        await this.interruptibleSleep(p), (n.includes(`
`) || n.length > 100) && await this.waitForDesktopToStabilize(6e3);
      }
      return;
    }
    if (e.requiredAction === "key_combo" && e.inputValue) {
      const r = e.inputValue.split("+").map((n) => n.trim());
      await this.cdp.pressKeyCombo(r);
      return;
    }
    const a = await this.resolveGuestTargetCoords(e.targetElement, i, t, { normX: 0.5, normY: 0.5 });
    await this.highlightIfEnabled(a.x, a.y, e.targetElement), e.requiredAction === "double_click" ? await this.cdp.click(a.x, a.y, { clickCount: 2 }) : e.requiredAction === "right_click" ? await this.cdp.click(a.x, a.y, { button: "right" }) : await this.cdp.click(a.x, a.y);
  }
  async verifyTaskOutcome(e, t, i, a) {
    var l;
    if (!this.boundTabId) return { ok: !1, reason: "No bound tab", evidence: "" };
    const c = await this.refreshActiveLab(this.boundTabId);
    if (!c) return { ok: !1, reason: "Could not read updated lab state", evidence: "" };
    switch (e.verificationMethod) {
      case "observation_check":
        return {
          ok: !0,
          reason: "Observed current laboratory state",
          evidence: `page=${c.currentPage}, screen=${this.screenState}`
        };
      case "dom_settings_dialog_open":
        return {
          ok: c.settingsDialogOpen,
          reason: c.settingsDialogOpen ? "Settings dialog opened" : "Settings dialog did not open",
          evidence: `settingsDialogOpen=${c.settingsDialogOpen}`,
          suggestedRecovery: "Click the Settings gear icon in the instructions pane."
        };
      case "dom_display_options_visible": {
        const r = c.hasTextSizeOption && c.hasColorModeOption;
        return {
          ok: r,
          reason: r ? "Verified text-size and color-mode options visible (left unchanged)" : "Display options not both visible in Settings dialog",
          evidence: `hasTextSizeOption=${c.hasTextSizeOption}, hasColorModeOption=${c.hasColorModeOption}`
        };
      }
      case "dom_settings_dialog_closed": {
        const r = !c.settingsDialogOpen && c.instructionsPaneVisible;
        return {
          ok: r,
          reason: r ? "Settings dialog closed and instructions pane restored" : "Settings dialog still open",
          evidence: `settingsDialogOpen=${c.settingsDialogOpen}, instructionsPaneVisible=${c.instructionsPaneVisible}`
        };
      }
      case "dom_page_incremented": {
        const r = !!(a && c.pageSignature !== a), n = c.currentPage > i || r;
        return {
          ok: n,
          reason: n ? `Advanced to next instruction page (page ${c.currentPage}/${c.totalPages})` : `Instructions pane remained on page ${c.currentPage}`,
          evidence: `page=${c.currentPage}/${c.totalPages}, contentChanged=${r}`
        };
      }
      case "dom_active_vm_matches": {
        const r = c.activeVm.toLowerCase() === e.targetVm.toLowerCase();
        return {
          ok: r,
          reason: r ? `Active VM is ${c.activeVm}` : `Active VM is ${c.activeVm}, expected ${e.targetVm}`,
          evidence: `activeVm=${c.activeVm}`
        };
      }
      case "dom_checkbox_checked": {
        const r = c.instructionBlocks.find(
          (u) => u.isCheckbox && u.text.toLowerCase().includes(e.originalInstruction.toLowerCase().slice(0, 20))
        ), n = !!(r != null && r.checked);
        return {
          ok: n,
          reason: n ? "Instruction checkbox confirmed checked" : "Checkbox did not become checked",
          evidence: `checked=${n}`
        };
      }
      case "dom_input_filled": {
        const r = c.instructionBlocks.find(
          (d) => d.isTextInput && (!e.domSelector || d.selector === e.domSelector)
        ), n = ((l = r == null ? void 0 : r.inputValue) == null ? void 0 : l.trim()) || "", u = n.length > 0;
        return {
          ok: u,
          reason: u ? `Entered observed value '${n}' into instruction textbox` : "Instruction textbox is still empty",
          evidence: `textboxValue=${n || "(empty)"}`
        };
      }
      case "dom_all_checks_passed": {
        const r = c.checkYourWork;
        if (!r || r.total === 0)
          return {
            ok: !0,
            reason: "Verify clicked; no unchecked requirements detected.",
            evidence: "verify_clicked=true"
          };
        const n = r.uncheckedLabels.length === 0 && r.passed >= r.total;
        return {
          ok: n,
          reason: n ? `All ${r.passed}/${r.total} 'Check your work' requirements verified!` : `${r.uncheckedLabels.length} of ${r.total} requirement(s) not yet verified: ${r.uncheckedLabels.join(" | ")}`,
          evidence: `passed=${r.passed}/${r.total}`,
          suggestedRecovery: n ? void 0 : `Complete remaining unmet checks before clicking Next: ${r.uncheckedLabels.join("; ")}`
        };
      }
      default: {
        const r = await this.captureDesktopFrame();
        if (r && this.backendHealth.connected && this.settings.backendToken)
          try {
            const n = await this.backend.verifyTask({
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
            return e.requiredAction === "login_vm" && (n.verified ? this.vmManager.updateLoginState(e.targetVm, "logged_in") : this.vmManager.recordFailedLogin(e.targetVm)), {
              ok: n.verified,
              reason: n.reason,
              evidence: n.observed_evidence,
              suggestedRecovery: n.suggested_recovery ?? void 0
            };
          } catch (n) {
            return {
              ok: !1,
              reason: `Backend verification error: ${C(String(n))}`,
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
  async interruptibleSleep(e) {
    let i = 0;
    for (; i < e && !this.stopRequested; ) {
      const a = Math.min(200, e - i);
      await S(a), i += a;
    }
  }
  /**
   * Condition-based wait: polls guest frames until two consecutive captures stabilize
   * so long Skillable native `Type` scripts never collide with the next command!
   */
  async waitForDesktopToStabilize(e = 6e3) {
    const t = Date.now();
    let i = await this.captureDesktopFrame();
    for (; Date.now() - t < e && !this.stopRequested; ) {
      await this.interruptibleSleep(650);
      const a = await this.captureDesktopFrame();
      if (!i || !a || i.dataUrl === a.dataUrl)
        return;
      if (this.backendHealth.connected && this.settings.backendToken)
        try {
          const c = await this.backend.analyzeVision({
            image_base64: a.dataUrl,
            previous_image_base64: i.dataUrl,
            run_ocr: !1
          });
          if (c.visual_change_ratio !== null && c.visual_change_ratio < 1e-3)
            return;
        } catch {
        }
      i = a;
    }
  }
  /**
   * Inspects the live terminal OCR tail before running sudo/password steps:
   * - If already root@ (#), skips redundant `sudo su` or `Passw0rd!` cleanly instead of typing Passw0rd! into bash!
   */
  async checkTerminalPrecondition(e, t) {
    const i = (e.inputValue || "").trim(), a = /^(?:sudo\s+su|su\s*-?)$/i.test(i), c = /^passw[0o]rd[!@#$%^&*0-9]*$/i.test(i) || /\bpassword\b/i.test(e.originalInstruction) && i.length >= 4 && !i.includes(" ");
    if (!a && !c)
      return { alreadySatisfied: !1, reason: "" };
    try {
      const n = (await this.backend.extractOcr(t.dataUrl)).full_text.split(/\r?\n/).map((p) => p.trim()).filter(Boolean).slice(-3).join(`
`).toLowerCase();
      if (!(n.includes("[sudo] password") || n.includes("password for ") || /password\s*:\s*$/i.test(n)) && (n.includes("root@") || /(?:^|\n)[^\n]*#\s*$/.test(n)))
        return {
          alreadySatisfied: !0,
          reason: a ? "Terminal is already elevated to root (#); skipped redundant sudo su." : "Terminal is already elevated to root (#) and not prompting for password; skipped redundant password entry."
        };
    } catch {
    }
    return { alreadySatisfied: !1, reason: "" };
  }
  extractObservedAnswer(e, t) {
    if (!t.trim()) return null;
    if (/ipv4|ip\s*address|manager.*address/i.test(e)) {
      const c = (t.match(/\b(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)\b/g) ?? []).filter(
        (l) => !l.startsWith("127.") && !l.startsWith("255.") && !l.endsWith(".255") && l !== "0.0.0.0"
      );
      return c.length > 0 ? c[c.length - 1] : null;
    }
    const i = t.split(/\r?\n/).map((a) => a.trim()).filter((a) => a.length > 0 && !a.endsWith("$") && !a.endsWith("#") && !a.endsWith(">"));
    return i.length > 0 ? i[i.length - 1] : null;
  }
  async tryResolveVisualTargetOnly(e, t, i) {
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
        return null;
      }
    return null;
  }
  async resolveGuestTargetCoords(e, t, i, a) {
    const c = await this.tryResolveVisualTargetOnly(e, t, i);
    return c || P(a.normX, a.normY, t);
  }
  async highlightIfEnabled(e, t, i) {
    !this.settings.calibrationHighlightEnabled || !this.boundTabId || (await this.sendToTab(this.boundTabId, {
      type: "HIGHLIGHT_TARGET",
      x: e,
      y: t,
      label: i,
      durationMs: 700
    }).catch(() => {
    }), await S(160));
  }
  isMultimodalAgentActive() {
    if (!this.backendHealth.connected || !this.settings.backendToken) return !1;
    const e = this.settings.aiConfig;
    return e.provider === "local_deterministic" ? !1 : e.provider === "local_vision_http" ? !!(e.apiBase && e.model) : e.provider === "gemini_compatible" ? !!(e.externalAiEnabled && e.apiKey) : e.provider === "openai_compatible" ? !!(e.apiBase.startsWith("http://127.0.0.1") || e.apiBase.startsWith("http://localhost") || e.externalAiEnabled && e.apiKey) : !1;
  }
  mapAgentActionToProposalType(e) {
    switch (e) {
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
  async executeMultimodalAgentTurn(e) {
    if (!this.boundTabId) return !1;
    this.safeTransition("ANALYZING", "Observing live VM and instructions"), this.emitSnapshot();
    const t = await this.refreshActiveLab(this.boundTabId);
    if (!t || !t.supported) return !1;
    if (!this.expandedHintPages.has(t.pageSignature)) {
      try {
        const o = await this.sendToTab(this.boundTabId, {
          type: "EXPAND_INSTRUCTION_HINTS"
        });
        o != null && o.expanded && o.expanded > 0 && (await this.interruptibleSleep(300), await this.refreshActiveLab(this.boundTabId), this.addLog("Expanded hints", `${o.expanded} hint panel(s)`, "info"));
      } catch {
      }
      this.lab && this.expandedHintPages.add(this.lab.pageSignature);
    }
    const i = this.lab;
    if (!i) return !1;
    this.pagesProcessed.add(i.currentPage);
    const a = await this.captureDesktopFrame(!0), c = a && a.isFullTab && i.desktopSurface.detected ? ce(i.desktopSurface, a.width, a.height) : null, l = i.instructionBlocks.filter((o) => o.isCode || o.isTypeText).map((o) => ({
      order: o.order,
      text: o.text,
      native_type_button_selector: o.nativeTypeButtonSelector ?? null
    })), r = i.instructionBlocks.filter((o) => o.isTextInput).map((o) => ({
      order: o.order,
      prompt: o.text,
      selector: o.selector ?? null,
      current_value: o.inputValue ?? ""
    }));
    this.safeTransition("PLANNING", `Vision AI (${this.settings.aiConfig.model}) reasoning`), this.emitSnapshot();
    const n = await this.backend.requestAgentNextAction({
      lab_title: i.labTitle,
      page_number: i.currentPage,
      total_pages: i.totalPages,
      has_next_page: i.hasNextPage,
      active_vm: i.activeVm,
      available_vms: i.availableVms.map((o) => o.name),
      instructions_text: i.instructionText,
      code_blocks: l,
      text_inputs: r,
      check_your_work: i.checkYourWork ?? {},
      screenshot_base64: (a == null ? void 0 : a.dataUrl) ?? null,
      surface_crop: c,
      recent_history: this.agentHistory.slice(-12)
    });
    this.lastAiReasoning = n.reasoning, n.observed_ocr_tail && (this.screenState = /root@|@kali|labuser@|powershell|c:\\/i.test(n.observed_ocr_tail) ? "terminal_active" : this.screenState);
    const u = this.mapAgentActionToProposalType(n.action), d = {
      taskId: `ai-${Date.now().toString(36)}`,
      instructionPage: i.currentPage,
      originalInstruction: n.reasoning,
      targetVm: n.vm_name || n.machine || i.activeVm,
      requiredApplication: n.provider_used,
      requiredAction: u,
      targetElement: n.target,
      inputValue: n.text ?? n.vm_name ?? void 0,
      expectedResult: n.expected_result || n.reasoning,
      verificationMethod: "multimodal_vision_agent",
      dependencies: [],
      status: "in_progress",
      retryCount: 0,
      confidence: n.confidence,
      requiresConfirmation: n.requires_confirmation,
      isOptional: !1,
      domSelector: n.dom_selector ?? void 0,
      nativeTypeButtonSelector: n.native_type_button_selector ?? void 0
    };
    if (this.tasks.push(d), this.currentTaskId = d.taskId, this.emitSnapshot(), n.action === "pause_for_user")
      return d.status = "needs_review", this.lastError = n.reasoning, this.recommendedSolution = "Review the live VM state and click Resume or Next Step when ready.", this.safeTransition("NEEDS_USER_INPUT", n.reasoning), this.addLog("AI requested input", n.target, "warning", n.reasoning), !1;
    if (n.action === "done_page") {
      if (d.status = "verified", this.addLog("Page completed", `Page ${i.currentPage}`, "verified", n.reasoning), !i.hasNextPage)
        return this.safeTransition("COMPLETED", "All authorized lab pages completed"), this.generateReport(), !1;
      const o = i.checkYourWork;
      return o != null && o.hasVerifyButton && o.total > 0 && o.passed < o.total ? (this.lastError = `Cannot advance: ${o.uncheckedLabels.length} Check Your Work item(s) still unchecked.`, this.safeTransition("NEEDS_USER_INPUT", this.lastError), !1) : (await this.sendToTab(this.boundTabId, {
        type: "EXECUTE_DOM_CLICK",
        selector: "[data-labpilot='next-page'], #nextPageBtn",
        semanticTarget: "next-page"
      }), await this.interruptibleSleep(700), !0);
    }
    const p = `${n.action}|${n.target}|${n.text ?? ""}|${n.vm_name ?? ""}|${n.norm_x ?? ""}|${n.norm_y ?? ""}`;
    if (p === this.lastAgentFingerprint && n.action !== "wait") {
      if (this.repeatedAgentCount += 1, this.repeatedAgentCount >= 3)
        return d.status = "failed", this.lastError = `AI agent proposed the same action 3 times without progress: ${n.action} -> ${n.target}`, this.recommendedSolution = "Inspect the VM screen, adjust manually if needed, and click Resume.", this.safeTransition("NEEDS_USER_INPUT", "Loop guard triggered"), this.addLog("Loop guard paused", n.target, "warning", this.lastError), !1;
    } else
      this.lastAgentFingerprint = p, this.repeatedAgentCount = 1;
    const _ = i.desktopSurface, I = typeof n.norm_x == "number" && typeof n.norm_y == "number" && _.detected ? P(n.norm_x, n.norm_y, _) : void 0, h = {
      action: u,
      target: n.target,
      machine: d.targetVm,
      inputValue: d.inputValue,
      expectedResult: d.expectedResult,
      confidence: n.confidence,
      requiresConfirmation: n.requires_confirmation,
      rationale: n.reasoning,
      targetCoords: I
    }, f = K(h, _);
    if (!f.valid)
      return d.status = "failed", d.errorInfo = f.errors.join("; "), this.lastError = d.errorInfo, this.safeTransition("NEEDS_USER_INPUT", "Safety validator blocked AI proposal"), this.addLog("Blocked AI action", n.target, "failed", d.errorInfo), !1;
    if (this.mode === "OBSERVATION_REVIEW")
      return d.status = "pending", this.safeTransition("PAUSED", "Observation mode: AI recommendation ready"), !1;
    if (!e && (this.mode === "ASSISTED_AUTOMATION" || f.requiresConfirmation || n.requires_confirmation)) {
      this.pendingProposal = h, this.pendingApprovalReason = f.requiresConfirmation ? "Confirmation required for sensitive or irreversible action." : `Vision AI (${n.provider_used}): ${n.reasoning}`, this.safeTransition("NEEDS_USER_INPUT", "Awaiting user approval"), this.emitSnapshot();
      const o = await new Promise((m) => {
        this.approvalResolver = m;
      });
      if (this.pendingProposal = null, this.pendingApprovalReason = null, !o || this.stopRequested)
        return d.status = "pending", this.stopRequested || this.safeTransition("PAUSED", "AI action not approved"), !1;
    }
    this.safeTransition("EXECUTING", `${n.action}: ${n.target}`), this.emitSnapshot();
    let v = "Executed", k = !0;
    try {
      switch (n.action) {
        case "wait":
          await this.interruptibleSleep(n.wait_ms || 1500), v = `Waited ${n.wait_ms || 1500}ms`;
          break;
        case "click_guest":
        case "double_click_guest":
        case "right_click_guest": {
          if (!_.detected) throw new Error("Virtual desktop surface not detected.");
          await this.cdp.attach(this.boundTabId);
          const o = P(n.norm_x ?? 0.5, n.norm_y ?? 0.5, _);
          await this.highlightIfEnabled(o.x, o.y, n.target), await this.cdp.click(o.x, o.y, {
            button: n.action === "right_click_guest" ? "right" : "left",
            clickCount: n.action === "double_click_guest" ? 2 : 1
          }), await this.interruptibleSleep(450), v = `Clicked (${o.x}, ${o.y})`;
          break;
        }
        case "scroll_guest": {
          if (!_.detected) throw new Error("Virtual desktop surface not detected.");
          await this.cdp.attach(this.boundTabId);
          const o = P(n.norm_x ?? 0.5, n.norm_y ?? 0.5, _);
          await this.cdp.scroll(o.x, o.y, 0, n.delta_y ?? 300), await this.interruptibleSleep(350), v = `Scrolled deltaY=${n.delta_y ?? 300}`;
          break;
        }
        case "key_combo_guest": {
          await this.cdp.attach(this.boundTabId);
          const o = n.keys.length > 0 ? n.keys : ["Enter"];
          await this.cdp.pressKeyCombo(o), await this.interruptibleSleep(450), v = `Pressed ${o.join("+")}`;
          break;
        }
        case "type_guest": {
          if (!_.detected) throw new Error("Virtual desktop surface not detected.");
          await this.cdp.attach(this.boundTabId);
          const o = P(n.norm_x ?? 0.45, n.norm_y ?? 0.45, _);
          await this.highlightIfEnabled(o.x, o.y, n.target), await this.cdp.click(o.x, o.y), await this.interruptibleSleep(150);
          const m = n.text ?? "";
          let y = !1;
          if (n.native_type_button_selector) {
            const E = await this.sendToTab(this.boundTabId, {
              type: "EXECUTE_DOM_CLICK",
              selector: n.native_type_button_selector
            }).catch(() => ({ ok: !1 }));
            if (E != null && E.ok) {
              y = !0;
              const T = Math.min(15e3, Math.max(850, m.length * 34));
              await this.interruptibleSleep(T), await this.waitForDesktopToStabilize(6e3);
            }
          }
          if (!y && m && await this.cdp.typeText(m, 32), n.press_enter) {
            await this.interruptibleSleep(130), await this.cdp.pressKey("Enter");
            const E = m.includes(`
`) || m.length > 100 ? 1800 : 850;
            await this.interruptibleSleep(E), await this.waitForDesktopToStabilize(5e3);
          }
          v = y ? "Typed via native Skillable button" : "Typed via CDP";
          break;
        }
        case "select_vm": {
          const o = n.vm_name || n.target, m = await this.sendToTab(this.boundTabId, {
            type: "SELECT_VM",
            vmName: o
          });
          if (!(m != null && m.ok)) throw new Error((m == null ? void 0 : m.error) || `Failed to switch VM to ${o}`);
          await this.interruptibleSleep(1400), v = `Switched VM to ${o}`;
          break;
        }
        case "fill_instruction_input": {
          if (!n.dom_selector || !n.text)
            throw new Error("Missing dom_selector or observed value for fill_instruction_input.");
          const o = await this.sendToTab(this.boundTabId, {
            type: "FILL_INSTRUCTION_INPUT",
            selector: n.dom_selector,
            value: n.text
          });
          if (!(o != null && o.ok)) throw new Error((o == null ? void 0 : o.error) || "Failed to fill instruction textbox.");
          v = `Filled textbox with '${n.text}'`;
          break;
        }
        case "click_dom": {
          const o = await this.sendToTab(this.boundTabId, {
            type: "EXECUTE_DOM_CLICK",
            selector: n.dom_selector || "",
            semanticTarget: n.semantic_target ?? void 0
          });
          if (!(o != null && o.ok)) throw new Error((o == null ? void 0 : o.error) || `DOM click failed for ${n.target}`);
          await this.interruptibleSleep(450), v = `Clicked DOM ${n.semantic_target || n.target}`;
          break;
        }
        case "click_verify": {
          const o = await this.sendToTab(this.boundTabId, {
            type: "CLICK_VERIFY_BUTTON"
          });
          if (!(o != null && o.ok)) throw new Error((o == null ? void 0 : o.error) || "Verify button not found.");
          await this.interruptibleSleep(3500);
          const m = await this.refreshActiveLab(this.boundTabId), y = m == null ? void 0 : m.checkYourWork;
          y && y.total > 0 ? (k = y.uncheckedLabels.length === 0, v = `Verify result: ${y.passed}/${y.total} passed` + (k ? "" : ` (unmet: ${y.uncheckedLabels.join("; ")})`)) : v = "Clicked Verify";
          break;
        }
        case "navigate_next": {
          const o = i.pageSignature, m = await this.sendToTab(this.boundTabId, {
            type: "EXECUTE_DOM_CLICK",
            selector: n.dom_selector || "[data-labpilot='next-page'], #nextPageBtn",
            semanticTarget: "next-page"
          });
          if (!(m != null && m.ok)) throw new Error((m == null ? void 0 : m.error) || "Next button not found.");
          await this.interruptibleSleep(600);
          const y = await this.refreshActiveLab(this.boundTabId);
          k = !!(y && (y.currentPage > i.currentPage || y.pageSignature !== o)), v = k ? `Advanced to page ${y == null ? void 0 : y.currentPage}` : "Page did not advance";
          break;
        }
      }
    } catch (o) {
      k = !1, v = C(o instanceof Error ? o.message : String(o));
    }
    return d.status = k ? "verified" : "failed", d.observedEvidence = v, k || (d.errorInfo = v), this.agentHistory.push({
      action: n.action,
      target: n.target,
      input_value: n.text ? C(n.text) : n.vm_name,
      outcome: v,
      verified: k
    }), this.agentHistory.length > 30 && (this.agentHistory = this.agentHistory.slice(-30)), this.addLog(
      `AI ${n.action}`,
      n.target,
      k ? "verified" : "warning",
      `${v} — ${n.reasoning}`
    ), this.persistCheckpoint(), this.emitSnapshot(), !0;
  }
  async captureDesktopFrame(e = !1) {
    var t, i, a, c, l, r;
    if (!this.boundTabId) return null;
    try {
      const n = await this.sendToTab(this.boundTabId, { type: "CAPTURE_DESKTOP_CANVAS" });
      if (n != null && n.ok && n.dataUrl)
        return {
          dataUrl: n.dataUrl,
          width: n.width ?? ((t = this.lab) == null ? void 0 : t.desktopSurface.intrinsicWidth) ?? 1,
          height: n.height ?? ((i = this.lab) == null ? void 0 : i.desktopSurface.intrinsicHeight) ?? 1,
          isFullTab: !1
        };
    } catch {
    }
    if (e && !this.cdp.isAttached && ((a = this.lab) != null && a.desktopSurface.detected))
      try {
        await this.cdp.attach(this.boundTabId);
      } catch {
      }
    if (this.cdp.isAttached)
      try {
        const n = await this.cdp.captureScreenshotPng(), u = ((c = this.lab) == null ? void 0 : c.desktopSurface.devicePixelRatio) || 1;
        return {
          dataUrl: n,
          width: Math.round((((l = this.lab) == null ? void 0 : l.desktopSurface.viewportWidth) ?? 1280) * u),
          height: Math.round((((r = this.lab) == null ? void 0 : r.desktopSurface.viewportHeight) ?? 800) * u),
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
    return new Promise((i, a) => {
      chrome.tabs.sendMessage(e, t, (c) => {
        chrome.runtime.lastError ? a(new Error(chrome.runtime.lastError.message)) : i(c);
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
  addLog(e, t, i, a) {
    this.logs.push({
      id: `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      timestamp: (/* @__PURE__ */ new Date()).toISOString(),
      action: C(e),
      target: C(t),
      verification: i,
      detail: a ? C(a) : void 0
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
    chrome.storage.local.set({ [V]: e }).catch(() => {
    });
  }
  emitSnapshot() {
    var e;
    (e = this.onSnapshotChanged) == null || e.call(this, this.getSnapshot());
  }
}
function Ae(s) {
  chrome.runtime.sendMessage({ type: "ENGINE_SNAPSHOT", snapshot: s }).catch(() => {
  });
}
const b = new Ee(Ae), Ie = b.hydrate();
var O, F;
(F = (O = chrome.sidePanel) == null ? void 0 : O.setPanelBehavior) == null || F.call(O, { openPanelOnActionClick: !0 }).catch(() => {
});
chrome.runtime.onInstalled.addListener(() => {
  var s, e;
  (e = (s = chrome.alarms) == null ? void 0 : s.create) == null || e.call(s, "labpilot_health_check", { periodInMinutes: 1 });
});
var W, z;
(z = (W = chrome.alarms) == null ? void 0 : W.onAlarm) == null || z.addListener((s) => {
  s.name === "labpilot_health_check" && b.checkBackendHealth();
});
var X, Z;
(Z = (X = chrome.commands) == null ? void 0 : X.onCommand) == null || Z.addListener((s) => {
  var e, t;
  s === "emergency-stop" && (b.stop("Emergency stop keyboard shortcut triggered", !0), (t = (e = chrome.notifications) == null ? void 0 : e.create) == null || t.call(e, "labpilot_emergency_stop", {
    type: "basic",
    iconUrl: "icons/icon48.png",
    title: "LabPilot Emergency Stop",
    message: "Automation halted, inputs released, and debugger detached safely."
  }));
});
var j, Q;
(Q = (j = chrome.debugger) == null ? void 0 : j.onDetach) == null || Q.addListener((s, e) => {
  typeof s.tabId == "number" && b.handleDebuggerDetached(s.tabId, e);
});
chrome.runtime.onMessage.addListener((s, e, t) => ((async () => {
  var a;
  switch (await Ie, s == null ? void 0 : s.type) {
    case "GET_STATE":
      return await b.refreshActiveLab(s.tabId), { ok: !0, snapshot: b.getSnapshot(), settings: b.getSettings() };
    case "REFRESH_LAB":
      return await b.refreshActiveLab(s.tabId), { ok: !0, snapshot: b.getSnapshot() };
    case "CHECK_BACKEND":
      return await b.checkBackendHealth(), { ok: !0, snapshot: b.getSnapshot() };
    case "SET_MODE":
      return b.setMode(s.mode), { ok: !0, snapshot: b.getSnapshot() };
    case "START_AUTOMATION":
      return { ok: !0, snapshot: await b.start(s.mode, s.tabId) };
    case "PAUSE_AUTOMATION":
      return { ok: !0, snapshot: await b.pause(s.reason) };
    case "RESUME_AUTOMATION":
      return { ok: !0, snapshot: await b.resume() };
    case "STOP_AUTOMATION":
      return { ok: !0, snapshot: await b.stop(s.reason || "Stopped by user", !!s.emergency) };
    case "EXECUTE_NEXT_STEP":
      return { ok: !0, snapshot: await b.executeSingleStep(s.tabId) };
    case "RETRY_FAILED_STEP":
      return { ok: !0, snapshot: await b.retryFailedStep() };
    case "REANALYZE_SCREEN":
      return { ok: !0, snapshot: await b.reanalyzeScreen(s.tabId) };
    case "RECALIBRATE_DESKTOP":
      return await b.recalibrateDesktop(s.tabId), { ok: !0, snapshot: b.getSnapshot() };
    case "RETURN_CONTROL":
      return { ok: !0, snapshot: await b.returnControlToUser() };
    case "APPROVE_PROPOSAL":
      return b.approvePendingAction(!!s.approved), { ok: !0, snapshot: b.getSnapshot() };
    case "GENERATE_REPORT":
      return { ok: !0, report: b.generateReport(), snapshot: b.getSnapshot() };
    case "GET_SETTINGS":
      return { ok: !0, settings: b.getSettings() };
    case "SAVE_SETTINGS":
      return { ok: !0, settings: await b.updateSettings(s.settings), snapshot: b.getSnapshot() };
    case "TEST_AI_CONNECTION":
      return { ok: !0, result: await b.testAiProviderConnection(s.aiConfig) };
    case "DESKTOP_LAYOUT_CHANGED":
      return (a = e.tab) != null && a.id && s.surface && b.handleLayoutChanged(s.surface), { ok: !0 };
    default:
      return { ok: !1, error: `Unknown message type: ${String(s == null ? void 0 : s.type)}` };
  }
})().then((a) => t(a)).catch((a) => t({ ok: !1, error: a instanceof Error ? a.message : String(a) })), !0));

import type {
  ActionType,
  DomInstructionBlock,
  ParsedInstructionPage,
  ParsedStep,
  ResourceVmInfo,
} from "./types";

const EXPLANATORY_PREFIXES = [
  "note:",
  "tip:",
  "info:",
  "background:",
  "overview:",
  "in this lab",
  "this lab introduces",
  "for more information",
  "expand this hint",
  "collapse this hint",
];

const DESTRUCTIVE_KEYWORDS = [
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
  "grade lab",
];

const PANE_SETTINGS_PATTERNS = [
  /\bsettings?\b.*\b(instructions?\s+pane|display|text[\s-]?size|color[\s-]?mode|theme|appearance|gear)\b/i,
  /\b(text[\s-]?size|color[\s-]?mode|font[\s-]?size|dark\s+mode|light\s+mode)\b.*\b(settings?|gear|instructions?\s+pane)\b/i,
  /\bchange\s+the\s+display\s+of\s+the\s+instructions\b/i,
  /\bclick\s+(?:the\s+)?settings\s+(?:gear|icon|button)\b/i,
];

const VM_ACTION_KEYWORDS = [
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
];

// Strictly extract explicit backticked or quoted commands/values — NEVER greedily swallow English prose sentences!
const COMMAND_REGEX = /(?:`([^`]+)`|"([^"]{1,80})"|'([^']{1,80})')/g;

const PATH_REGEX = /([A-Za-z]:\\[^\s,;\\"']+|\/(?:etc|var|home|opt|usr|tmp|root)\/[^\s,;\\"']+)/g;

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function detectApplication(lower: string): string | null {
  const map: Array<[string, string]> = [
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
    ["resources tab", "Skillable Resources"],
  ];
  for (const [kw, name] of map) {
    if (lower.includes(kw)) return name;
  }
  return null;
}

function classifyAction(
  lower: string,
  blk: DomInstructionBlock,
  involvesPaneSettings: boolean,
  isExplanatory: boolean,
  hasExtractedCommand: boolean,
  hasExtractedValue: boolean
): ActionType {
  if (blk.isTextInput) return "fill_instruction_input";
  if (blk.isVerifyCheckbox) return "read";
  if (isExplanatory && !blk.isCheckbox) return "read";
  if (blk.isCheckbox) return "check_task";
  if (lower.includes("next") && (lower.includes("button") || lower.includes("page") || lower.includes("click next"))) {
    return "navigate_next";
  }
  if (lower.includes("previous") && (lower.includes("button") || lower.includes("page"))) {
    return "navigate_prev";
  }
  if (involvesPaneSettings && (lower.includes("settings") || lower.includes("gear"))) {
    return "click_dom";
  }
  if ((lower.includes("log in") || lower.includes("login") || lower.includes("sign in")) && lower.includes("password")) {
    return "login_vm";
  }
  if (/\b(?:switch\s+to|select\s+the\s+(?:vm|machine)|resources\s+tab)\b/i.test(lower)) {
    return "select_vm";
  }
  if (blk.isCode || (hasExtractedCommand && /\b(?:run|execute|command|terminal|powershell|prompt)\b/i.test(lower))) {
    return "run_command";
  }
  if (blk.isTypeText) {
    // Skillable inline Type Text chips that look like terminal commands should run with Enter!
    if (/^(sudo|su|cd|ls|cat|grep|sed|awk|nano|vi|vim|ip|ifconfig|ipconfig|hostname|systemctl|service|curl|wget|ping|chmod|chown|mkdir|rm|cp|mv|echo|apt|yum|dnf|whoami|pwd|netstat|ss|ps|journalctl|tail|head|find)\b/i.test(lower.trim())) {
      return "run_command";
    }
    return "type_text";
  }
  if (hasExtractedValue && /\b(?:type|enter|input)\b/i.test(lower)) {
    return "type_text";
  }
  if (lower.includes("double-click") || lower.includes("double click")) return "double_click";
  if (lower.includes("right-click") || lower.includes("right click")) return "right_click";
  if (/\b(?:open|launch|start)\s+(?:the\s+)?(?:powershell|command\s+prompt|cmd|terminal|bash|file\s+explorer|notepad|windows\s+settings|control\s+panel|server\s+manager|browser|start\s+menu)\b/i.test(lower)) {
    return "open_app";
  }
  if (/\b(?:click|select|press)\s+(?:the\s+)?["'`a-z]/i.test(lower) && !/\b(?:in\s+this\s+lab|you\s+do\s+not\s+need|are\s+already\s+installed|will\s+be\s+accessed)\b/i.test(lower)) {
    return "click";
  }
  return "read";
}

function extractUiTargets(line: string, lower: string): string[] {
  const targets: string[] = [];
  const quoteRegex = /"([^"]{2,40})"|'([^']{2,40})'/g;
  let m: RegExpExecArray | null;
  while ((m = quoteRegex.exec(line)) !== null) {
    const val = m[1] || m[2];
    if (val && !targets.includes(val)) targets.push(val);
  }
  const known: Array<[string, string]> = [
    ["settings gear", "Settings gear"],
    ["start button", "Windows Start button"],
    ["start menu", "Start Menu"],
    ["terminal", "Terminal"],
    ["powershell", "PowerShell"],
    ["command prompt", "Command Prompt"],
    ["file explorer", "File Explorer"],
    ["resources tab", "Resources tab"],
    ["next button", "Next button"],
    ["password", "Password field"],
  ];
  for (const [k, label] of known) {
    if (lower.includes(k) && !targets.includes(label)) targets.push(label);
  }
  return targets;
}

export function parseInstructionsLocally(params: {
  pageNumber: number;
  totalPages: number;
  blocks: DomInstructionBlock[];
  rawText?: string;
  availableVms: ResourceVmInfo[];
  activeVm?: string;
}): ParsedInstructionPage {
  const orderedBlocks: DomInstructionBlock[] =
    params.blocks.length > 0
      ? [...params.blocks].sort((a, b) => a.order - b.order)
      : (params.rawText ?? "")
          .split(/\r?\n/)
          .map((t) => t.trim())
          .filter(Boolean)
          .map((text, idx) => ({
            tag: "p",
            text,
            isCode: false,
            isTypeText: false,
            isCheckbox: false,
            checked: false,
            order: idx + 1,
          }));

  const fullText = orderedBlocks.map((b) => b.text).join("\n");
  // Ignore explicitly negated clauses (e.g., "without logging into the virtual machine") when detecting VM actions
  const affirmativeText = fullText.replace(
    /\b(?:without|do\s+not(?:\s+need\s+to)?|don't(?:\s+need\s+to)?|no\s+need\s+to|not\s+required\s+to)\s+[^.!?\n]*/gi,
    " "
  );
  const affirmativeLower = affirmativeText.toLowerCase();

  const involvesPaneSettings = PANE_SETTINGS_PATTERNS.some((p) => p.test(fullText));

  const vmNames = params.availableVms.map((v) => v.name);
  const requiredVms = vmNames.filter((name) => new RegExp(`\\b${escapeRegex(name)}\\b`, "i").test(affirmativeText));

  const explicitVmAction = VM_ACTION_KEYWORDS.some((kw) => affirmativeLower.includes(kw));
  const involvesVmInteraction =
    (explicitVmAction || requiredVms.length > 0) &&
    !(involvesPaneSettings && !explicitVmAction && requiredVms.length === 0);

  const steps: ParsedStep[] = [];
  let idx = 0;

  for (const blk of orderedBlocks) {
    const line = blk.text.trim();
    if (!line) continue;
    idx += 1;
    const lower = line.toLowerCase();

    const isExplanatory =
      ["h1", "h2", "h3", "h4"].includes(blk.tag.toLowerCase()) ||
      EXPLANATORY_PREFIXES.some((p) => lower.startsWith(p)) ||
      line.length < 4;

    const isOptional = [
      "optional",
      "if you wish",
      "if desired",
      "you may choose",
      "leave unchanged",
      "customize",
    ].some((k) => lower.includes(k));

    const isQuestion =
      !blk.isTextInput &&
      (line.includes("?") ||
        ["record the", "what is the", "enter the observed", "note the output", "answer:"].some((k) =>
          lower.includes(k)
        ));

    const requiresObservation =
      isQuestion ||
      ["verify", "observe", "confirm", "check that", "notice that"].some((k) => lower.includes(k));

    const isDestructive = DESTRUCTIVE_KEYWORDS.some((k) => lower.includes(k));

    const commands: string[] = [];
    const exactValues: string[] = [];

    if (blk.isCode || blk.isTypeText) {
      commands.push(line);
      exactValues.push(line);
    } else {
      COMMAND_REGEX.lastIndex = 0;
      let m: RegExpExecArray | null;
      while ((m = COMMAND_REGEX.exec(line)) !== null) {
        const val = m[1] || m[2] || m[3];
        if (val) {
          exactValues.push(val);
          if (
            ["run", "execute", "command", "terminal", "powershell", "prompt"].some((k) =>
              lower.includes(k)
            )
          ) {
            commands.push(val);
          }
        }
      }
      PATH_REGEX.lastIndex = 0;
      while ((m = PATH_REGEX.exec(line)) !== null) {
        if (m[1] && !exactValues.includes(m[1])) {
          exactValues.push(m[1]);
        }
      }
    }

    // Detect target VM: check known availableVms OR explicit "Switch to <VMName>" / "on <VMName>" syntax!
    let stepVm: string | null =
      vmNames.find((name) => new RegExp(`\\b${escapeRegex(name)}\\b`, "i").test(line)) ?? null;
    if (!stepVm && !blk.isCode && !blk.isTypeText) {
      const switchMatch = line.match(/\b(?:switch\s+to|on|select)\s+(?:the\s+)?([A-Z][A-Za-z0-9_-]{2,24})\b/);
      if (
        switchMatch &&
        !/^(The|This|That|Terminal|Window|Browser|Instructions|Resources|Settings|Next|Previous|Wazuh|Verify|Check|Enter|Click|Open|Run|Select)$/i.test(
          switchMatch[1]
        )
      ) {
        stepVm = switchMatch[1];
      }
    }
    if (!stepVm && involvesVmInteraction && !blk.isCode && !blk.isTypeText) {
      stepVm = params.activeVm ?? null;
    }

    steps.push({
      stepIndex: idx,
      originalInstruction: line,
      isOptional,
      isQuestion,
      requiresObservation,
      isExplanatoryOnly: isExplanatory && !blk.isCheckbox,
      isDestructive,
      targetVm: stepVm,
      requiredApplication: detectApplication(lower),
      actionHint: classifyAction(
        lower,
        blk,
        involvesPaneSettings,
        isExplanatory,
        commands.length > 0,
        exactValues.length > 0
      ),
      exactValues,
      commands,
      uiTargets: extractUiTargets(line, lower),
      prerequisites: idx > 1 ? [idx - 1] : [],
      alreadyCompleted: blk.checked,
      isVerifyCheckbox: blk.isVerifyCheckbox,
      domSelector: blk.selector,
      nativeTypeButtonSelector: blk.nativeTypeButtonSelector,
    });
  }

  const actionableCount = steps.filter((s) => !s.isExplanatoryOnly).length;
  const summary =
    involvesPaneSettings && !involvesVmInteraction
      ? `Page ${params.pageNumber}/${params.totalPages}: Instructions pane display settings (no VM login required)`
      : `Page ${params.pageNumber}/${params.totalPages}: ${actionableCount} actionable instruction step(s)`;

  return {
    pageNumber: params.pageNumber,
    totalPages: params.totalPages,
    summary,
    involvesVmInteraction,
    involvesPaneSettings,
    requiredVms,
    steps,
  };
}

import type { LabSnapshot, ResourceVmInfo } from "../shared/types";
import { detectDesktopSurface } from "./desktopSurface";
import {
  extractInstructionBlocks,
  extractResourceVms,
  getDocumentCandidates,
  isElementTrulyVisible,
  isInvalidVmLabel,
} from "./instructionReader";

const SUPPORTED_HOSTS = ["labondemand.com", "skillable.com", "cengage.com", "127.0.0.1"];

export function isSupportedLabUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return SUPPORTED_HOSTS.some(
      (h) => parsed.hostname === h || parsed.hostname.endsWith(`.${h}`)
    );
  } catch {
    return false;
  }
}

function queryVisibleText(selectors: string[]): string {
  for (const sel of selectors) {
    const el = document.querySelector(sel);
    if (el && isElementTrulyVisible(el)) {
      const txt = el.textContent?.trim();
      if (txt) return txt;
    }
  }
  return "";
}

export function findVisibleNavButton(direction: "next" | "prev"): HTMLElement | null {
  const explicitSelectors =
    direction === "next"
      ? [
          "[data-labpilot='next-page']",
          "#nextPageBtn",
          "#next",
          "button.next-page",
          "button.nextButton",
          ".next-button",
          "button[aria-label*='Next' i]",
        ]
      : [
          "[data-labpilot='prev-page']",
          "#prevPageBtn",
          "#previous",
          "button.prev-page",
          "button.previousButton",
          ".previous-button",
          "button[aria-label*='Previous' i]",
        ];

  for (const doc of getDocumentCandidates()) {
    for (const sel of explicitSelectors) {
      const el = doc.querySelector<HTMLElement>(sel);
      if (el && isElementTrulyVisible(el)) return el;
    }
  }

  // Dynamic text search across all visible buttons/role=button (handles live Skillable "Next →" / "← Previous")
  const pattern = direction === "next" ? /^\s*next(?:\s*[→>»])?\s*$/i : /^\s*(?:[←<«]\s*)?prev(?:ious)?\s*$/i;
  for (const doc of getDocumentCandidates()) {
    const candidates = Array.from(doc.querySelectorAll<HTMLElement>("button, [role='button'], a.btn, input[type='button']"));
    for (const btn of candidates) {
      if (!isElementTrulyVisible(btn)) continue;
      const text = (btn.textContent || (btn as HTMLInputElement).value || btn.getAttribute("aria-label") || "").trim();
      if (pattern.test(text)) return btn;
    }
  }
  return null;
}

export function isButtonEnabled(el: HTMLElement | null): boolean {
  if (!el || !isElementTrulyVisible(el)) return false;
  if ((el as HTMLButtonElement).disabled) return false;
  if (el.getAttribute("aria-disabled") === "true") return false;
  if (el.classList.contains("disabled")) return false;
  return true;
}

export function findVisibleSettingsGear(): HTMLElement | null {
  const selectors = [
    "[data-labpilot='settings-gear']",
    "#settingsBtn",
    "button[aria-label*='Settings' i]",
    "button[title*='Settings' i]",
    "[data-testid*='settings' i]",
    ".settings-gear",
    ".settingsButton",
    "#settings",
    "button .fa-cog",
    "button .fa-gear",
  ];
  for (const sel of selectors) {
    const el = document.querySelector<HTMLElement>(sel);
    if (el && isElementTrulyVisible(el)) {
      return el.closest("button, [role='button']") as HTMLElement || el;
    }
  }
  // Live Skillable top-right instructions pane gear icon (button with SVG gear near top-right of instructions pane)
  const rightButtons = Array.from(document.querySelectorAll<HTMLElement>("button, [role='button']")).filter((b) => {
    if (!isElementTrulyVisible(b)) return false;
    const r = b.getBoundingClientRect();
    return r.left > window.innerWidth * 0.65 && r.top < 140 && r.width <= 44 && r.height <= 44;
  });
  for (const btn of rightButtons) {
    const label = `${btn.getAttribute("aria-label") || ""} ${btn.getAttribute("title") || ""} ${btn.className || ""}`.toLowerCase();
    if (label.includes("setting") || label.includes("gear") || label.includes("cog") || label.includes("display")) {
      return btn;
    }
  }
  // Rightmost icon button on the Instructions/Resources tab row (matching Skillable layout: ? then gear)
  if (rightButtons.length >= 2) {
    rightButtons.sort((a, b) => a.getBoundingClientRect().left - b.getBoundingClientRect().left);
    return rightButtons[rightButtons.length - 1];
  }
  return null;
}

export function findVisibleSettingsClose(): HTMLElement | null {
  const selectors = [
    "[data-labpilot='settings-close']",
    "#closeSettingsBtn",
    "[role='dialog'] button[aria-label*='Close' i]",
    "[role='dialog'] button[title*='Close' i]",
    ".settings-dialog button",
    ".modal button.close",
  ];
  for (const sel of selectors) {
    const el = document.querySelector<HTMLElement>(sel);
    if (el && isElementTrulyVisible(el)) return el;
  }
  const dlg = document.querySelector("[data-labpilot='settings-dialog'], .settings-dialog, #settingsDialog, [role='dialog']");
  if (dlg && isElementTrulyVisible(dlg)) {
    const btns = Array.from(dlg.querySelectorAll<HTMLElement>("button, [role='button']"));
    const closeBtn = btns.find((b) => /close|done|ok|×|✕/i.test((b.textContent || b.getAttribute("aria-label") || "").trim()));
    if (closeBtn) return closeBtn;
  }
  return null;
}

function parsePageInfo(hasNextPage: boolean, hasPrevPage: boolean): { currentPage: number; totalPages: number } {
  const explicitRaw =
    queryVisibleText([
      "[data-labpilot='page-indicator']",
      ".page-indicator",
      "#pageIndicator",
      ".pagination-status",
      ".pageNumber",
    ]) || (document.body.innerText.match(/Page\s+\d+\s+of\s+\d+/i)?.[0] ?? "");

  const m = explicitRaw.match(/(\d+)\s*(?:of|\/)\s*(\d+)/i);
  if (m) {
    return {
      currentPage: Math.max(1, parseInt(m[1], 10)),
      totalPages: Math.max(1, parseInt(m[2], 10)),
    };
  }

  // Check Skillable multi-page DOM containers (.page elements where one is .selected/.active)
  const pages = Array.from(document.querySelectorAll<HTMLElement>(".page, .instruction-page, [data-page-index]"));
  if (pages.length > 1) {
    const activeIdx = pages.findIndex(
      (p) => p.classList.contains("selected") || p.classList.contains("active") || isElementTrulyVisible(p)
    );
    return {
      currentPage: activeIdx >= 0 ? activeIdx + 1 : 1,
      totalPages: pages.length,
    };
  }

  // Check progress bar aria-valuenow / aria-valuemax if present
  const prog = document.querySelector<HTMLElement>("[role='progressbar'], progress");
  if (prog) {
    const now = parseFloat(prog.getAttribute("aria-valuenow") || (prog as HTMLProgressElement).value?.toString() || "");
    const max = parseFloat(prog.getAttribute("aria-valuemax") || (prog as HTMLProgressElement).max?.toString() || "");
    if (!Number.isNaN(now) && !Number.isNaN(max) && max > 1 && max <= 50 && Number.isInteger(max)) {
      return { currentPage: Math.max(1, Math.round(now)), totalPages: Math.round(max) };
    }
  }

  // Fallback: infer from Next/Previous button state so LabPilot ALWAYS knows more pages exist!
  const currentPage = hasPrevPage ? 2 : 1;
  const totalPages = hasNextPage ? currentPage + 1 : currentPage;
  return { currentPage, totalPages };
}

export function findVisibleVerifyButton(): HTMLElement | null {
  for (const doc of getDocumentCandidates()) {
    const btns = Array.from(doc.querySelectorAll<HTMLElement>("button, [role='button'], input[type='button']"));
    const found = btns.find((b) => {
      if (!isElementTrulyVisible(b)) return false;
      const txt = (b.textContent || (b as HTMLInputElement).value || b.getAttribute("aria-label") || "").trim();
      return /^(?:verify|check\s+your\s+work|evaluate|score)$/i.test(txt);
    });
    if (found) return found;
  }
  return null;
}

function detectCheckYourWorkStatus(blocks: ReturnType<typeof extractInstructionBlocks>["blocks"]) {
  const verifyBtn = findVisibleVerifyButton();
  const verifyBoxes = blocks.filter((b) => b.isCheckbox && b.isVerifyCheckbox);
  const passed = verifyBoxes.filter((b) => b.checked).length;
  const uncheckedLabels = verifyBoxes.filter((b) => !b.checked).map((b) => b.text);
  return {
    hasVerifyButton: Boolean(verifyBtn),
    total: verifyBoxes.length,
    passed,
    uncheckedLabels,
  };
}

function detectRemainingTime(): { raw: string; minutes: number | null } {
  const explicit = queryVisibleText([
    "[data-labpilot='remaining-time']",
    ".remaining-time",
    "#remainingTime",
    ".lab-timer",
    ".timeRemaining",
    "#timeRemaining",
  ]);

  let raw = explicit;
  // Pass 1: ALWAYS prefer explicit "X Hr Y Min Remaining" / "52 Minutes Remaining" across all docs
  // so timestamps like "Last login: 08:28:33" NEVER override the lab timer!
  if (!raw) {
    for (const doc of getDocumentCandidates()) {
      const bodyText = doc.body?.innerText || "";
      const minRem = bodyText.match(
        /(\d+\s*(?:Hours?|Hrs?|Hr)\s*(?:\d+\s*(?:Minutes?|Mins?|Min)\s*)?Remaining|\d+\s*(?:Minutes?|Mins?|Min)\s*Remaining)/i
      );
      if (minRem) {
        raw = minRem[1].trim();
        break;
      }
    }
  }
  // Pass 2: fallback to HH:MM:SS only in the instructions/footer area (avoid VM terminal text)
  if (!raw) {
    for (const doc of getDocumentCandidates()) {
      const footer = doc.querySelector("footer, .pane-footer, .right-header, .lab-timer");
      const clock = (footer?.textContent || "").match(/\b(\d{1,2}:\d{2}:\d{2})\b/);
      if (clock) {
        raw = clock[1];
        break;
      }
    }
  }

  if (!raw) return { raw: "", minutes: null };

  const hms = raw.match(/(\d{1,2}):(\d{2})(?::(\d{2}))?/);
  if (hms) {
    const mins = hms[3] !== undefined ? parseInt(hms[1], 10) * 60 + parseInt(hms[2], 10) : parseInt(hms[1], 10);
    return { raw, minutes: mins };
  }
  const hm = raw.match(/(\d+)\s*(?:hours?|hrs?|hr)\s*(?:(\d+)\s*(?:minutes?|mins?|min))?/i);
  if (hm) {
    return { raw, minutes: parseInt(hm[1], 10) * 60 + (hm[2] ? parseInt(hm[2], 10) : 0) };
  }
  const mins = raw.match(/(\d+)\s*(?:minutes?|mins?|min)/i);
  if (mins) {
    return { raw, minutes: parseInt(mins[1], 10) };
  }
  return { raw, minutes: null };
}

function detectConnectionStatus(): LabSnapshot["connectionStatus"] {
  const explicit = document
    .querySelector("[data-labpilot='connection-status'], .connection-status, #connectionStatus")
    ?.textContent?.toLowerCase();

  const bodyText = (explicit || document.body.innerText || "").slice(0, 2000).toLowerCase();

  if (bodyText.includes("lab has ended") || bodyText.includes("session ended") || bodyText.includes("your lab has expired")) {
    return "ended";
  }
  if (bodyText.includes("disconnected from virtual machine") || bodyText.includes("connection lost")) {
    return "disconnected";
  }
  if (bodyText.includes("connecting to virtual machine") || bodyText.includes("starting virtual machine")) {
    return "loading";
  }
  return "connected";
}

function computePageSignature(rawText: string, currentPage: number): string {
  const normalized = rawText.replace(/\s+/g, " ").trim().slice(0, 220);
  return `p${currentPage}:${normalized}`;
}

export function captureLabSnapshot(tabId: number | null = null): LabSnapshot {
  const url = window.location.href;
  const supported = isSupportedLabUrl(url);

  const labTitle =
    queryVisibleText([
      "[data-labpilot='lab-title']",
      ".lab-title",
      "#labTitle",
      ".header-title",
    ]) || document.title || "Virtual Laboratory";

  const nextBtn = findVisibleNavButton("next");
  const prevBtn = findVisibleNavButton("prev");
  const hasNextPage = isButtonEnabled(nextBtn);
  const hasPrevPage = isButtonEnabled(prevBtn);

  const { currentPage, totalPages } = parsePageInfo(hasNextPage, hasPrevPage);
  const { raw: remainingTime, minutes: remainingMinutes } = detectRemainingTime();

  const resTabEl = Array.from(document.querySelectorAll<HTMLElement>("[role='tab'], button, a")).find(
    (el) =>
      isElementTrulyVisible(el) &&
      /^resources$/i.test((el.textContent || "").trim()) &&
      (el.classList.contains("active") || el.getAttribute("aria-selected") === "true")
  );
  const activeTab: LabSnapshot["activeTab"] = resTabEl ? "resources" : "instructions";

  const availableVms: ResourceVmInfo[] = extractResourceVms();

  // Detect active VM name from explicit selectors OR top-left Skillable VM dropdown (e.g. "KaliLinux ⌄")
  let activeVm = queryVisibleText([
    "[data-labpilot='active-vm']",
    ".active-vm-name",
    "#activeVmName",
    "#vmSelect",
    ".vm-dropdown",
    ".machine-selector",
    ".selected-machine",
  ])
    .replace(/[⌄▾▼▸►]+$/g, "")
    .trim();

  if (isInvalidVmLabel(activeVm)) {
    activeVm = "";
    // Scan top-left toolbar above the VM canvas (top < 65px, left < 45% viewport)
    const toolbarBtns = Array.from(
      document.querySelectorAll<HTMLElement>("button, [role='button'], select, span, a, div")
    ).filter((el) => {
      if (!isElementTrulyVisible(el) || el.children.length > 2) return false;
      const r = el.getBoundingClientRect();
      return r.top >= 0 && r.top <= 65 && r.left >= 0 && r.left <= window.innerWidth * 0.45 && r.width >= 35 && r.width <= 260 && r.height <= 45;
    });
    for (const el of toolbarBtns) {
      const txt = (el.textContent || "").replace(/[⌄▾▼▸►]+$/g, "").trim();
      if (txt.length >= 2 && !isInvalidVmLabel(txt) && /^[A-Za-z0-9][A-Za-z0-9._ -]{1,32}$/.test(txt)) {
        activeVm = txt;
        break;
      }
    }
  }

  if (!activeVm) {
    activeVm =
      availableVms.find((v) => v.isActive && !isInvalidVmLabel(v.name))?.name ||
      availableVms.find((v) => !isInvalidVmLabel(v.name))?.name ||
      "current_lab_vm";
  }

  const settingsDialog = Array.from(
    document.querySelectorAll("[data-labpilot='settings-dialog'], .settings-dialog, #settingsDialog, [role='dialog']")
  ).find((d) => isElementTrulyVisible(d)) ?? null;
  const settingsDialogOpen = Boolean(settingsDialog);

  let hasTextSizeOption = false;
  let hasColorModeOption = false;
  if (settingsDialogOpen && settingsDialog) {
    const dlgText = (settingsDialog.textContent || "").toLowerCase();
    hasTextSizeOption =
      Boolean(settingsDialog.querySelector("[data-labpilot='text-size-option'], select[name*='text' i], input[name*='text' i]")) ||
      dlgText.includes("text size") ||
      dlgText.includes("font size") ||
      dlgText.includes("small") && dlgText.includes("large");
    hasColorModeOption =
      Boolean(settingsDialog.querySelector("[data-labpilot='color-mode-option'], select[name*='color' i], input[name*='theme' i]")) ||
      dlgText.includes("color mode") ||
      dlgText.includes("theme") ||
      dlgText.includes("dark") && dlgText.includes("light");
  }

  const instructionsPane = document.querySelector(
    "[data-labpilot='instructions-pane'], .instructions-pane, #instructionsPane, .lab-instructions, #instructions"
  );
  const instructionsPaneVisible = instructionsPane ? isElementTrulyVisible(instructionsPane) : true;

  const { blocks, rawText } = extractInstructionBlocks();
  const checkYourWork = detectCheckYourWorkStatus(blocks);
  const desktopSurface = detectDesktopSurface();

  return {
    supported,
    tabId,
    url,
    labTitle,
    currentPage,
    totalPages,
    hasNextPage,
    hasPrevPage,
    pageSignature: computePageSignature(rawText, currentPage),
    remainingTime,
    remainingMinutes,
    connectionStatus: detectConnectionStatus(),
    activeTab,
    activeVm,
    availableVms,
    instructionsPaneVisible,
    settingsDialogOpen,
    hasTextSizeOption,
    hasColorModeOption,
    instructionText: rawText,
    instructionBlocks: blocks,
    checkYourWork,
    desktopSurface,
    capturedAt: new Date().toISOString(),
  };
}

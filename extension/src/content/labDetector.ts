import type { LabSnapshot, ResourceVmInfo } from "../shared/types";
import { detectDesktopSurface } from "./desktopSurface";
import { extractInstructionBlocks, extractResourceVms } from "./instructionReader";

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

function queryText(selectors: string[]): string {
  for (const sel of selectors) {
    const el = document.querySelector(sel);
    const txt = el?.textContent?.trim();
    if (txt) return txt;
  }
  return "";
}

function parsePageIndicator(raw: string): { currentPage: number; totalPages: number } {
  const m = raw.match(/(\d+)\s*(?:of|\/)\s*(\d+)/i);
  if (m) {
    return {
      currentPage: Math.max(1, parseInt(m[1], 10)),
      totalPages: Math.max(1, parseInt(m[2], 10)),
    };
  }
  return { currentPage: 1, totalPages: 1 };
}

function parseRemainingMinutes(raw: string): number | null {
  if (!raw) return null;
  // Formats: "01:42:15", "45:12", "1h 20m", "45 min"
  const hms = raw.match(/(\d{1,2}):(\d{2})(?::(\d{2}))?/);
  if (hms) {
    if (hms[3] !== undefined) {
      return parseInt(hms[1], 10) * 60 + parseInt(hms[2], 10);
    }
    return parseInt(hms[1], 10);
  }
  const hm = raw.match(/(\d+)\s*h(?:ours?)?\s*(\d+)?\s*m?/i);
  if (hm) {
    return parseInt(hm[1], 10) * 60 + (hm[2] ? parseInt(hm[2], 10) : 0);
  }
  const mins = raw.match(/(\d+)\s*m(?:in)?/i);
  if (mins) return parseInt(mins[1], 10);
  return null;
}

function detectConnectionStatus(): LabSnapshot["connectionStatus"] {
  const explicit = document
    .querySelector("[data-labpilot='connection-status'], .connection-status, #connectionStatus")
    ?.textContent?.toLowerCase();

  const bodyText = (explicit || document.body.innerText || "").slice(0, 2500).toLowerCase();

  if (bodyText.includes("lab has ended") || bodyText.includes("session ended") || bodyText.includes("lab completed")) {
    return "ended";
  }
  if (bodyText.includes("disconnected") || bodyText.includes("connection lost") || bodyText.includes("offline")) {
    return "disconnected";
  }
  if (
    bodyText.includes("connecting to virtual machine") ||
    bodyText.includes("starting lab") ||
    bodyText.includes("hyper-v connectivity check") && bodyText.includes("loading")
  ) {
    return "loading";
  }
  return "connected";
}

function isElementVisible(el: Element | null): boolean {
  if (!el) return false;
  const htmlEl = el as HTMLElement;
  if (htmlEl.hidden) return false;
  const style = window.getComputedStyle(htmlEl);
  if (style.display === "none" || style.visibility === "hidden" || style.opacity === "0") {
    return false;
  }
  const rect = htmlEl.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0;
}

export function captureLabSnapshot(tabId: number | null = null): LabSnapshot {
  const url = window.location.href;
  const supported = isSupportedLabUrl(url);

  const labTitle =
    queryText([
      "[data-labpilot='lab-title']",
      ".lab-title",
      "#labTitle",
      "header h1",
      ".header-title",
    ]) || document.title || "Virtual Laboratory";

  const pageRaw =
    queryText([
      "[data-labpilot='page-indicator']",
      ".page-indicator",
      "#pageIndicator",
      ".pagination-status",
    ]) || (document.body.innerText.match(/Page\s+\d+\s+of\s+\d+/i)?.[0] ?? "Page 1 of 1");
  const { currentPage, totalPages } = parsePageIndicator(pageRaw);

  const remainingTime =
    queryText([
      "[data-labpilot='remaining-time']",
      ".remaining-time",
      "#remainingTime",
      ".lab-timer",
    ]) || "";

  const activeTabEl = document.querySelector("[data-labpilot='tab-resources'].active, .tab-resources.active, [aria-selected='true'][data-tab='resources']");
  const activeTab: LabSnapshot["activeTab"] = activeTabEl ? "resources" : "instructions";

  const availableVms: ResourceVmInfo[] = extractResourceVms();
  const activeVm =
    queryText(["[data-labpilot='active-vm']", ".active-vm-name", "#activeVmName"]) ||
    availableVms.find((v) => v.isActive)?.name ||
    availableVms[0]?.name ||
    "current_lab_vm";

  const settingsDialog = document.querySelector(
    "[data-labpilot='settings-dialog'], .settings-dialog, #settingsDialog, [role='dialog'][aria-label*='Settings' i]"
  );
  const settingsDialogOpen = isElementVisible(settingsDialog);

  let hasTextSizeOption = false;
  let hasColorModeOption = false;
  if (settingsDialogOpen && settingsDialog) {
    const dlgText = (settingsDialog.textContent || "").toLowerCase();
    hasTextSizeOption =
      Boolean(settingsDialog.querySelector("[data-labpilot='text-size-option'], select[name*='text' i], input[name*='text' i]")) ||
      dlgText.includes("text size") ||
      dlgText.includes("font size");
    hasColorModeOption =
      Boolean(settingsDialog.querySelector("[data-labpilot='color-mode-option'], select[name*='color' i], input[name*='theme' i]")) ||
      dlgText.includes("color mode") ||
      dlgText.includes("theme") ||
      dlgText.includes("dark mode");
  }

  const instructionsPane = document.querySelector(
    "[data-labpilot='instructions-pane'], .instructions-pane, #instructionsPane, .lab-instructions"
  );
  const instructionsPaneVisible = instructionsPane ? isElementVisible(instructionsPane) : true;

  const { blocks, rawText } = extractInstructionBlocks();
  const desktopSurface = detectDesktopSurface();

  return {
    supported,
    tabId,
    url,
    labTitle,
    currentPage,
    totalPages,
    remainingTime,
    remainingMinutes: parseRemainingMinutes(remainingTime),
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
    desktopSurface,
    capturedAt: new Date().toISOString(),
  };
}

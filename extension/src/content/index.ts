import { clearCalibrationOverlay, showCalibrationOverlay } from "./calibrationOverlay";
import { captureCanvasFrameIfAccessible, detectDesktopSurface } from "./desktopSurface";
import {
  expandCollapsedHints,
  getDocumentCandidates,
  isElementTrulyVisible,
  lookupTransientVmCredential,
  scanEntireInstructionsPane,
  scrollInstructionsPaneBy,
} from "./instructionReader";
import {
  captureLabSnapshot,
  findVisibleNavButton,
  findVisibleSettingsClose,
  findVisibleSettingsGear,
  findVisibleVerifyButton,
} from "./labDetector";

function clickElementSafely(
  selectors: string,
  semanticTarget?: string
): { ok: boolean; matchedSelector?: string; error?: string } {
  // 1. Semantic live-Skillable matchers first (reliable regardless of CSS class changes)
  if (semanticTarget === "next-page") {
    const btn = findVisibleNavButton("next");
    if (btn) {
      btn.scrollIntoView({ block: "nearest", inline: "nearest" });
      btn.click();
      return { ok: true, matchedSelector: "semantic:next-page" };
    }
  }
  if (semanticTarget === "prev-page") {
    const btn = findVisibleNavButton("prev");
    if (btn) {
      btn.scrollIntoView({ block: "nearest", inline: "nearest" });
      btn.click();
      return { ok: true, matchedSelector: "semantic:prev-page" };
    }
  }
  if (semanticTarget === "settings-gear") {
    const gear = findVisibleSettingsGear();
    if (gear) {
      gear.click();
      return { ok: true, matchedSelector: "semantic:settings-gear" };
    }
  }
  if (semanticTarget === "settings-close") {
    const closeBtn = findVisibleSettingsClose();
    if (closeBtn) {
      closeBtn.click();
      return { ok: true, matchedSelector: "semantic:settings-close" };
    }
  }

  // 2. Explicit CSS selector fallback across main doc & accessible iframes
  const parts = selectors
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

  for (const doc of getDocumentCandidates()) {
    for (const sel of parts) {
      try {
        const nodes = Array.from(doc.querySelectorAll<HTMLElement>(sel));
        const el = nodes.find((n) => isElementTrulyVisible(n)) || nodes[0];
        if (el) {
          el.scrollIntoView({ behavior: "instant", block: "center", inline: "nearest" });
          el.click();
          return { ok: true, matchedSelector: sel };
        }
      } catch {
        // Try next selector
      }
    }
  }
  return { ok: false, error: `No matching DOM element found for: ${semanticTarget || selectors}` };
}

function clickVerifyButton(): { ok: boolean; error?: string } {
  const btn = findVisibleVerifyButton();
  if (!btn) {
    return { ok: false, error: "Skillable Verify button not found on current page." };
  }
  btn.scrollIntoView({ block: "nearest", inline: "nearest" });
  btn.click();
  return { ok: true };
}

function findTabByLabel(labelRegex: RegExp): HTMLElement | null {
  for (const doc of getDocumentCandidates()) {
    const candidates = Array.from(doc.querySelectorAll<HTMLElement>("[role='tab'], button, a, li"));
    const match = candidates.find(
      (el) => isElementTrulyVisible(el) && labelRegex.test((el.textContent || "").trim())
    );
    if (match) return match;
  }
  return null;
}

function selectVmInResources(vmName: string): { ok: boolean; error?: string } {
  // 1. Live Skillable inline VM switch chip directly inside the instructions (e.g. "[🖥] Linux01", "[🖥] WinSecVM")
  for (const doc of getDocumentCandidates()) {
    const inlineChips = Array.from(
      doc.querySelectorAll<HTMLElement>("button, a, [role='button'], span.machine, .select-machine, .machineLink")
    );
    const chip = inlineChips.find((el) => {
      if (!isElementTrulyVisible(el)) return false;
      const txt = (el.textContent || "").replace(/[⌄▾▼▸►]+$/g, "").trim();
      return txt.toLowerCase() === vmName.toLowerCase();
    });
    if (chip) {
      chip.click();
      return { ok: true };
    }
  }

  // 2. Top-left Skillable VM switcher dropdown (e.g. "KaliLinux ⌄") -> open dropdown & click matching VM option
  const dropdownTrigger = Array.from(
    document.querySelectorAll<HTMLElement>("button, [role='button'], select, a, div")
  ).find((el) => {
    if (!isElementTrulyVisible(el) || el.children.length > 3) return false;
    const r = el.getBoundingClientRect();
    if (r.top < 0 || r.top > 65 || r.left < 0 || r.left > window.innerWidth * 0.45) return false;
    const txt = (el.textContent || "").trim();
    return txt.length >= 3 && /[A-Za-z]/.test(txt) && !/ctrl|alt|shift/i.test(txt);
  });
  if (dropdownTrigger) {
    dropdownTrigger.click();
    const menuItems = Array.from(
      document.querySelectorAll<HTMLElement>("[role='menuitem'], [role='option'], li, button, a, option")
    );
    const match = menuItems.find((el) => {
      if (!isElementTrulyVisible(el) || el === dropdownTrigger) return false;
      return (el.textContent || "").trim().toLowerCase() === vmName.toLowerCase();
    });
    if (match) {
      match.click();
      return { ok: true };
    }
  }

  // 3. Standard Resources tab VM switcher
  const resTab =
    document.querySelector<HTMLElement>("[data-labpilot='tab-resources'], .tab-resources, button[data-tab='resources']") ||
    findTabByLabel(/^resources$/i);

  if (resTab && !resTab.classList.contains("active") && resTab.getAttribute("aria-selected") !== "true") {
    resTab.click();
  }

  const vmNodes = Array.from(
    document.querySelectorAll<HTMLElement>(
      "[data-labpilot='vm-item'], .vm-resource-item, .virtualMachine, .machine"
    )
  );
  for (const node of vmNodes) {
    const name = (
      node.dataset.vmName ||
      node.dataset.machineName ||
      node.querySelector("[data-labpilot='vm-name'], .vm-name, .machine-name")?.textContent ||
      ""
    ).trim();
    if (name.toLowerCase() === vmName.toLowerCase()) {
      const btn = node.querySelector<HTMLElement>("button[data-labpilot='select-vm'], button, a") || node;
      btn.click();
      const instTab =
        document.querySelector<HTMLElement>(
          "[data-labpilot='tab-instructions'], .tab-instructions, button[data-tab='instructions']"
        ) || findTabByLabel(/^instructions$/i);
      if (instTab) instTab.click();
      return { ok: true };
    }
  }
  return { ok: false, error: `Virtual machine '${vmName}' not found in Resources tab.` };
}

function clickTypePasswordButton(vmName: string): { ok: boolean; error?: string } {
  // Open Resources tab momentarily if needed so Skillable's Type Password button is accessible
  const resTab =
    document.querySelector<HTMLElement>("[data-labpilot='tab-resources'], .tab-resources") ||
    findTabByLabel(/^resources$/i);
  const instTab =
    document.querySelector<HTMLElement>("[data-labpilot='tab-instructions'], .tab-instructions") ||
    findTabByLabel(/^instructions$/i);

  const wasOnInstructions = Boolean(
    instTab && (instTab.classList.contains("active") || instTab.getAttribute("aria-selected") === "true")
  );
  if (resTab && wasOnInstructions) resTab.click();

  let clicked = false;
  const vmNodes = Array.from(
    document.querySelectorAll<HTMLElement>(
      "[data-labpilot='vm-item'], .vm-resource-item, .virtualMachine, .machine"
    )
  );
  for (const node of vmNodes) {
    const name = (
      node.dataset.vmName ||
      node.dataset.machineName ||
      node.querySelector("[data-labpilot='vm-name'], .vm-name")?.textContent ||
      ""
    ).trim();
    if (name.toLowerCase() === vmName.toLowerCase() || vmName === "current_lab_vm" || vmNodes.length === 1) {
      const btn = node.querySelector<HTMLElement>(
        "[data-labpilot='type-password'], .typeText, button[title*='Type' i], [aria-label*='Type' i]"
      );
      if (btn) {
        btn.click();
        clicked = true;
        break;
      }
    }
  }

  if (!clicked) {
    const anyTypeBtn = document.querySelector<HTMLElement>(
      "[data-labpilot='type-password'], .typeText[title*='Password' i], button[title*='Type Password' i]"
    );
    if (anyTypeBtn) {
      anyTypeBtn.click();
      clicked = true;
    }
  }

  if (wasOnInstructions && instTab) instTab.click();
  return clicked ? { ok: true } : { ok: false, error: "No supported Type Password control found." };
}

function peekResourcesCredentials(vmName: string): {
  username: string | null;
  password: string | null;
  hasTypeTextControl: boolean;
} {
  // First try without switching tabs
  let cred = lookupTransientVmCredential(vmName);
  if (cred.password || cred.hasTypeTextControl) return cred;

  // On live Skillable, Resources tab content may be lazily rendered until clicked once
  const resTab =
    document.querySelector<HTMLElement>("[data-labpilot='tab-resources'], .tab-resources") ||
    findTabByLabel(/^resources$/i);
  const instTab =
    document.querySelector<HTMLElement>("[data-labpilot='tab-instructions'], .tab-instructions") ||
    findTabByLabel(/^instructions$/i);

  if (resTab) {
    resTab.click();
    cred = lookupTransientVmCredential(vmName);
    if (instTab) instTab.click();
  }
  return cred;
}

function checkInstructionCheckbox(selector?: string, textHint?: string): { ok: boolean; error?: string } {
  for (const doc of getDocumentCandidates()) {
    if (selector) {
      const el = doc.querySelector<HTMLInputElement>(selector);
      if (el && el.type === "checkbox" && isElementTrulyVisible(el)) {
        if (!el.checked) el.click();
        return { ok: true };
      }
    }
    if (textHint) {
      const boxes = Array.from(doc.querySelectorAll<HTMLInputElement>("input[type='checkbox']")).filter((b) =>
        isElementTrulyVisible(b)
      );
      for (const box of boxes) {
        const label = (box.closest("label")?.textContent || box.parentElement?.textContent || "").toLowerCase();
        if (label.includes(textHint.toLowerCase().slice(0, 24))) {
          if (!box.checked) box.click();
          return { ok: true };
        }
      }
    }
  }
  return { ok: false, error: "Matching instruction checkbox not found." };
}

function fillInstructionInput(selector: string, value: string): { ok: boolean; value?: string; error?: string } {
  let el: HTMLInputElement | HTMLTextAreaElement | null = null;
  for (const doc of getDocumentCandidates()) {
    const found = doc.querySelector<HTMLInputElement | HTMLTextAreaElement>(selector);
    if (found && isElementTrulyVisible(found)) {
      el = found;
      break;
    }
  }
  if (!el) {
    // Fallback: locate the first visible empty text input in the instructions pane
    for (const doc of getDocumentCandidates()) {
      const inputs = Array.from(
        doc.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>("input[type='text'], input:not([type]), textarea")
      ).filter((i) => isElementTrulyVisible(i) && !i.readOnly && !i.disabled);
      const empty = inputs.find((i) => !i.value.trim()) || inputs[0];
      if (empty) {
        el = empty;
        break;
      }
    }
  }
  if (!el) {
    return { ok: false, error: `Instruction textbox not found or hidden: ${selector}` };
  }
  el.scrollIntoView({ block: "nearest", inline: "nearest" });
  el.focus();
  const win = el.ownerDocument.defaultView || window;
  const proto = el.tagName.toLowerCase() === "textarea" ? win.HTMLTextAreaElement.prototype : win.HTMLInputElement.prototype;
  const nativeSetter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
  if (nativeSetter) {
    nativeSetter.call(el, value);
  } else {
    el.value = value;
  }
  el.dispatchEvent(new Event("input", { bubbles: true }));
  el.dispatchEvent(new Event("change", { bubbles: true }));
  el.dispatchEvent(new Event("blur", { bubbles: true }));
  return { ok: true, value: el.value };
}

// Guard against duplicate listener registration on re-injection
if (!(window as unknown as Record<string, boolean>).__LABPILOT_CONTENT_READY__) {
  (window as unknown as Record<string, boolean>).__LABPILOT_CONTENT_READY__ = true;

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    switch (message?.type) {
      case "PING_CONTENT":
        sendResponse({ ok: true });
        return false;

      case "GET_LAB_SNAPSHOT":
        sendResponse({ ok: true, snapshot: captureLabSnapshot(message.tabId ?? null) });
        return false;

      case "CAPTURE_DESKTOP_CANVAS":
        sendResponse(captureCanvasFrameIfAccessible());
        return false;

      case "EXECUTE_DOM_CLICK":
        sendResponse(clickElementSafely(String(message.selector || ""), message.semanticTarget));
        return false;

      case "SELECT_VM":
        sendResponse(selectVmInResources(String(message.vmName || "")));
        return false;

      case "CLICK_TYPE_PASSWORD":
        sendResponse(clickTypePasswordButton(String(message.vmName || "current_lab_vm")));
        return false;

      case "GET_TRANSIENT_CREDENTIAL":
        sendResponse({ ok: true, credential: peekResourcesCredentials(String(message.vmName || "current_lab_vm")) });
        return false;

      case "CHECK_INSTRUCTION_BOX":
        sendResponse(checkInstructionCheckbox(message.selector, message.textHint));
        return false;

      case "EXPAND_INSTRUCTION_HINTS":
        sendResponse({ ok: true, expanded: expandCollapsedHints() });
        return false;

      case "SCAN_ENTIRE_INSTRUCTIONS":
        scanEntireInstructionsPane()
          .then((result) => sendResponse({ ok: true, ...result }))
          .catch((err) => sendResponse({ ok: false, error: String(err) }));
        return true;

      case "SCROLL_INSTRUCTIONS":
        sendResponse(scrollInstructionsPaneBy(Number(message.deltaY || 350)));
        return false;

      case "FILL_INSTRUCTION_INPUT":
        sendResponse(fillInstructionInput(String(message.selector || ""), String(message.value || "")));
        return false;

      case "CLICK_VERIFY_BUTTON":
        sendResponse(clickVerifyButton());
        return false;

      case "HIGHLIGHT_TARGET": {
        const surface = detectDesktopSurface();
        showCalibrationOverlay({
          surface,
          targetX: message.x,
          targetY: message.y,
          label: message.label,
          durationMs: message.durationMs ?? 1500,
        });
        sendResponse({ ok: true, surface });
        return false;
      }

      case "CLEAR_HIGHLIGHT":
        clearCalibrationOverlay();
        sendResponse({ ok: true });
        return false;

      default:
        return false;
    }
  });

  // Notify service worker on viewport resize so desktop calibration updates automatically
  let resizeTimer: number | null = null;
  const handleResize = () => {
    if (resizeTimer) window.clearTimeout(resizeTimer);
    resizeTimer = window.setTimeout(() => {
      // Cleanly detach orphaned listener if the extension was reloaded while this tab stayed open
      if (!chrome.runtime?.id) {
        window.removeEventListener("resize", handleResize);
        return;
      }
      try {
        chrome.runtime
          .sendMessage({ type: "DESKTOP_LAYOUT_CHANGED", surface: detectDesktopSurface() })
          .catch(() => {});
      } catch {
        window.removeEventListener("resize", handleResize);
      }
    }, 250);
  };
  window.addEventListener("resize", handleResize);
}

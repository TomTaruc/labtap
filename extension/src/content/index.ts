import { clearCalibrationOverlay, showCalibrationOverlay } from "./calibrationOverlay";
import { captureCanvasFrameIfAccessible, detectDesktopSurface } from "./desktopSurface";
import { lookupTransientVmCredential } from "./instructionReader";
import { captureLabSnapshot } from "./labDetector";

function clickElementSafely(selectors: string): { ok: boolean; matchedSelector?: string; error?: string } {
  const parts = selectors
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

  for (const sel of parts) {
    try {
      const el = document.querySelector<HTMLElement>(sel);
      if (el) {
        el.scrollIntoView({ block: "nearest", inline: "nearest" });
        el.click();
        return { ok: true, matchedSelector: sel };
      }
    } catch {
      // Try next selector
    }
  }
  return { ok: false, error: `No matching DOM element found for: ${selectors}` };
}

function selectVmInResources(vmName: string): { ok: boolean; error?: string } {
  // Open Resources tab if not already open
  const resTab = document.querySelector<HTMLElement>(
    "[data-labpilot='tab-resources'], .tab-resources, button[data-tab='resources']"
  );
  if (resTab && !resTab.classList.contains("active")) {
    resTab.click();
  }

  const vmNodes = Array.from(
    document.querySelectorAll<HTMLElement>("[data-labpilot='vm-item'], .vm-resource-item")
  );
  for (const node of vmNodes) {
    const name = (node.dataset.vmName || node.querySelector("[data-labpilot='vm-name']")?.textContent || "").trim();
    if (name.toLowerCase() === vmName.toLowerCase()) {
      const btn = node.querySelector<HTMLElement>("button[data-labpilot='select-vm'], button") || node;
      btn.click();
      // Return to Instructions tab so pane isn't left obscured
      const instTab = document.querySelector<HTMLElement>(
        "[data-labpilot='tab-instructions'], .tab-instructions, button[data-tab='instructions']"
      );
      if (instTab) instTab.click();
      return { ok: true };
    }
  }
  return { ok: false, error: `Virtual machine '${vmName}' not found in Resources tab.` };
}

function clickTypePasswordButton(vmName: string): { ok: boolean; error?: string } {
  const vmNodes = Array.from(
    document.querySelectorAll<HTMLElement>("[data-labpilot='vm-item'], .vm-resource-item")
  );
  for (const node of vmNodes) {
    const name = (node.dataset.vmName || node.querySelector("[data-labpilot='vm-name']")?.textContent || "").trim();
    if (name.toLowerCase() === vmName.toLowerCase() || vmName === "current_lab_vm") {
      const btn = node.querySelector<HTMLElement>("[data-labpilot='type-password']");
      if (btn) {
        btn.click();
        return { ok: true };
      }
    }
  }
  return { ok: false, error: "No supported Type Password control found." };
}

function checkInstructionCheckbox(selector?: string, textHint?: string): { ok: boolean; error?: string } {
  if (selector) {
    const el = document.querySelector<HTMLInputElement>(selector);
    if (el && el.type === "checkbox") {
      if (!el.checked) el.click();
      return { ok: true };
    }
  }
  if (textHint) {
    const boxes = Array.from(document.querySelectorAll<HTMLInputElement>("input[type='checkbox']"));
    for (const box of boxes) {
      const label = (box.closest("label")?.textContent || "").toLowerCase();
      if (label.includes(textHint.toLowerCase().slice(0, 24))) {
        if (!box.checked) box.click();
        return { ok: true };
      }
    }
  }
  return { ok: false, error: "Matching instruction checkbox not found." };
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
        sendResponse(clickElementSafely(String(message.selector || "")));
        return false;

      case "SELECT_VM":
        sendResponse(selectVmInResources(String(message.vmName || "")));
        return false;

      case "CLICK_TYPE_PASSWORD":
        sendResponse(clickTypePasswordButton(String(message.vmName || "current_lab_vm")));
        return false;

      case "GET_TRANSIENT_CREDENTIAL":
        sendResponse({ ok: true, credential: lookupTransientVmCredential(String(message.vmName || "current_lab_vm")) });
        return false;

      case "CHECK_INSTRUCTION_BOX":
        sendResponse(checkInstructionCheckbox(message.selector, message.textHint));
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
  window.addEventListener("resize", () => {
    if (resizeTimer) window.clearTimeout(resizeTimer);
    resizeTimer = window.setTimeout(() => {
      chrome.runtime.sendMessage({ type: "DESKTOP_LAYOUT_CHANGED", surface: detectDesktopSurface() }).catch(() => {
        // Service worker may be asleep; ignored safely
      });
    }, 250);
  });
}

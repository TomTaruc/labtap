import type { DomInstructionBlock, ResourceVmInfo } from "../shared/types";

function getInstructionRoot(): Element | null {
  const candidates = [
    "[data-labpilot='instructions-content']",
    "[data-labpilot='instructions-pane'] .instructions-body",
    "#instructionsContent",
    ".instructions-content",
    "[data-labpilot='instructions-pane']",
    ".instructions-pane",
    ".lab-instructions",
  ];
  for (const sel of candidates) {
    const el = document.querySelector(sel);
    if (el) return el;
  }

  // Check accessible same-origin iframes (Skillable sometimes hosts instructions in an iframe)
  for (const frame of Array.from(document.querySelectorAll("iframe"))) {
    try {
      const fDoc = frame.contentDocument;
      if (!fDoc) continue;
      for (const sel of candidates) {
        const el = fDoc.querySelector(sel);
        if (el) return el;
      }
    } catch {
      // Cross-origin iframe
    }
  }
  return null;
}

export function extractInstructionBlocks(): { blocks: DomInstructionBlock[]; rawText: string } {
  const root = getInstructionRoot();
  if (!root) {
    return { blocks: [], rawText: "" };
  }

  // Note: Reading DOM nodes automatically captures content below the current scroll position
  // without displacing the user's scroll position.
  const blocks: DomInstructionBlock[] = [];
  const rawLines: string[] = [];
  const seen = new Set<string>();
  let order = 0;

  const elements = root.querySelectorAll(
    "h1, h2, h3, h4, p, li, pre, code, table tr, button[data-type-text], [data-labpilot='type-text'], input[type='checkbox']"
  );

  for (const el of Array.from(elements)) {
    const tag = el.tagName.toLowerCase();

    // Handle instruction task checkboxes
    if (tag === "input" && (el as HTMLInputElement).type === "checkbox") {
      const input = el as HTMLInputElement;
      const labelEl = input.closest("label") || (input.id ? document.querySelector(`label[for='${input.id}']`) : null);
      const text = (labelEl?.textContent || input.getAttribute("aria-label") || "Checklist item").trim();
      const key = `chk:${text}`;
      if (seen.has(key)) continue;
      seen.add(key);
      order += 1;
      blocks.push({
        tag: "checkbox",
        text,
        isCode: false,
        isTypeText: false,
        isCheckbox: true,
        checked: input.checked,
        selector: input.id ? `#${input.id}` : input.dataset.taskId ? `input[data-task-id='${input.dataset.taskId}']` : undefined,
        order,
      });
      rawLines.push(`[${input.checked ? "x" : " "}] ${text}`);
      continue;
    }

    // Handle Skillable "Type Text" interactive controls
    if (el.hasAttribute("data-type-text") || el.getAttribute("data-labpilot") === "type-text") {
      const text = (el.getAttribute("data-type-text") || el.textContent || "").trim();
      if (!text) continue;
      const key = `tt:${text}`;
      if (seen.has(key)) continue;
      seen.add(key);
      order += 1;
      blocks.push({
        tag: "type_text",
        text,
        isCode: false,
        isTypeText: true,
        isCheckbox: false,
        checked: false,
        selector: el.id ? `#${el.id}` : `[data-type-text='${CSS.escape(text)}']`,
        order,
      });
      rawLines.push(text);
      continue;
    }

    // Skip nested code elements when parent pre/p/li captures them with backtick preservation
    const parentTag = el.parentElement?.tagName.toLowerCase() ?? "";
    if (tag === "code" && (parentTag === "pre" || parentTag === "p" || parentTag === "li")) {
      continue;
    }

    let rawTextStr = el.textContent || "";
    if ((tag === "p" || tag === "li") && el.querySelector("code")) {
      const clone = el.cloneNode(true) as HTMLElement;
      clone.querySelectorAll("code").forEach((c) => {
        const val = (c.textContent || "").trim();
        if (val) c.textContent = `\`${val}\``;
      });
      rawTextStr = clone.textContent || "";
    }

    const text = rawTextStr.replace(/\s+/g, " ").trim();
    if (!text) continue;
    const isCode = tag === "pre" || tag === "code";
    const key = `${tag}:${text}`;
    if (seen.has(key)) continue;
    seen.add(key);

    order += 1;
    blocks.push({
      tag,
      text,
      isCode,
      isTypeText: false,
      isCheckbox: false,
      checked: false,
      order,
    });
    rawLines.push(text);
  }

  return {
    blocks,
    rawText: rawLines.join("\n"),
  };
}

export function extractResourceVms(): ResourceVmInfo[] {
  const vmNodes = Array.from(
    document.querySelectorAll<HTMLElement>(
      "[data-labpilot='vm-item'], .vm-resource-item, .machine-list-item"
    )
  );

  const vms: ResourceVmInfo[] = [];
  for (const node of vmNodes) {
    const name = (
      node.dataset.vmName ||
      node.querySelector("[data-labpilot='vm-name'], .vm-name")?.textContent ||
      node.textContent ||
      ""
    ).trim();
    if (!name) continue;

    const osAttr = (node.dataset.vmOs || node.textContent || "").toLowerCase();
    const osType: ResourceVmInfo["osType"] = osAttr.includes("linux") || osAttr.includes("ubuntu") || osAttr.includes("centos")
      ? "linux"
      : osAttr.includes("win") || osAttr.includes("srv") || osAttr.includes("server") || osAttr.includes("dc")
      ? "windows"
      : "unknown";

    const username = node.dataset.vmUser || node.querySelector("[data-labpilot='vm-user']")?.textContent?.trim() || undefined;
    const hasCredentials = Boolean(
      node.dataset.hasCredentials === "true" ||
        node.querySelector("[data-labpilot='vm-password'], [data-labpilot='type-password'], .credential-password")
    );
    const isActive =
      node.classList.contains("active") ||
      node.dataset.active === "true" ||
      node.getAttribute("aria-current") === "true";

    vms.push({
      name,
      osType,
      username,
      hasCredentials,
      isActive,
      loginState: "unknown",
    });
  }

  return vms;
}

/**
 * Retrieves lab-supplied password ONLY transiently in memory for immediate guest login.
 * Never logged, stored, or included in LabSnapshot.
 */
export function lookupTransientVmCredential(vmName: string): {
  username: string | null;
  password: string | null;
  hasTypeTextControl: boolean;
} {
  const vmNodes = Array.from(
    document.querySelectorAll<HTMLElement>("[data-labpilot='vm-item'], .vm-resource-item")
  );
  for (const node of vmNodes) {
    const name = (node.dataset.vmName || node.querySelector("[data-labpilot='vm-name']")?.textContent || "").trim();
    if (name.toLowerCase() === vmName.toLowerCase() || vmName === "current_lab_vm") {
      const user = node.dataset.vmUser || node.querySelector("[data-labpilot='vm-user']")?.textContent?.trim() || null;
      const pwdEl = node.querySelector<HTMLElement>("[data-labpilot='vm-password'], .credential-password");
      const pwd = pwdEl?.dataset.secretValue || pwdEl?.textContent?.trim() || null;
      const typeCtrl = node.querySelector<HTMLElement>("[data-labpilot='type-password']");
      return {
        username: user,
        password: pwd,
        hasTypeTextControl: Boolean(typeCtrl),
      };
    }
  }
  return { username: null, password: null, hasTypeTextControl: false };
}

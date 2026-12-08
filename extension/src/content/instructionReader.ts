import type { DomInstructionBlock, ResourceVmInfo } from "../shared/types";

export function isElementTrulyVisible(el: Element | null): boolean {
  if (!el) return false;
  const htmlEl = el as HTMLElement;
  if (htmlEl.hidden) return false;
  if (htmlEl.getAttribute("aria-hidden") === "true") return false;

  // Walk up ancestors to reject elements inside hidden Skillable pages/tabs/dialogs
  let curr: HTMLElement | null = htmlEl;
  while (curr && curr !== document.body && curr !== document.documentElement) {
    if (curr.hidden) return false;
    const style = window.getComputedStyle(curr);
    if (style.display === "none" || style.visibility === "hidden" || parseFloat(style.opacity || "1") === 0) {
      return false;
    }
    curr = curr.parentElement;
  }

  const rect = htmlEl.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0;
}

export function getDocumentCandidates(): Document[] {
  const docs: Document[] = [document];
  for (const frame of Array.from(document.querySelectorAll("iframe"))) {
    try {
      if (frame.contentDocument) docs.push(frame.contentDocument);
    } catch {
      // Cross-origin iframe
    }
  }
  return docs;
}

function getInstructionRoot(): Element | null {
  // Ordered from most-specific active page containers (Skillable / LOD) to general pane containers
  const selectors = [
    "[data-labpilot='instructions-content']",
    "#instructionsContent",
    ".page.selected",
    ".page.active",
    ".instruction-page.active",
    ".instructionPage.selected",
    "#instructions .active",
    "#instructionsContentContainer",
    ".instructions-content",
    "[data-labpilot='instructions-pane']",
    "#instructions",
    ".instructions-pane",
    ".lab-instructions",
    "#labClientInstructions",
    "[role='tabpanel']:not([hidden])",
  ];

  for (const doc of getDocumentCandidates()) {
    for (const sel of selectors) {
      const nodes = Array.from(doc.querySelectorAll(sel));
      const visible = nodes.find((n) => isElementTrulyVisible(n) && (n.textContent || "").trim().length > 10);
      if (visible) return visible;
    }
  }

  // Fallback: locate the right-side pane that contains the visible "Next" button or "Instructions" tab
  for (const doc of getDocumentCandidates()) {
    const rightPane = Array.from(doc.querySelectorAll<HTMLElement>("aside, section, div")).find((el) => {
      if (!isElementTrulyVisible(el)) return false;
      const rect = el.getBoundingClientRect();
      // Right-hand side pane characteristics
      if (rect.left < window.innerWidth * 0.35 || rect.width < 220 || rect.width > window.innerWidth * 0.65) {
        return false;
      }
      if (rect.height < window.innerHeight * 0.45) return false;
      const txt = (el.innerText || "").toLowerCase();
      return txt.includes("instructions") && (txt.includes("next") || txt.includes("previous") || txt.includes("remaining"));
    });
    if (rightPane) return rightPane;
  }

  return null;
}

function isInsideHeaderOrFooterOrNav(el: Element): boolean {
  const closestNav = el.closest(
    "header, footer, nav, [role='tablist'], [role='dialog'], .pane-footer, .pane-header, .right-header, .tab-bar, .settings-dialog, .navigation, .footer"
  );
  if (closestNav) return true;
  const txt = (el.textContent || "").trim().toLowerCase();
  if (
    txt === "instructions" ||
    txt === "resources" ||
    txt === "previous" ||
    txt === "next" ||
    txt === "← previous" ||
    txt === "next →" ||
    txt === "end" ||
    txt === "× end" ||
    /^\d+\s+minutes?\s+remaining$/i.test(txt)
  ) {
    return true;
  }
  return false;
}

export function isInvalidVmLabel(candidate: string): boolean {
  const c = candidate.trim();
  if (!c || c.length > 48) return true;
  if (/(ctrl|alt|shift|arrow|delete|escape|tab|enter|insert|f\d+|shortcut|keyboard|display|fullscreen|settings|help|end|next|previous)/i.test(c)) {
    return true;
  }
  return false;
}

export function expandCollapsedHints(): number {
  let expanded = 0;
  for (const doc of getDocumentCandidates()) {
    // 1. Native <details> hints
    const details = Array.from(doc.querySelectorAll<HTMLDetailsElement>("details:not([open])"));
    for (const d of details) {
      if (!isElementTrulyVisible(d)) continue;
      const summary = d.querySelector<HTMLElement>("summary");
      const txt = (summary?.textContent || d.textContent || "").toLowerCase();
      if (txt.includes("hint") || txt.includes("guidance") || txt.includes("expand")) {
        d.open = true;
        expanded += 1;
      }
    }

    // 2. Skillable expandable hint banners ("Expand this hint for guidance...")
    const clickables = Array.from(
      doc.querySelectorAll<HTMLElement>(
        "[aria-expanded='false'], .hint-header, .hintHeader, .expandable-header, button, [role='button'], div[class*='hint' i]"
      )
    );
    for (const el of clickables) {
      if (!isElementTrulyVisible(el)) continue;
      const txt = (el.textContent || "").trim();
      if (/^expand\s+this\s+hint/i.test(txt) || (el.getAttribute("aria-expanded") === "false" && /hint|guidance/i.test(txt))) {
        el.click();
        expanded += 1;
      }
    }
  }
  return expanded;
}

/**
 * Extracts clean command/code text from a Skillable <pre>, <code>, or inline Type Text chip,
 * stripping out embedded Skillable UI buttons ("Type", "Copy", SVG icons, sr-only tooltips)
 * so we NEVER extract garbage like "TypeCopysystemctl restart wazuh-dashboard".
 */
export function findScrollableInstructionsContainer(): HTMLElement | null {
  const root = getInstructionRoot();
  const candidates: HTMLElement[] = [];
  if (root instanceof HTMLElement) {
    candidates.push(root);
    let curr: HTMLElement | null = root.parentElement;
    while (curr && curr !== curr.ownerDocument.body) {
      candidates.push(curr);
      curr = curr.parentElement;
    }
    const innerScrollables = Array.from(root.querySelectorAll<HTMLElement>("div, section, main, article"));
    candidates.push(...innerScrollables);
  }
  for (const el of candidates) {
    if (!isElementTrulyVisible(el)) continue;
    const style = el.ownerDocument.defaultView?.getComputedStyle(el);
    const overflowY = style?.overflowY || "";
    if (
      el.scrollHeight > el.clientHeight + 40 &&
      (overflowY === "auto" || overflowY === "scroll" || el.scrollHeight > 600)
    ) {
      return el;
    }
  }
  return root instanceof HTMLElement ? root : null;
}

/**
 * Scrolls the entire Skillable instructions pane from top to bottom in viewport steps,
 * expanding every collapsed hint and triggering any lazy-rendered code blocks, textboxes,
 * and Check Your Work elements along the way, then restores scroll to the top.
 */
export async function scanEntireInstructionsPane(): Promise<{
  scrolledSteps: number;
  expandedHints: number;
  totalHeight: number;
}> {
  const container = findScrollableInstructionsContainer();
  let expandedHints = expandCollapsedHints();
  if (!container) {
    return { scrolledSteps: 0, expandedHints, totalHeight: 0 };
  }

  const origTop = container.scrollTop;
  const viewH = Math.max(250, container.clientHeight || 500);
  const stepH = Math.max(200, Math.floor(viewH * 0.8));
  let scrolledSteps = 0;

  container.scrollTop = 0;
  await new Promise((r) => setTimeout(r, 120));
  expandedHints += expandCollapsedHints();

  let pos = 0;
  // Re-read scrollHeight each iteration because expanding hints increases page height!
  while (pos < container.scrollHeight && scrolledSteps < 25) {
    pos += stepH;
    container.scrollTop = Math.min(pos, container.scrollHeight);
    scrolledSteps += 1;
    await new Promise((r) => setTimeout(r, 140));
    expandedHints += expandCollapsedHints();
  }

  // Return cleanly to original top so user isn't disoriented (individual actions scroll targets into view)
  container.scrollTop = origTop;
  return {
    scrolledSteps,
    expandedHints,
    totalHeight: container.scrollHeight,
  };
}

export function scrollInstructionsPaneBy(deltaY: number): { ok: boolean; scrollTop: number; scrollHeight: number } {
  const container = findScrollableInstructionsContainer();
  if (!container) {
    window.scrollBy(0, deltaY);
    return { ok: true, scrollTop: window.scrollY, scrollHeight: document.body.scrollHeight };
  }
  container.scrollTop = Math.max(0, Math.min(container.scrollHeight, container.scrollTop + deltaY));
  return { ok: true, scrollTop: container.scrollTop, scrollHeight: container.scrollHeight };
}

export function extractCleanCommandText(el: Element): string {
  const attrVal = el.getAttribute("data-type-text") || el.getAttribute("data-clipboard-text");
  if (attrVal && attrVal.trim()) {
    return attrVal.trim();
  }

  const clone = el.cloneNode(true) as HTMLElement;
  clone
    .querySelectorAll(
      "button, svg, .copy-button, .type-button, .copyButton, .typeButton, .btn, .sr-only, .visually-hidden, .tooltip, [aria-hidden='true']"
    )
    .forEach((child) => child.remove());

  let text = (clone.textContent || "").replace(/\u00A0/g, " ").trim();
  // Strip any residual Skillable inline button labels ("Type", "Copy", "TypeCopy", "bash Type Copy")
  text = text.replace(/^(?:(?:bash|sh|powershell|yaml|json|cmd)\s+)?(?:Type\s*Copy|Copy\s*Type|Type\s+text\s*:?|Type|Copy)(?=\s|[A-Za-z0-9./_~$#-])/i, "").trim();
  text = text.replace(/^(?:Type\s+Copy|Copy\s+Type)\s+/i, "").trim();
  return text;
}

function findNativeTypeButtonForCodeBlock(el: Element, counter: number): string | undefined {
  // Check inside el, or in el's parent wrapper (Skillable places a header bar with Type/Copy above <pre>)
  const containers = [el, el.parentElement, el.parentElement?.parentElement].filter(Boolean) as Element[];
  for (const box of containers) {
    // Avoid climbing too high to the whole pane
    if ((box.textContent || "").length > 1500) break;
    const btns = Array.from(box.querySelectorAll<HTMLElement>("button, [role='button'], a"));
    const typeBtn = btns.find((b) => {
      if (!isElementTrulyVisible(b)) return false;
      const lbl = `${b.textContent || ""} ${b.getAttribute("aria-label") || ""} ${b.getAttribute("title") || ""}`.trim();
      return /^(?:type|type\s+text)$/i.test(lbl) || /type\s*text/i.test(lbl);
    });
    if (typeBtn) {
      const idAttr = `lp-tb-${counter}`;
      typeBtn.setAttribute("data-labpilot-type-btn", idAttr);
      return `[data-labpilot-type-btn='${idAttr}']`;
    }
  }
  return undefined;
}

function isVerifySectionCheckbox(input: HTMLInputElement): boolean {
  if (input.disabled || input.readOnly) return true;
  const container = input.closest("section, div, form, fieldset");
  const nearbyText = (container?.parentElement?.textContent || container?.textContent || "").toLowerCase();
  if (nearbyText.includes("check your work")) return true;
  if (input.closest("[class*='check' i], [class*='verify' i], [class*='activity' i], [class*='score' i]")) {
    return true;
  }
  return false;
}

export function extractInstructionBlocks(): { blocks: DomInstructionBlock[]; rawText: string } {
  const root = getInstructionRoot();
  if (!root) {
    return { blocks: [], rawText: "" };
  }

  const blocks: DomInstructionBlock[] = [];
  const rawLines: string[] = [];
  const seen = new Set<string>();
  let order = 0;
  let inputCounter = 0;
  let typeBtnCounter = 0;

  const elements = root.querySelectorAll(
    "h1, h2, h3, h4, p, li, pre, code, table tr, button[data-type-text], [data-labpilot='type-text'], .typeText, .type-text, span.copyable, input[type='checkbox'], input[type='text'], input:not([type]), textarea"
  );

  // Check if this page contains dedicated Skillable <pre> code blocks (e.g., from expanded hints).
  // When dedicated <pre> blocks are present, inline chips inside prose sentences (like "port [8088]"
  // or summary chips "[sudo su] and [Passw0rd!]") are duplicates/constants and must NOT become extra tasks!
  const hasDedicatedCodeBlocks = Array.from(root.querySelectorAll("pre")).some(
    (p) => isElementTrulyVisible(p) && extractCleanCommandText(p).length > 0
  );

  for (const el of Array.from(elements)) {
    // CRITICAL: Skip hidden elements (e.g., inactive Skillable instruction pages in DOM!)
    if (!isElementTrulyVisible(el)) continue;
    if (isInsideHeaderOrFooterOrNav(el)) continue;

    const tag = el.tagName.toLowerCase();

    // Handle instruction text input boxes (e.g., "enter the Wazuh manager's IPv4 address into the following textbox")
    if (
      (tag === "input" && ((el as HTMLInputElement).type === "text" || !(el as HTMLInputElement).type)) ||
      tag === "textarea"
    ) {
      const input = el as HTMLInputElement | HTMLTextAreaElement;
      if (input.readOnly || input.disabled) continue;
      inputCounter += 1;
      const attrId = `lp-in-${inputCounter}`;
      input.setAttribute("data-labpilot-input-id", attrId);
      const selector = input.id ? `#${CSS.escape(input.id)}` : `[data-labpilot-input-id='${attrId}']`;
      const prevPrompt = blocks.length > 0 ? blocks[blocks.length - 1].text : "Enter observed lab value";
      const key = `txtin:${selector}`;
      if (seen.has(key)) continue;
      seen.add(key);
      order += 1;
      blocks.push({
        tag: "text_input",
        text: prevPrompt,
        isCode: false,
        isTypeText: false,
        isCheckbox: false,
        isTextInput: true,
        inputValue: input.value.trim(),
        checked: input.value.trim().length > 0,
        selector,
        order,
      });
      rawLines.push(`[INPUT:${input.value.trim() || "empty"}]`);
      continue;
    }

    // Handle instruction task checkboxes
    if (tag === "input" && (el as HTMLInputElement).type === "checkbox") {
      const input = el as HTMLInputElement;
      const labelEl =
        input.closest("label") ||
        (input.id ? el.ownerDocument.querySelector(`label[for='${CSS.escape(input.id)}']`) : null);
      const text = (labelEl?.textContent || input.getAttribute("aria-label") || "Checklist item").trim();
      const key = `chk:${text}`;
      if (seen.has(key)) continue;
      seen.add(key);
      order += 1;
      const isVerifyBox = isVerifySectionCheckbox(input);
      blocks.push({
        tag: "checkbox",
        text,
        isCode: false,
        isTypeText: false,
        isCheckbox: true,
        isVerifyCheckbox: isVerifyBox,
        checked: input.checked,
        selector: input.id
          ? `#${input.id}`
          : input.dataset.taskId
          ? `input[data-task-id='${input.dataset.taskId}']`
          : undefined,
        order,
      });
      rawLines.push(`[${input.checked ? "x" : " "}] ${text}`);
      continue;
    }

    // Handle Skillable "Type Text" interactive controls (data-type-text, .typeText, .type-text)
    if (
      el.hasAttribute("data-type-text") ||
      el.getAttribute("data-labpilot") === "type-text" ||
      el.classList.contains("typeText") ||
      el.classList.contains("type-text")
    ) {
      // Skip inline prose chips (like "port [8088]" or duplicate "[Passw0rd!]") when dedicated <pre> code blocks exist
      if (hasDedicatedCodeBlocks && el.closest("p, li") && !el.closest("pre")) {
        continue;
      }
      const text = extractCleanCommandText(el);
      if (!text || /^(type|copy)$/i.test(text) || /^\d{1,5}$/.test(text)) continue;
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

    // Skip nested code elements when parent pre/p/li captures them
    const parentTag = el.parentElement?.tagName.toLowerCase() ?? "";
    if (tag === "code" && (parentTag === "pre" || parentTag === "p" || parentTag === "li")) {
      continue;
    }

    const isCode = tag === "pre" || tag === "code";
    let rawTextStr = "";
    if (isCode) {
      rawTextStr = extractCleanCommandText(el);
    } else if ((tag === "p" || tag === "li") && el.querySelector("code")) {
      const clone = el.cloneNode(true) as HTMLElement;
      clone.querySelectorAll("button, svg, .copy-button, .type-button, .sr-only").forEach((n) => n.remove());
      clone.querySelectorAll("code").forEach((c) => {
        const val = extractCleanCommandText(c);
        if (val) c.textContent = `\`${val}\``;
      });
      rawTextStr = clone.textContent || "";
    } else {
      const clone = el.cloneNode(true) as HTMLElement;
      clone.querySelectorAll("button, svg, .copy-button, .type-button, .sr-only").forEach((n) => n.remove());
      rawTextStr = clone.textContent || "";
    }

    // CRITICAL: Preserve exact newlines inside multi-line <pre> scripts! Only collapse whitespace in prose.
    const text = isCode
      ? rawTextStr.replace(/\r\n/g, "\n").trim()
      : rawTextStr.replace(/\s+/g, " ").trim();
    if (!text) continue;
    const key = `${tag}:${text}`;
    if (seen.has(key)) continue;
    seen.add(key);

    let nativeTypeButtonSelector: string | undefined;
    if (isCode) {
      typeBtnCounter += 1;
      nativeTypeButtonSelector = findNativeTypeButtonForCodeBlock(el, typeBtnCounter);
    }

    order += 1;
    blocks.push({
      tag,
      text,
      isCode,
      isTypeText: false,
      isCheckbox: false,
      checked: false,
      nativeTypeButtonSelector,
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
  const vms: ResourceVmInfo[] = [];
  const seenNames = new Set<string>();

  for (const doc of getDocumentCandidates()) {
    const vmNodes = Array.from(
      doc.querySelectorAll<HTMLElement>(
        "[data-labpilot='vm-item'], .vm-resource-item, .machine-list-item, .virtualMachine, .machine, [data-machine-name]"
      )
    );

    for (const node of vmNodes) {
      const name = (
        node.dataset.vmName ||
        node.dataset.machineName ||
        node.querySelector("[data-labpilot='vm-name'], .vm-name, .machine-name, h3, h4, strong")?.textContent ||
        ""
      )
        .replace(/[⌄▾▼▸►]+$/g, "")
        .trim();
      if (!name || isInvalidVmLabel(name) || seenNames.has(name.toLowerCase())) continue;
      seenNames.add(name.toLowerCase());

      const osAttr = (node.dataset.vmOs || node.textContent || "").toLowerCase();
      const osType: ResourceVmInfo["osType"] =
        osAttr.includes("linux") || osAttr.includes("ubuntu") || osAttr.includes("centos") || osAttr.includes("kali")
          ? "linux"
          : osAttr.includes("win") || osAttr.includes("srv") || osAttr.includes("server") || osAttr.includes("dc") || osAttr.includes("hyper-v")
          ? "windows"
          : "unknown";

      const username =
        node.dataset.vmUser ||
        node.querySelector("[data-labpilot='vm-user'], .username")?.textContent?.trim() ||
        undefined;
      const hasCredentials = Boolean(
        node.dataset.hasCredentials === "true" ||
          node.querySelector("[data-labpilot='vm-password'], [data-labpilot='type-password'], .credential-password, .password, .typeText")
      );
      const isActive =
        node.classList.contains("active") ||
        node.classList.contains("selected") ||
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
  }

  return vms;
}

/**
 * Retrieves lab-supplied password ONLY transiently in memory for immediate guest login.
 * Works on both the simulator and live Skillable Resources tab DOM structures.
 */
export function lookupTransientVmCredential(vmName: string): {
  username: string | null;
  password: string | null;
  hasTypeTextControl: boolean;
} {
  for (const doc of getDocumentCandidates()) {
    const vmNodes = Array.from(
      doc.querySelectorAll<HTMLElement>(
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
      if (
        name.toLowerCase() === vmName.toLowerCase() ||
        vmName === "current_lab_vm" ||
        vmNodes.length === 1
      ) {
        const user =
          node.dataset.vmUser ||
          node.querySelector("[data-labpilot='vm-user'], .username")?.textContent?.trim() ||
          null;
        const pwdEl = node.querySelector<HTMLElement>(
          "[data-labpilot='vm-password'], .credential-password, .passwordValue, [data-secret-value]"
        );
        const pwd = pwdEl?.dataset.secretValue || pwdEl?.textContent?.trim() || null;
        const typeCtrl = node.querySelector<HTMLElement>(
          "[data-labpilot='type-password'], .typeText, button[title*='Type' i], [aria-label*='Type' i]"
        );
        return {
          username: user,
          password: pwd,
          hasTypeTextControl: Boolean(typeCtrl),
        };
      }
    }

    // Fallback for live Skillable Resources text layout ("Username: Administrator / Password: ...")
    const allText = doc.body?.innerText || "";
    const pwdMatch = allText.match(/Password\s*[:\t ]+([^\s\r\n]{4,64})/i);
    const userMatch = allText.match(/User\s*name\s*[:\t ]+([^\s\r\n]{2,64})/i);
    if (pwdMatch) {
      return {
        username: userMatch ? userMatch[1].trim() : null,
        password: pwdMatch[1].trim(),
        hasTypeTextControl: Boolean(
          doc.querySelector("[data-labpilot='type-password'], .typeText[title*='Password' i], button[title*='Type Password' i]")
        ),
      };
    }
  }
  return { username: null, password: null, hasTypeTextControl: false };
}

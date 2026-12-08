export interface KeySpec {
  key: string;
  code: string;
  windowsVirtualKeyCode: number;
  text?: string;
}

const SPECIAL_KEYS: Record<string, KeySpec> = {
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
  Meta: { key: "Meta", code: "MetaLeft", windowsVirtualKeyCode: 91 },
};

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export class CdpController {
  private attachedTabId: number | null = null;
  private heldKeys: KeySpec[] = [];
  private mousePressedAt: { x: number; y: number; button: "left" | "right" | "middle" } | null = null;
  private aborted = false;

  get isAttached(): boolean {
    return this.attachedTabId !== null;
  }

  get tabId(): number | null {
    return this.attachedTabId;
  }

  resetAbort(): void {
    this.aborted = false;
  }

  markDetached(tabId: number): void {
    if (this.attachedTabId === tabId) {
      this.attachedTabId = null;
      this.heldKeys = [];
      this.mousePressedAt = null;
    }
  }

  async attach(tabId: number): Promise<void> {
    if (this.attachedTabId === tabId) return;
    if (this.attachedTabId !== null) {
      await this.detach();
    }
    await new Promise<void>((resolve, reject) => {
      chrome.debugger.attach({ tabId }, "1.3", () => {
        if (chrome.runtime.lastError) {
          reject(new Error(chrome.runtime.lastError.message));
        } else {
          this.attachedTabId = tabId;
          this.aborted = false;
          resolve();
        }
      });
    });
  }

  async detach(): Promise<void> {
    if (this.attachedTabId === null) return;
    const targetTab = this.attachedTabId;
    this.attachedTabId = null;
    this.heldKeys = [];
    this.mousePressedAt = null;
    await new Promise<void>((resolve) => {
      chrome.debugger.detach({ tabId: targetTab }, () => {
        // Ignore lastError if already detached
        void chrome.runtime.lastError;
        resolve();
      });
    });
  }

  async emergencyReleaseAndDetach(): Promise<void> {
    this.aborted = true;
    const tabId = this.attachedTabId;
    if (tabId !== null) {
      try {
        if (this.mousePressedAt) {
          await this.sendRaw(tabId, "Input.dispatchMouseEvent", {
            type: "mouseReleased",
            x: this.mousePressedAt.x,
            y: this.mousePressedAt.y,
            button: this.mousePressedAt.button,
            clickCount: 1,
          });
        }
        for (const k of [...this.heldKeys].reverse()) {
          await this.sendRaw(tabId, "Input.dispatchKeyEvent", {
            type: "keyUp",
            key: k.key,
            code: k.code,
            windowsVirtualKeyCode: k.windowsVirtualKeyCode,
          });
        }
      } catch {
        // Best-effort key release before detach
      }
    }
    this.heldKeys = [];
    this.mousePressedAt = null;
    await this.detach();
  }

  private async send(method: string, params: Record<string, unknown> = {}): Promise<any> {
    if (this.aborted) {
      throw new Error("Input dispatch cancelled by emergency stop.");
    }
    if (this.attachedTabId === null) {
      throw new Error("CDP debugger is not attached to any laboratory tab.");
    }
    return this.sendRaw(this.attachedTabId, method, params);
  }

  private sendRaw(tabId: number, method: string, params: Record<string, unknown>): Promise<any> {
    return new Promise((resolve, reject) => {
      chrome.debugger.sendCommand({ tabId }, method, params, (result) => {
        if (chrome.runtime.lastError) {
          reject(new Error(chrome.runtime.lastError.message));
        } else {
          resolve(result);
        }
      });
    });
  }

  async moveMouse(x: number, y: number): Promise<void> {
    await this.send("Input.dispatchMouseEvent", {
      type: "mouseMoved",
      x,
      y,
      button: "none",
    });
  }

  async click(
    x: number,
    y: number,
    options: { button?: "left" | "right" | "middle"; clickCount?: number } = {}
  ): Promise<void> {
    const button = options.button ?? "left";
    const clickCount = options.clickCount ?? 1;

    await this.moveMouse(x, y);
    await sleep(30);

    for (let i = 1; i <= clickCount; i++) {
      this.mousePressedAt = { x, y, button };
      await this.send("Input.dispatchMouseEvent", {
        type: "mousePressed",
        x,
        y,
        button,
        clickCount: i,
      });
      await sleep(35);
      await this.send("Input.dispatchMouseEvent", {
        type: "mouseReleased",
        x,
        y,
        button,
        clickCount: i,
      });
      this.mousePressedAt = null;
      if (i < clickCount) await sleep(55);
    }
  }

  async drag(fromX: number, fromY: number, toX: number, toY: number, steps = 10): Promise<void> {
    await this.moveMouse(fromX, fromY);
    this.mousePressedAt = { x: fromX, y: fromY, button: "left" };
    await this.send("Input.dispatchMouseEvent", {
      type: "mousePressed",
      x: fromX,
      y: fromY,
      button: "left",
      clickCount: 1,
    });
    for (let i = 1; i <= steps; i++) {
      const nx = fromX + ((toX - fromX) * i) / steps;
      const ny = fromY + ((toY - fromY) * i) / steps;
      await this.send("Input.dispatchMouseEvent", {
        type: "mouseMoved",
        x: nx,
        y: ny,
        button: "left",
        buttons: 1,
      });
      await sleep(20);
    }
    await this.send("Input.dispatchMouseEvent", {
      type: "mouseReleased",
      x: toX,
      y: toY,
      button: "left",
      clickCount: 1,
    });
    this.mousePressedAt = null;
  }

  async scroll(x: number, y: number, deltaX: number, deltaY: number): Promise<void> {
    await this.moveMouse(x, y);
    await sleep(40);
    // Dispatch smooth incremental wheel ticks so guest OS browsers/windows reliably scroll
    const steps = 3;
    const stepX = Math.round(deltaX / steps);
    const stepY = Math.round(deltaY / steps);
    for (let i = 0; i < steps; i++) {
      await this.send("Input.dispatchMouseEvent", {
        type: "mouseWheel",
        x,
        y,
        deltaX: stepX,
        deltaY: stepY,
      });
      await sleep(70);
    }
  }

  async pressKey(keyName: string): Promise<void> {
    const spec = SPECIAL_KEYS[keyName] ?? this.charToKeySpec(keyName);
    this.heldKeys.push(spec);
    await this.send("Input.dispatchKeyEvent", {
      type: "rawKeyDown",
      key: spec.key,
      code: spec.code,
      windowsVirtualKeyCode: spec.windowsVirtualKeyCode,
      nativeVirtualKeyCode: spec.windowsVirtualKeyCode,
    });
    if (spec.text) {
      await this.send("Input.dispatchKeyEvent", {
        type: "char",
        text: spec.text,
        key: spec.key,
        code: spec.code,
        windowsVirtualKeyCode: spec.windowsVirtualKeyCode,
      });
    }
    await sleep(20);
    await this.send("Input.dispatchKeyEvent", {
      type: "keyUp",
      key: spec.key,
      code: spec.code,
      windowsVirtualKeyCode: spec.windowsVirtualKeyCode,
      nativeVirtualKeyCode: spec.windowsVirtualKeyCode,
    });
    this.heldKeys = this.heldKeys.filter((k) => k !== spec);
  }

  async pressKeyCombo(keys: string[]): Promise<void> {
    const specs = keys.map((k) => SPECIAL_KEYS[k] ?? this.charToKeySpec(k));
    let modifiers = 0;
    for (const s of specs) {
      if (s.key === "Alt") modifiers |= 1;
      if (s.key === "Control") modifiers |= 2;
      if (s.key === "Meta") modifiers |= 4;
      if (s.key === "Shift") modifiers |= 8;
    }

    for (const s of specs) {
      this.heldKeys.push(s);
      await this.send("Input.dispatchKeyEvent", {
        type: "rawKeyDown",
        key: s.key,
        code: s.code,
        windowsVirtualKeyCode: s.windowsVirtualKeyCode,
        modifiers,
      });
      await sleep(20);
    }

    for (const s of [...specs].reverse()) {
      await this.send("Input.dispatchKeyEvent", {
        type: "keyUp",
        key: s.key,
        code: s.code,
        windowsVirtualKeyCode: s.windowsVirtualKeyCode,
        modifiers,
      });
      this.heldKeys = this.heldKeys.filter((k) => k !== s);
      await sleep(15);
    }
  }

  /**
   * Types text reliably into streamed remote desktops using character-by-character
   * keyDown/char/keyUp with explicit ShiftLeft press/release for uppercase & shifted symbols
   * (e.g., Passw0rd!) so HTML5 RDP/VNC/Hyper-V keyboard handlers never drop Shift.
   */
  async typeText(text: string, charDelayMs = 32): Promise<void> {
    const shiftSpec = SPECIAL_KEYS.Shift;
    for (const ch of text) {
      if (this.aborted) {
        throw new Error("Text typing cancelled by emergency stop.");
      }
      if (ch === "\n" || ch === "\r") {
        await this.pressKey("Enter");
        continue;
      }
      const spec = this.charToKeySpec(ch);
      const isShift = /[A-Z~!@#$%^&*()_+{}|:"<>?]/.test(ch);
      const modifiers = isShift ? 8 : 0;

      if (isShift) {
        this.heldKeys.push(shiftSpec);
        await this.send("Input.dispatchKeyEvent", {
          type: "rawKeyDown",
          key: shiftSpec.key,
          code: shiftSpec.code,
          windowsVirtualKeyCode: shiftSpec.windowsVirtualKeyCode,
          modifiers: 8,
        });
      }

      await this.send("Input.dispatchKeyEvent", {
        type: "rawKeyDown",
        key: ch,
        code: spec.code,
        windowsVirtualKeyCode: spec.windowsVirtualKeyCode,
        modifiers,
      });
      await this.send("Input.dispatchKeyEvent", {
        type: "char",
        text: ch,
        unmodifiedText: ch,
        key: ch,
        code: spec.code,
        windowsVirtualKeyCode: spec.windowsVirtualKeyCode,
        modifiers,
      });
      await this.send("Input.dispatchKeyEvent", {
        type: "keyUp",
        key: ch,
        code: spec.code,
        windowsVirtualKeyCode: spec.windowsVirtualKeyCode,
        modifiers,
      });

      if (isShift) {
        await this.send("Input.dispatchKeyEvent", {
          type: "keyUp",
          key: shiftSpec.key,
          code: shiftSpec.code,
          windowsVirtualKeyCode: shiftSpec.windowsVirtualKeyCode,
          modifiers: 0,
        });
        this.heldKeys = this.heldKeys.filter((k) => k !== shiftSpec);
      }

      if (charDelayMs > 0) await sleep(charDelayMs);
    }
  }

  async captureScreenshotPng(): Promise<string> {
    if (this.attachedTabId !== null) {
      const res = await this.send("Page.captureScreenshot", { format: "png" });
      if (res?.data) {
        return `data:image/png;base64,${res.data}`;
      }
    }
    throw new Error("Cannot capture CDP screenshot when debugger is not attached.");
  }

  private charToKeySpec(ch: string): KeySpec {
    const upper = ch.toUpperCase();
    const codePoint = upper.charCodeAt(0);
    if (codePoint >= 65 && codePoint <= 90) {
      return { key: ch, code: `Key${upper}`, windowsVirtualKeyCode: codePoint, text: ch };
    }
    if (codePoint >= 48 && codePoint <= 57) {
      return { key: ch, code: `Digit${ch}`, windowsVirtualKeyCode: codePoint, text: ch };
    }
    const punctuationMap: Record<string, [string, number]> = {
      " ": ["Space", 32],
      "-": ["Minus", 189],
      "_": ["Minus", 189],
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
      "\"": ["Quote", 222],
      "[": ["BracketLeft", 219],
      "{": ["BracketLeft", 219],
      "]": ["BracketRight", 221],
      "}": ["BracketRight", 221],
      "`": ["Backquote", 192],
      "~": ["Backquote", 192],
      "!": ["Digit1", 49],
      "@": ["Digit2", 50],
      "#": ["Digit3", 51],
      "$": ["Digit4", 52],
      "%": ["Digit5", 53],
      "^": ["Digit6", 54],
      "&": ["Digit7", 55],
      "*": ["Digit8", 56],
      "(": ["Digit9", 57],
      ")": ["Digit0", 48],
    };
    const mapped = punctuationMap[ch];
    if (mapped) {
      return { key: ch, code: mapped[0], windowsVirtualKeyCode: mapped[1], text: ch };
    }
    return { key: ch, code: "", windowsVirtualKeyCode: ch.charCodeAt(0), text: ch };
  }
}

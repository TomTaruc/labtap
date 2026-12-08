import { beforeEach, describe, expect, it, vi } from "vitest";
import { AutomationEngine } from "../../src/background/automationEngine";
import type { LabSnapshot } from "../../src/shared/types";

describe("AutomationEngine integration (service worker restart + Page 3 workflow)", () => {
  let storageData: Record<string, unknown>;
  let pageState: {
    page: number;
    settingsOpen: boolean;
    hasTextSize: boolean;
    hasColorMode: boolean;
  };

  function buildLabSnapshot(): LabSnapshot {
    return {
      supported: true,
      tabId: 42,
      url: "https://labclient.labondemand.com/lab/123",
      labTitle: "Cengage Virtual Lab - Hyper-V Connectivity Check",
      currentPage: pageState.page,
      totalPages: 11,
      hasNextPage: pageState.page < 11,
      hasPrevPage: pageState.page > 1,
      pageSignature: `p${pageState.page}:sig`,
      remainingTime: "01:28:10",
      remainingMinutes: 88,
      connectionStatus: "connected",
      activeTab: "instructions",
      activeVm: "SRV-01",
      availableVms: [
        { name: "SRV-01", osType: "windows", username: "Administrator", hasCredentials: true, isActive: true },
      ],
      instructionsPaneVisible: !pageState.settingsOpen,
      settingsDialogOpen: pageState.settingsOpen,
      hasTextSizeOption: pageState.settingsOpen && pageState.hasTextSize,
      hasColorModeOption: pageState.settingsOpen && pageState.hasColorMode,
      instructionText:
        pageState.page === 3
          ? "Click the Settings gear in the instructions pane to view text-size and color-mode options. Leave optional settings unchanged, close Settings, and click Next."
          : "Page 4: Sign in to SRV-01 and open PowerShell.",
      instructionBlocks:
        pageState.page === 3
          ? [
              {
                tag: "p",
                text: "Click the Settings gear in the instructions pane to view text-size and color-mode options.",
                isCode: false,
                isTypeText: false,
                isCheckbox: false,
                checked: false,
                order: 1,
              },
              {
                tag: "p",
                text: "Leave optional settings unchanged, close Settings, and click Next.",
                isCode: false,
                isTypeText: false,
                isCheckbox: false,
                checked: false,
                order: 2,
              },
            ]
          : [
              {
                tag: "p",
                text: "Open PowerShell on SRV-01.",
                isCode: false,
                isTypeText: false,
                isCheckbox: false,
                checked: false,
                order: 1,
              },
            ],
      desktopSurface: {
        detected: true,
        renderType: "canvas",
        selector: "#vmCanvas",
        viewportRect: { x: 0, y: 40, width: 800, height: 600 },
        iframeOffsetX: 0,
        iframeOffsetY: 0,
        intrinsicWidth: 800,
        intrinsicHeight: 600,
        devicePixelRatio: 1,
        browserZoom: 1,
        viewportWidth: 1280,
        viewportHeight: 800,
        letterbox: { offsetX: 0, offsetY: 0, contentWidth: 800, contentHeight: 600 },
        calibratedAt: new Date().toISOString(),
      },
      capturedAt: new Date().toISOString(),
    };
  }

  beforeEach(() => {
    storageData = {};
    pageState = { page: 3, settingsOpen: false, hasTextSize: true, hasColorMode: true };

    vi.stubGlobal(
      "fetch",
      vi.fn().mockRejectedValue(new Error("Backend offline in unit test"))
    );

    vi.stubGlobal("chrome", {
      runtime: { lastError: undefined },
      storage: {
        local: {
          get: vi.fn(async (keys: string[]) => {
            const out: Record<string, unknown> = {};
            for (const k of keys) if (k in storageData) out[k] = storageData[k];
            return out;
          }),
          set: vi.fn(async (obj: Record<string, unknown>) => {
            Object.assign(storageData, obj);
          }),
        },
      },
      tabs: {
        query: vi.fn(async () => [{ id: 42, url: "https://labclient.labondemand.com/lab/123" }]),
        get: vi.fn(async (id: number) => ({ id, url: "https://labclient.labondemand.com/lab/123" })),
        sendMessage: vi.fn((_tabId: number, msg: any, cb: (r: any) => void) => {
          if (msg.type === "GET_LAB_SNAPSHOT") {
            cb({ ok: true, snapshot: buildLabSnapshot() });
          } else if (msg.type === "EXECUTE_DOM_CLICK") {
            if (String(msg.selector).includes("settings-gear")) {
              pageState.settingsOpen = true;
              cb({ ok: true });
            } else if (String(msg.selector).includes("settings-close")) {
              pageState.settingsOpen = false;
              cb({ ok: true });
            } else if (String(msg.selector).includes("next-page")) {
              pageState.page += 1;
              cb({ ok: true });
            } else {
              cb({ ok: false, error: "Unknown selector" });
            }
          } else if (msg.type === "CAPTURE_DESKTOP_CANVAS") {
            cb({ ok: false });
          } else {
            cb({ ok: true });
          }
        }),
      },
      debugger: {
        attach: vi.fn((_target: any, _ver: string, cb: () => void) => cb()),
        detach: vi.fn((_target: any, cb: () => void) => cb()),
        sendCommand: vi.fn((_target: any, _m: string, _p: any, cb: (r: any) => void) => cb({})),
      },
    });
  });

  it("executes all 4 Page 3 Settings steps sequentially, verifies each, and advances to Page 4 without attaching CDP", async () => {
    const engine = new AutomationEngine();
    await engine.hydrate();

    // Backend offline must report connected: false accurately
    expect(engine.getSnapshot().backend.connected).toBe(false);

    // Execute 4 single steps on Page 3
    await engine.executeSingleStep(42); // 1. Open Settings
    expect(pageState.settingsOpen).toBe(true);

    await engine.executeSingleStep(42); // 2. Verify text-size & color-mode options
    expect(pageState.settingsOpen).toBe(true);

    await engine.executeSingleStep(42); // 3. Close Settings
    expect(pageState.settingsOpen).toBe(false);

    await engine.executeSingleStep(42); // 4. Click Next -> Page 4
    expect(pageState.page).toBe(4);

    const snap = engine.getSnapshot();
    expect(snap.tasks.filter((t) => t.status === "verified")).toHaveLength(4);
    expect(snap.debuggerAttached).toBe(false); // Never touched VM canvas or login!
  });

  it("restores checkpoint safely into PAUSED state after a simulated service worker restart", async () => {
    storageData["labpilot_checkpoint_v1"] = {
      state: "EXECUTING",
      mode: "FULL_AUTOMATION",
      sessionId: "sess_prev123",
      tasks: [],
      logs: [],
      pagesProcessed: [3],
    };

    const restartedEngine = new AutomationEngine();
    await restartedEngine.hydrate();
    const snap = restartedEngine.getSnapshot();
    expect(snap.state).toBe("PAUSED");
    expect(snap.sessionId).toBe("sess_prev123");
  });
});

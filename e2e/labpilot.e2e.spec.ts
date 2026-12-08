import { test, expect, chromium, type BrowserContext, type Page } from "@playwright/test";
import { spawn, type ChildProcess } from "node:child_process";
import { readFileSync, existsSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = resolve(__dirname, "..");
const extDistDir = resolve(rootDir, "extension/dist");
const backendDir = resolve(rootDir, "backend");
const simulatorScript = resolve(rootDir, "simulator/server.mjs");

async function waitForHttpOk(url: string, timeoutMs = 20_000): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const resp = await fetch(url);
      if (resp.ok) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error(`Timed out waiting for ${url}`);
}

test.describe("LabPilot Real Chrome Extension + Backend + Simulator E2E", () => {
  let simProc: ChildProcess;
  let backendProc: ChildProcess;
  let context: BrowserContext;
  let extensionId: string;
  let backendToken: string;

  test.beforeAll(async () => {
    expect(existsSync(resolve(extDistDir, "manifest.json"))).toBe(true);

    // 1. Start Local Skillable Lab Simulator on 127.0.0.1:4173
    simProc = spawn(process.execPath, [simulatorScript], {
      cwd: rootDir,
      stdio: "pipe",
    });
    await waitForHttpOk("http://127.0.0.1:4173/");

    // 2. Start Real Python FastAPI Backend on 127.0.0.1:8765
    const venvPython = resolve(backendDir, ".venv/Scripts/python.exe");
    backendProc = spawn(venvPython, ["-m", "app.main"], {
      cwd: backendDir,
      stdio: "pipe",
    });
    await waitForHttpOk("http://127.0.0.1:8765/health", 30_000);

    const tokenFile = resolve(backendDir, ".labpilot_token");
    expect(existsSync(tokenFile)).toBe(true);
    backendToken = readFileSync(tokenFile, "utf-8").trim();

    // 3. Launch Playwright Chromium with the unpacked production LabPilot extension
    // (Chrome 137+ branded builds disable --load-extension CLI; Playwright Chromium supports --load-extension cleanly)
    context = await chromium.launchPersistentContext("", {
      headless: false,
      args: [
        `--disable-extensions-except=${extDistDir}`,
        `--load-extension=${extDistDir}`,
        "--no-first-run",
        "--no-default-browser-check",
      ],
    });

    // Discover MV3 service worker & extension ID
    let [sw] = context.serviceWorkers();
    if (!sw) {
      sw = await context.waitForEvent("serviceworker", { timeout: 15_000 });
    }
    extensionId = new URL(sw.url()).host;
    expect(extensionId).toMatch(/^[a-p]{32}$/);
  });

  test.afterAll(async () => {
    if (context) await context.close();
    if (backendProc && !backendProc.killed) backendProc.kill();
    if (simProc && !simProc.killed) simProc.kill();
  });

  test("End-to-end: Page 3 Settings Acceptance Scenario + Page 4 CDP Guest Login & PowerShell + Page 5 Multi-VM + Report", async () => {
    const errors: string[] = [];

    // Open simulator lab on Page 3 of 11 (Administrator login visible on canvas)
    const labPage = await context.newPage();
    labPage.on("pageerror", (e) => errors.push(`labPage: ${e.message}`));
    await labPage.goto("http://127.0.0.1:4173/?page=3", { waitUntil: "domcontentloaded" });
    await expect(labPage.locator("#pageIndicator")).toHaveText("Page 3 of 11");

    // Open LabPilot Side Panel UI in a second tab (so Playwright can inspect & click UI directly while driving the lab tab!)
    const panelPage: Page = await context.newPage();
    panelPage.on("pageerror", (e) => errors.push(`panelPage: ${e.message}`));
    await panelPage.goto(`chrome-extension://${extensionId}/sidepanel.html`, { waitUntil: "domcontentloaded" });

    // Configure the live backend token in Settings modal
    await panelPage.getByTestId("open-settings-btn").click();
    await panelPage.locator("#lp-backend-token").fill(backendToken);
    await panelPage.getByRole("button", { name: "Test Provider Connection" }).click();
    await expect(panelPage.getByText("Connected", { exact: false })).toBeVisible();
    await panelPage.getByRole("button", { name: "Save Settings" }).click();

    // Bring lab tab to front so activeTab / query finds it, then refresh via service worker message using lab tab ID
    const labTabId = await panelPage.evaluate(async () => {
      const tabs = await chrome.tabs.query({ url: "http://127.0.0.1:4173/*" });
      return tabs[0]?.id ?? null;
    });
    expect(labTabId).not.toBeNull();

    // Verify backend status shows Connected & RapidOCR
    await expect(panelPage.getByTestId("backend-status-val")).toContainText("Connected (v1.0.0)");

    // Sync LabPilot to the simulator tab and verify Page 3 detection
    const initialSnap = await panelPage.evaluate(async (tabId) => {
      return await new Promise<any>((resolve) =>
        chrome.runtime.sendMessage({ type: "GET_STATE", tabId }, resolve)
      );
    }, labTabId);

    expect(initialSnap.ok).toBe(true);
    expect(initialSnap.snapshot.lab.supported).toBe(true);
    expect(initialSnap.snapshot.lab.currentPage).toBe(3);
    expect(initialSnap.snapshot.lab.desktopSurface.detected).toBe(true);
    expect(initialSnap.snapshot.lab.desktopSurface.renderType).toBe("canvas");

    // =========================================================================
    // ACCEPTANCE SCENARIO (Section 11): Page 3 of 11 — Display Settings without VM Login
    // =========================================================================
    // Step 1: Open Settings dialog
    await panelPage.evaluate(async (tabId) => {
      return await new Promise<any>((resolve) =>
        chrome.runtime.sendMessage({ type: "EXECUTE_NEXT_STEP", tabId }, resolve)
      );
    }, labTabId);
    await expect(labPage.locator("#settingsDialog")).toBeVisible();

    // Step 2: Verify text-size & color-mode options (leave optional settings unchanged)
    await panelPage.evaluate(async (tabId) => {
      return await new Promise<any>((resolve) =>
        chrome.runtime.sendMessage({ type: "EXECUTE_NEXT_STEP", tabId }, resolve)
      );
    }, labTabId);
    expect(await labPage.locator("#textSizeSelect").inputValue()).toBe("medium");
    expect(await labPage.locator("#colorModeSelect").inputValue()).toBe("light");

    // Step 3: Close Settings dialog
    await panelPage.evaluate(async (tabId) => {
      return await new Promise<any>((resolve) =>
        chrome.runtime.sendMessage({ type: "EXECUTE_NEXT_STEP", tabId }, resolve)
      );
    }, labTabId);
    await expect(labPage.locator("#settingsDialog")).toBeHidden();

    // Step 4: Click Next -> verify page increases to 4 of 11
    await panelPage.evaluate(async (tabId) => {
      return await new Promise<any>((resolve) =>
        chrome.runtime.sendMessage({ type: "EXECUTE_NEXT_STEP", tabId }, resolve)
      );
    }, labTabId);
    await expect(labPage.locator("#pageIndicator")).toHaveText("Page 4 of 11");

    // CRITICAL ASSERTION: SRV-01 MUST NOT have been logged in during Page 3!
    const vmStateAfterPage3 = await labPage.evaluate(() => (window as any).__SIM_VM__.getState("SRV-01"));
    expect(vmStateAfterPage3.loggedIn).toBe(false);

    // =========================================================================
    // PAGE 4 OF 11: Real CDP Mouse + Keyboard Guest OS Automation on Canvas VM
    // =========================================================================
    await labPage.bringToFront();

    // Reanalyze Page 4 (backend OpenCV + RapidOCR inspects the canvas & detects login_screen!)
    const p4Plan = await panelPage.evaluate(async (tabId) => {
      return await new Promise<any>((resolve) =>
        chrome.runtime.sendMessage({ type: "REANALYZE_SCREEN", tabId }, resolve)
      );
    }, labTabId);
    expect(p4Plan.snapshot.screenState).toBe("login_screen");
    expect(p4Plan.snapshot.tasks.some((t: any) => t.instructionPage === 4 && t.requiredAction === "login_vm")).toBe(true);

    // Execute Page 4 Step 1: Sign in to SRV-01 via real CDP click + lab credential + Enter
    await panelPage.evaluate(async (tabId) => {
      return await new Promise<any>((resolve) =>
        chrome.runtime.sendMessage({ type: "EXECUTE_NEXT_STEP", tabId }, resolve)
      );
    }, labTabId);

    const vmAfterLogin = await labPage.evaluate(() => (window as any).__SIM_VM__.getState("SRV-01"));
    expect(vmAfterLogin.loggedIn).toBe(true);

    // Execute remaining Page 4 steps: Open PowerShell on canvas -> Run `hostname` via CDP -> Check checkbox -> Next
    for (let i = 0; i < 4; i++) {
      await panelPage.evaluate(async (tabId) => {
        return await new Promise<any>((resolve) =>
          chrome.runtime.sendMessage({ type: "EXECUTE_NEXT_STEP", tabId }, resolve)
        );
      }, labTabId);
    }

    const vmAfterCmd = await labPage.evaluate(() => (window as any).__SIM_VM__.getState("SRV-01"));
    expect(vmAfterCmd.terminalOpen).toBe(true);
    expect(vmAfterCmd.terminalLines.some((l: string) => l.includes("SRV-01"))).toBe(true);
    await expect(labPage.locator("#pageIndicator")).toHaveText("Page 5 of 11");

    // =========================================================================
    // PAGE 5 OF 11: Multi-VM Switch to LINUX-02 via Resources Tab
    // =========================================================================
    await panelPage.evaluate(async (tabId) => {
      return await new Promise<any>((resolve) =>
        chrome.runtime.sendMessage({ type: "REANALYZE_SCREEN", tabId }, resolve)
      );
    }, labTabId);
    await panelPage.evaluate(async (tabId) => {
      return await new Promise<any>((resolve) =>
        chrome.runtime.sendMessage({ type: "EXECUTE_NEXT_STEP", tabId }, resolve)
      );
    }, labTabId);

    const activeVmOnPage5 = await labPage.evaluate(() => (window as any).__SIM_VM__.getActiveVm());
    expect(activeVmOnPage5).toBe("LINUX-02");

    // =========================================================================
    // EMERGENCY STOP + COMPLETION REPORT VERIFICATION
    // =========================================================================
    const stopped = await panelPage.evaluate(async () => {
      return await new Promise<any>((resolve) =>
        chrome.runtime.sendMessage({ type: "STOP_AUTOMATION", emergency: true, reason: "E2E emergency stop check" }, resolve)
      );
    });
    expect(stopped.snapshot.state).toBe("STOPPED");
    expect(stopped.snapshot.debuggerAttached).toBe(false);
    expect(stopped.snapshot.report).not.toBeNull();
    expect(stopped.snapshot.report.verifiedCount).toBeGreaterThanOrEqual(8);

    // Ensure no credentials leaked anywhere in activity logs or report
    const serialized = JSON.stringify(stopped.snapshot);
    expect(serialized).not.toContain("LabPass!2026");
    expect(serialized).not.toContain("LinuxLab#99");
    expect(errors).toEqual([]);
  });
});

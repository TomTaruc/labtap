import { AutomationEngine } from "./automationEngine";
import type { AutomationMode, EngineSnapshot, ExtensionSettings } from "../shared/types";

function broadcastSnapshot(snapshot: EngineSnapshot): void {
  chrome.runtime.sendMessage({ type: "ENGINE_SNAPSHOT", snapshot }).catch(() => {
    // Side panel may not be open; ignore cleanly
  });
}

const engine = new AutomationEngine(broadcastSnapshot);
const readyPromise = engine.hydrate();

// Open side panel when clicking extension toolbar action
chrome.sidePanel?.setPanelBehavior?.({ openPanelOnActionClick: true }).catch(() => {});

// Periodic health check & keepalive alarm
chrome.runtime.onInstalled.addListener(() => {
  chrome.alarms?.create?.("labpilot_health_check", { periodInMinutes: 1 });
});

chrome.alarms?.onAlarm?.addListener((alarm) => {
  if (alarm.name === "labpilot_health_check") {
    void engine.checkBackendHealth();
  }
});

// Emergency stop keyboard shortcut (Ctrl+Shift+X)
chrome.commands?.onCommand?.addListener((command) => {
  if (command === "emergency-stop") {
    void engine.stop("Emergency stop keyboard shortcut triggered", true);
    chrome.notifications?.create?.("labpilot_emergency_stop", {
      type: "basic",
      iconUrl: "icons/icon48.png",
      title: "LabPilot Emergency Stop",
      message: "Automation halted, inputs released, and debugger detached safely.",
    });
  }
});

// Cleanly react if Chrome or the user detaches the debugger bar
chrome.debugger?.onDetach?.addListener((source, reason) => {
  if (typeof source.tabId === "number") {
    engine.handleDebuggerDetached(source.tabId, reason);
  }
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  const handle = async () => {
    await readyPromise;

    switch (message?.type) {
      case "GET_STATE":
        await engine.refreshActiveLab(message.tabId);
        return { ok: true, snapshot: engine.getSnapshot(), settings: engine.getSettings() };

      case "REFRESH_LAB":
        await engine.refreshActiveLab(message.tabId);
        return { ok: true, snapshot: engine.getSnapshot() };

      case "CHECK_BACKEND":
        await engine.checkBackendHealth();
        return { ok: true, snapshot: engine.getSnapshot() };

      case "SET_MODE":
        engine.setMode(message.mode as AutomationMode);
        return { ok: true, snapshot: engine.getSnapshot() };

      case "START_AUTOMATION":
        return { ok: true, snapshot: await engine.start(message.mode, message.tabId) };

      case "PAUSE_AUTOMATION":
        return { ok: true, snapshot: await engine.pause(message.reason) };

      case "RESUME_AUTOMATION":
        return { ok: true, snapshot: await engine.resume() };

      case "STOP_AUTOMATION":
        return { ok: true, snapshot: await engine.stop(message.reason || "Stopped by user", Boolean(message.emergency)) };

      case "EXECUTE_NEXT_STEP":
        return { ok: true, snapshot: await engine.executeSingleStep(message.tabId) };

      case "RETRY_FAILED_STEP":
        return { ok: true, snapshot: await engine.retryFailedStep() };

      case "REANALYZE_SCREEN":
        return { ok: true, snapshot: await engine.reanalyzeScreen(message.tabId) };

      case "RECALIBRATE_DESKTOP":
        await engine.recalibrateDesktop(message.tabId);
        return { ok: true, snapshot: engine.getSnapshot() };

      case "RETURN_CONTROL":
        return { ok: true, snapshot: await engine.returnControlToUser() };

      case "APPROVE_PROPOSAL":
        engine.approvePendingAction(Boolean(message.approved));
        return { ok: true, snapshot: engine.getSnapshot() };

      case "GENERATE_REPORT":
        return { ok: true, report: engine.generateReport(), snapshot: engine.getSnapshot() };

      case "GET_SETTINGS":
        return { ok: true, settings: engine.getSettings() };

      case "SAVE_SETTINGS":
        return { ok: true, settings: await engine.updateSettings(message.settings as Partial<ExtensionSettings>), snapshot: engine.getSnapshot() };

      case "TEST_AI_CONNECTION":
        return { ok: true, result: await engine.testAiProviderConnection(message.aiConfig) };

      case "DESKTOP_LAYOUT_CHANGED":
        if (sender.tab?.id && message.surface) {
          engine.handleLayoutChanged(message.surface);
        }
        return { ok: true };

      default:
        return { ok: false, error: `Unknown message type: ${String(message?.type)}` };
    }
  };

  handle()
    .then((res) => sendResponse(res))
    .catch((err) => sendResponse({ ok: false, error: err instanceof Error ? err.message : String(err) }));

  return true;
});

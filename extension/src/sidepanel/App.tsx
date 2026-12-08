import React, { useCallback, useEffect, useState } from "react";
import type {
  AutomationMode,
  CompletionReport,
  EngineSnapshot,
  ExtensionSettings,
} from "../shared/types";
import { ReportModal } from "./ReportModal";
import { SettingsModal } from "./SettingsModal";

function sendBg<T = any>(payload: Record<string, unknown>): Promise<T> {
  return new Promise((resolve, reject) => {
    chrome.runtime.sendMessage(payload, (response) => {
      if (chrome.runtime.lastError) {
        reject(new Error(chrome.runtime.lastError.message));
      } else {
        resolve(response as T);
      }
    });
  });
}

function formatClock(iso: string): string {
  try {
    return new Date(iso).toLocaleTimeString([], { hour12: false });
  } catch {
    return iso;
  }
}

export const App: React.FC = () => {
  const [snapshot, setSnapshot] = useState<EngineSnapshot | null>(null);
  const [settings, setSettings] = useState<ExtensionSettings | null>(null);
  const [showSettings, setShowSettings] = useState(false);
  const [reportModal, setReportModal] = useState<CompletionReport | null>(null);
  const [busy, setBusy] = useState(false);
  const [uiError, setUiError] = useState<string | null>(null);

  const loadState = useCallback(async () => {
    try {
      const res = await sendBg<{ ok: boolean; snapshot: EngineSnapshot; settings: ExtensionSettings }>({
        type: "GET_STATE",
      });
      if (res?.ok) {
        setSnapshot(res.snapshot);
        setSettings(res.settings);
        setUiError(null);
      }
    } catch (err) {
      setUiError(err instanceof Error ? err.message : String(err));
    }
  }, []);

  useEffect(() => {
    void loadState();

    const listener = (message: any) => {
      if (message?.type === "ENGINE_SNAPSHOT" && message.snapshot) {
        setSnapshot(message.snapshot as EngineSnapshot);
      }
    };
    chrome.runtime.onMessage.addListener(listener);
    return () => chrome.runtime.onMessage.removeListener(listener);
  }, [loadState]);

  const dispatchAction = async (type: string, extra: Record<string, unknown> = {}) => {
    setBusy(true);
    setUiError(null);
    try {
      const res = await sendBg<{ ok: boolean; snapshot?: EngineSnapshot; report?: CompletionReport; error?: string }>({
        type,
        ...extra,
      });
      if (res?.snapshot) setSnapshot(res.snapshot);
      if (res?.report && type === "GENERATE_REPORT") setReportModal(res.report);
      if (!res?.ok && res?.error) setUiError(res.error);
    } catch (err) {
      setUiError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  if (!snapshot) {
    return (
      <div className="lp-shell">
        <header className="lp-header">
          <span className="lp-brand">LabPilot</span>
          <span className="lp-pill">Initializing</span>
        </header>
        <main className="lp-main">
          {uiError ? <div className="lp-banner lp-banner-error">{uiError}</div> : <div>Loading extension state...</div>}
        </main>
      </div>
    );
  }

  const lab = snapshot.lab;
  const tasks = snapshot.tasks;
  const currentTask =
    tasks.find((t) => t.taskId === snapshot.currentTaskId) ||
    tasks.find((t) => t.status === "in_progress" || t.status === "pending") ||
    tasks[tasks.length - 1] ||
    null;

  const verifiedCount = tasks.filter((t) => t.status === "verified").length;
  const remainingCount = tasks.filter((t) => t.status === "pending" || t.status === "in_progress").length;
  const failedCount = tasks.filter((t) => t.status === "failed").length;
  const reviewCount = tasks.filter((t) => t.status === "needs_review").length;
  const progressPct = tasks.length > 0 ? Math.round((verifiedCount / tasks.length) * 100) : 0;

  const isRunning = snapshot.sessionActive && !["PAUSED", "NEEDS_USER_INPUT"].includes(snapshot.state);
  const isPaused = snapshot.state === "PAUSED" || snapshot.state === "NEEDS_USER_INPUT";

  const connectionPillClass = lab?.supported
    ? lab.connectionStatus === "connected"
      ? "lp-pill lp-pill-ok"
      : "lp-pill lp-pill-warn"
    : "lp-pill";

  const statePillClass =
    snapshot.state === "COMPLETED"
      ? "lp-pill lp-pill-ok"
      : snapshot.state === "FAILED"
      ? "lp-pill lp-pill-err"
      : isRunning
      ? "lp-pill lp-pill-accent"
      : isPaused
      ? "lp-pill lp-pill-warn"
      : "lp-pill";

  return (
    <div className="lp-shell">
      <header className="lp-header">
        <div className="lp-brand">
          <svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true">
            <rect x="1.5" y="2.5" width="13" height="9" rx="1.5" stroke="#202124" strokeWidth="1.4" />
            <path d="M5.5 14h5" stroke="#1a73e8" strokeWidth="1.5" strokeLinecap="round" />
            <circle cx="8" cy="7" r="1.8" fill="#1a73e8" />
          </svg>
          <span>LabPilot</span>
        </div>

        <div className="lp-header-right">
          <span className={connectionPillClass} data-testid="header-connection-status">
            <span className="lp-dot" />
            {lab?.supported ? (lab.connectionStatus === "connected" ? "Lab Detected" : lab.connectionStatus) : "No Lab Tab"}
          </span>
          <button
            type="button"
            className="lp-btn-icon"
            title="Settings"
            aria-label="Open Settings"
            data-testid="open-settings-btn"
            onClick={() => setShowSettings(true)}
          >
            <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
              <circle cx="8" cy="8" r="2.3" stroke="currentColor" strokeWidth="1.4" />
              <path
                d="M8 1.5v1.6M8 12.9v1.6M1.5 8h1.6M12.9 8h1.6M3.4 3.4l1.1 1.1M11.5 11.5l1.1 1.1M12.6 3.4l-1.1 1.1M4.5 11.5l-1.1 1.1"
                stroke="currentColor"
                strokeWidth="1.3"
                strokeLinecap="round"
              />
            </svg>
          </button>
        </div>
      </header>

      <main className="lp-main">
        {/* LAB INFORMATION */}
        <section className="lp-section" aria-label="Lab Information">
          <div className="lp-section-header">
            <span>Lab Information</span>
            <span className={statePillClass} data-testid="engine-state-badge">
              {snapshot.state}
            </span>
          </div>
          <div className="lp-section-body">
            <div className="lp-kv-grid">
              <span className="lp-k">Laboratory</span>
              <span className="lp-v" title={lab?.labTitle || "Not detected"} data-testid="lab-title-val">
                {lab?.supported ? lab.labTitle : "Open a supported Cengage / Skillable lab"}
              </span>

              <span className="lp-k">Active VM</span>
              <span className="lp-v" data-testid="active-vm-val">
                {lab?.supported ? `${lab.activeVm} (${snapshot.screenState})` : "—"}
              </span>

              <span className="lp-k">Instruction Page</span>
              <span className="lp-v" data-testid="page-indicator-val">
                {lab?.supported ? `Page ${lab.currentPage} of ${lab.totalPages}` : "—"}
              </span>

              <span className="lp-k">Remaining Time</span>
              <span className="lp-v" data-testid="remaining-time-val">
                {lab?.supported && lab.remainingTime ? lab.remainingTime : "—"}
              </span>

              <span className="lp-k">Automation Mode</span>
              <select
                className="lp-mode-select"
                aria-label="Automation Mode"
                data-testid="automation-mode-select"
                value={snapshot.mode}
                onChange={(e) => dispatchAction("SET_MODE", { mode: e.target.value as AutomationMode })}
              >
                <option value="FULL_AUTOMATION">Mode 1 — Full Automation</option>
                <option value="ASSISTED_AUTOMATION">Mode 2 — Assisted Automation</option>
                <option value="OBSERVATION_REVIEW">Mode 3 — Observation & Review</option>
              </select>
            </div>
          </div>
        </section>

        {/* LOCAL BACKEND OFFLINE OR UNATHENTICATED NOTICE */}
        {(!snapshot.backend.connected || snapshot.backend.authenticated === false) && (
          <div className="lp-banner" style={{ background: "#fef7e0", borderColor: "#fde293", color: "#8a4b00" }}>
            {!snapshot.backend.connected ? (
              <>
                <strong>Local CV/OCR Backend Offline.</strong> Start <code>scripts\start-backend.bat</code> and paste
                the token from <code>backend\.labpilot_token</code> in Settings for terminal OCR &amp; auto-answering.
              </>
            ) : (
              <>
                <strong>Backend Auth Token Required.</strong> Open <strong>Settings (⚙)</strong> and paste the token
                from <code>backend\.labpilot_token</code> so OCR &amp; terminal error verification are active.
              </>
            )}
          </div>
        )}

        {/* APPROVAL BANNER (Assisted Mode / Confirmation Required) */}
        {snapshot.pendingProposal && snapshot.state === "NEEDS_USER_INPUT" && (
          <div className="lp-banner lp-banner-approval" data-testid="approval-banner">
            <div>
              <strong>Action Approval Required</strong>
            </div>
            <div style={{ marginTop: 2 }}>{snapshot.pendingApprovalReason}</div>
            <div style={{ marginTop: 4 }}>
              <code>{snapshot.pendingProposal.action}</code> → <strong>{snapshot.pendingProposal.target}</strong>{" "}
              ({snapshot.pendingProposal.machine})
            </div>
            <div className="lp-log-detail">Expected: {snapshot.pendingProposal.expectedResult}</div>
            <div className="lp-banner-actions">
              <button
                type="button"
                className="lp-btn lp-btn-primary"
                data-testid="approve-action-btn"
                onClick={() => dispatchAction("APPROVE_PROPOSAL", { approved: true })}
              >
                Approve &amp; Execute
              </button>
              {snapshot.mode === "ASSISTED_AUTOMATION" && (
                <button
                  type="button"
                  className="lp-btn"
                  data-testid="switch-full-auto-btn"
                  onClick={() => dispatchAction("SET_MODE", { mode: "FULL_AUTOMATION" })}
                >
                  Switch to Full Auto
                </button>
              )}
              <button
                type="button"
                className="lp-btn"
                data-testid="reject-action-btn"
                onClick={() => dispatchAction("APPROVE_PROPOSAL", { approved: false })}
              >
                Pause
              </button>
            </div>
          </div>
        )}

        {/* ERROR / RECOVERY BANNER */}
        {(snapshot.lastError || uiError) && (
          <div className="lp-banner lp-banner-error" data-testid="error-banner">
            <div>
              <strong>Issue:</strong> {uiError || snapshot.lastError}
            </div>
            {snapshot.recommendedSolution && (
              <div style={{ marginTop: 3 }}>
                <strong>Recommended:</strong> {snapshot.recommendedSolution}
              </div>
            )}
          </div>
        )}

        {/* CURRENT TASK */}
        <section className="lp-section" aria-label="Current Task">
          <div className="lp-section-header">
            <span>Current Task</span>
            <span>{currentTask ? currentTask.status.toUpperCase() : "NONE"}</span>
          </div>
          <div className="lp-section-body">
            {currentTask ? (
              <div className="lp-kv-grid">
                <span className="lp-k">Instruction</span>
                <span className="lp-v-wrap" data-testid="current-task-instruction">
                  {currentTask.originalInstruction}
                </span>
                <span className="lp-k">Intended Action</span>
                <span className="lp-v-wrap">
                  <code>{currentTask.requiredAction}</code> — {currentTask.targetElement}
                </span>
                <span className="lp-k">Expected Result</span>
                <span className="lp-v-wrap">{currentTask.expectedResult}</span>
                {snapshot.lastAiReasoning && (
                  <>
                    <span className="lp-k">AI Reasoning</span>
                    <span className="lp-v-wrap" style={{ color: "#1557b0" }}>
                      {snapshot.lastAiReasoning}
                    </span>
                  </>
                )}
                <span className="lp-k">Verification</span>
                <span className="lp-v-wrap">
                  {currentTask.observedEvidence || currentTask.verificationMethod}
                </span>
              </div>
            ) : (
              <div className="lp-k">No planned tasks yet. Click Start Automation or Reanalyze Screen.</div>
            )}
          </div>
        </section>

        {/* CONTROLS */}
        <section className="lp-section" aria-label="Controls">
          <div className="lp-section-header">
            <span>Controls</span>
            <span>{snapshot.sessionActive ? "Session Active" : "Idle"}</span>
          </div>
          <div className="lp-section-body">
            <div className="lp-controls-grid">
              <button
                type="button"
                className="lp-btn lp-btn-primary"
                data-testid="btn-start"
                disabled={busy || isRunning || !lab?.supported}
                onClick={() => dispatchAction("START_AUTOMATION", { mode: snapshot.mode })}
              >
                Start
              </button>
              <button
                type="button"
                className="lp-btn"
                data-testid="btn-pause"
                disabled={busy || !isRunning}
                onClick={() => dispatchAction("PAUSE_AUTOMATION")}
              >
                Pause
              </button>
              <button
                type="button"
                className="lp-btn"
                data-testid="btn-resume"
                disabled={busy || !isPaused}
                onClick={() => dispatchAction("RESUME_AUTOMATION")}
              >
                Resume
              </button>
              <button
                type="button"
                className="lp-btn lp-btn-danger"
                data-testid="btn-stop"
                disabled={busy || (!snapshot.sessionActive && !snapshot.debuggerAttached)}
                onClick={() => dispatchAction("STOP_AUTOMATION")}
              >
                Stop
              </button>
              <button
                type="button"
                className="lp-btn"
                data-testid="btn-next-step"
                disabled={busy || !lab?.supported}
                onClick={() => dispatchAction("EXECUTE_NEXT_STEP")}
              >
                Next Step
              </button>
              <button
                type="button"
                className="lp-btn"
                data-testid="btn-retry"
                disabled={busy || (failedCount === 0 && reviewCount === 0)}
                onClick={() => dispatchAction("RETRY_FAILED_STEP")}
              >
                Retry
              </button>
            </div>

            <div className="lp-controls-sub">
              <button
                type="button"
                className="lp-btn"
                data-testid="btn-reanalyze"
                disabled={busy}
                onClick={() => dispatchAction("REANALYZE_SCREEN")}
              >
                Reanalyze Screen
              </button>
              <button
                type="button"
                className="lp-btn"
                data-testid="btn-recalibrate"
                disabled={busy}
                onClick={() => dispatchAction("RECALIBRATE_DESKTOP")}
              >
                Recalibrate Desktop
              </button>
              <button
                type="button"
                className="lp-btn"
                data-testid="btn-review-progress"
                disabled={busy}
                onClick={() => dispatchAction("GENERATE_REPORT")}
              >
                Review Progress
              </button>
              <button
                type="button"
                className="lp-btn"
                data-testid="btn-return-control"
                disabled={busy}
                onClick={() => dispatchAction("RETURN_CONTROL")}
              >
                Return Control
              </button>
            </div>

            <div className="lp-shortcut-note">Emergency Stop shortcut: Ctrl+Shift+X</div>
          </div>
        </section>

        {/* PROGRESS */}
        <section className="lp-section" aria-label="Progress">
          <div className="lp-section-header">
            <span>Progress</span>
            <span data-testid="progress-pct">{progressPct}%</span>
          </div>
          <div className="lp-section-body">
            <div className="lp-progress-bar-wrap">
              <div className="lp-progress-bar-fill" style={{ width: `${progressPct}%` }} />
            </div>
            <div className="lp-stats-row">
              <div className="lp-stat">
                <div className="lp-stat-num" data-testid="stat-verified">{verifiedCount}</div>
                <div className="lp-stat-lbl">Verified</div>
              </div>
              <div className="lp-stat">
                <div className="lp-stat-num" data-testid="stat-remaining">{remainingCount}</div>
                <div className="lp-stat-lbl">Remaining</div>
              </div>
              <div className="lp-stat">
                <div className="lp-stat-num" data-testid="stat-failed">{failedCount}</div>
                <div className="lp-stat-lbl">Failed</div>
              </div>
              <div className="lp-stat">
                <div className="lp-stat-num" data-testid="stat-review">{reviewCount}</div>
                <div className="lp-stat-lbl">Review</div>
              </div>
            </div>
          </div>
        </section>

        {/* BACKEND STATUS */}
        <section className="lp-section" aria-label="Backend Status">
          <div className="lp-section-header">
            <span>System & Backend Status</span>
            <button
              type="button"
              className="lp-btn-icon"
              style={{ fontSize: 10, padding: "1px 6px" }}
              onClick={() => dispatchAction("CHECK_BACKEND")}
            >
              Recheck
            </button>
          </div>
          <div className="lp-section-body">
            <div className="lp-status-grid">
              <div className="lp-status-cell">
                <span className="lp-status-cell-k">Local Backend</span>
                <span
                  className="lp-status-cell-v"
                  data-testid="backend-status-val"
                  style={{ color: snapshot.backend.connected ? "#137333" : "#c5221f" }}
                >
                  {snapshot.backend.connected ? `Connected (v${snapshot.backend.version})` : "Offline"}
                </span>
              </div>
              <div className="lp-status-cell">
                <span className="lp-status-cell-k">Local OCR</span>
                <span className="lp-status-cell-v">
                  {snapshot.backend.ocrAvailable ? snapshot.backend.ocrEngine : "Unavailable"}
                </span>
              </div>
              <div className="lp-status-cell">
                <span className="lp-status-cell-k">Vision Provider</span>
                <span className="lp-status-cell-v">{snapshot.backend.visionProvider}</span>
              </div>
              <div className="lp-status-cell">
                <span className="lp-status-cell-k">CDP Controller</span>
                <span className="lp-status-cell-v">
                  {snapshot.debuggerAttached ? `Attached (Tab ${snapshot.boundTabId})` : "Detached"}
                </span>
              </div>
              <div className="lp-status-cell">
                <span className="lp-status-cell-k">Virtual Desktop</span>
                <span className="lp-status-cell-v">
                  {lab?.desktopSurface.detected
                    ? `${lab.desktopSurface.renderType} ${lab.desktopSurface.intrinsicWidth}×${lab.desktopSurface.intrinsicHeight}`
                    : "Not detected"}
                </span>
              </div>
              <div className="lp-status-cell">
                <span className="lp-status-cell-k">Calibration</span>
                <span className="lp-status-cell-v">{snapshot.calibrationStatus}</span>
              </div>
            </div>
          </div>
        </section>

        {/* ACTIVITY LOG */}
        <section className="lp-section" aria-label="Activity Log">
          <div className="lp-section-header">
            <span>Activity Log</span>
            <span>{snapshot.logs.length}</span>
          </div>
          <div className="lp-section-body">
            <div className="lp-log-list" data-testid="activity-log-list">
              {snapshot.logs.length === 0 ? (
                <div className="lp-k">No activity recorded in this session yet.</div>
              ) : (
                [...snapshot.logs].reverse().map((entry) => (
                  <div key={entry.id} className="lp-log-row">
                    <div className="lp-log-top">
                      <span>
                        <strong>{entry.action}</strong> — {entry.target}
                      </span>
                      <span className="lp-log-time">
                        {formatClock(entry.timestamp)} [{entry.verification}]
                      </span>
                    </div>
                    {entry.detail && <div className="lp-log-detail">{entry.detail}</div>}
                  </div>
                ))
              )}
            </div>
          </div>
        </section>
      </main>

      {showSettings && settings && (
        <SettingsModal
          settings={settings}
          onSave={async (next) => {
            const res = await sendBg<{ ok: boolean; settings: ExtensionSettings; snapshot: EngineSnapshot }>({
              type: "SAVE_SETTINGS",
              settings: next,
            });
            if (res?.ok) {
              setSettings(res.settings);
              setSnapshot(res.snapshot);
            }
          }}
          onTestAi={async (aiConfig) => {
            const res = await sendBg<{ ok: boolean; result: any }>({
              type: "TEST_AI_CONNECTION",
              aiConfig,
            });
            return res.result;
          }}
          onClose={() => setShowSettings(false)}
        />
      )}

      {reportModal && <ReportModal report={reportModal} onClose={() => setReportModal(null)} />}
    </div>
  );
};

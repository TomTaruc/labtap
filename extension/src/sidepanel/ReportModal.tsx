import React from "react";
import type { CompletionReport } from "../shared/types";

interface ReportModalProps {
  report: CompletionReport;
  onClose: () => void;
}

export const ReportModal: React.FC<ReportModalProps> = ({ report, onClose }) => {
  const handleDownload = () => {
    const blob = new Blob([JSON.stringify(report, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `labpilot-report-${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="lp-modal-backdrop" role="dialog" aria-label="Verification Report">
      <div className="lp-modal">
        <div className="lp-modal-header">
          <span>Completion & Verification Report</span>
          <button type="button" className="lp-btn-icon" onClick={onClose} aria-label="Close report">
            ✕
          </button>
        </div>

        <div className="lp-modal-body">
          <div className="lp-kv-grid">
            <span className="lp-k">Laboratory</span>
            <span className="lp-v-wrap">{report.labTitle}</span>
            <span className="lp-k">Generated</span>
            <span className="lp-v">{new Date(report.generatedAt).toLocaleTimeString()}</span>
            <span className="lp-k">Pages Processed</span>
            <span className="lp-v">{report.pagesProcessed.join(", ") || "None"}</span>
          </div>

          <div className="lp-stats-row">
            <div className="lp-stat">
              <div className="lp-stat-num">{report.verifiedCount}</div>
              <div className="lp-stat-lbl">Verified</div>
            </div>
            <div className="lp-stat">
              <div className="lp-stat-num">{report.remainingCount}</div>
              <div className="lp-stat-lbl">Remaining</div>
            </div>
            <div className="lp-stat">
              <div className="lp-stat-num">{report.failedCount}</div>
              <div className="lp-stat-lbl">Failed</div>
            </div>
            <div className="lp-stat">
              <div className="lp-stat-num">{report.needsReviewCount}</div>
              <div className="lp-stat-lbl">Review</div>
            </div>
          </div>

          <div className="lp-log-list" style={{ maxHeight: 240 }}>
            {report.tasks.length === 0 ? (
              <div className="lp-k">No tasks recorded yet.</div>
            ) : (
              report.tasks.map((t) => (
                <div key={t.taskId} className="lp-log-row">
                  <div className="lp-log-top">
                    <strong>
                      P{t.page}: {t.instruction}
                    </strong>
                    <span className="lp-log-time">{t.status.toUpperCase()}</span>
                  </div>
                  {t.evidence && <div className="lp-log-detail">Evidence: {t.evidence}</div>}
                  {t.error && <div className="lp-log-detail" style={{ color: "#c5221f" }}>Error: {t.error}</div>}
                </div>
              ))
            )}
          </div>
        </div>

        <div className="lp-modal-footer">
          <button type="button" className="lp-btn" onClick={handleDownload}>
            Export JSON
          </button>
          <button type="button" className="lp-btn lp-btn-primary" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
};

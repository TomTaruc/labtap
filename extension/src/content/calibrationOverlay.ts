import type { DesktopSurfaceInfo } from "../shared/types";

const OVERLAY_ID = "labpilot-calibration-overlay";

export function clearCalibrationOverlay(): void {
  const existing = document.getElementById(OVERLAY_ID);
  if (existing) existing.remove();
}

export function showCalibrationOverlay(params: {
  surface?: DesktopSurfaceInfo;
  targetX?: number;
  targetY?: number;
  label?: string;
  durationMs?: number;
}): void {
  clearCalibrationOverlay();

  const container = document.createElement("div");
  container.id = OVERLAY_ID;
  container.dataset.labpilotOverlay = "true";
  Object.assign(container.style, {
    position: "fixed",
    inset: "0",
    pointerEvents: "none",
    zIndex: "2147483646",
  });

  if (params.surface?.detected) {
    const { viewportRect, iframeOffsetX, iframeOffsetY } = params.surface;
    const box = document.createElement("div");
    Object.assign(box.style, {
      position: "fixed",
      left: `${viewportRect.x + iframeOffsetX}px`,
      top: `${viewportRect.y + iframeOffsetY}px`,
      width: `${viewportRect.width}px`,
      height: `${viewportRect.height}px`,
      border: "2px dashed #2563eb",
      background: "rgba(37, 99, 235, 0.04)",
      boxSizing: "border-box",
    });

    const badge = document.createElement("div");
    badge.textContent = `LabPilot Desktop (${params.surface.renderType} ${params.surface.intrinsicWidth}x${params.surface.intrinsicHeight})`;
    Object.assign(badge.style, {
      position: "absolute",
      top: "6px",
      left: "6px",
      background: "#1e293b",
      color: "#f8fafc",
      fontFamily: "system-ui, sans-serif",
      fontSize: "11px",
      padding: "2px 6px",
      borderRadius: "3px",
    });
    box.appendChild(badge);
    container.appendChild(box);
  }

  if (typeof params.targetX === "number" && typeof params.targetY === "number") {
    const marker = document.createElement("div");
    Object.assign(marker.style, {
      position: "fixed",
      left: `${params.targetX - 12}px`,
      top: `${params.targetY - 12}px`,
      width: "24px",
      height: "24px",
      borderRadius: "50%",
      border: "2px solid #2563eb",
      background: "rgba(37, 99, 235, 0.22)",
      boxShadow: "0 0 0 2px #ffffff",
      boxSizing: "border-box",
    });

    if (params.label) {
      const tip = document.createElement("div");
      tip.textContent = params.label;
      Object.assign(tip.style, {
        position: "fixed",
        left: `${params.targetX + 16}px`,
        top: `${params.targetY - 10}px`,
        background: "#1e293b",
        color: "#ffffff",
        fontFamily: "system-ui, sans-serif",
        fontSize: "11px",
        padding: "2px 7px",
        borderRadius: "3px",
        whiteSpace: "nowrap",
      });
      container.appendChild(tip);
    }
    container.appendChild(marker);
  }

  document.documentElement.appendChild(container);

  if (params.durationMs && params.durationMs > 0) {
    window.setTimeout(() => {
      if (document.getElementById(OVERLAY_ID) === container) {
        container.remove();
      }
    }, params.durationMs);
  }
}

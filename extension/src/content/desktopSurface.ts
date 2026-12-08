import { computeLetterbox } from "../shared/coordinates";
import type { DesktopSurfaceInfo } from "../shared/types";

function getAccessibleIframeCandidates(): Array<{
  el: HTMLElement;
  offsetX: number;
  offsetY: number;
  type: "canvas" | "video";
  selector: string;
}> {
  const results: Array<{
    el: HTMLElement;
    offsetX: number;
    offsetY: number;
    type: "canvas" | "video";
    selector: string;
  }> = [];

  const iframes = Array.from(document.querySelectorAll("iframe"));
  for (const frame of iframes) {
    const fRect = frame.getBoundingClientRect();
    if (fRect.width < 120 || fRect.height < 120) continue;
    try {
      const fDoc = frame.contentDocument;
      if (!fDoc) continue;
      const canvases = Array.from(fDoc.querySelectorAll("canvas"));
      for (const c of canvases) {
        results.push({
          el: c,
          offsetX: fRect.left,
          offsetY: fRect.top,
          type: "canvas",
          selector: "iframe canvas",
        });
      }
      const videos = Array.from(fDoc.querySelectorAll("video"));
      for (const v of videos) {
        results.push({
          el: v,
          offsetX: fRect.left,
          offsetY: fRect.top,
          type: "video",
          selector: "iframe video",
        });
      }
    } catch {
      // Cross-origin iframe: handled as opaque iframe surface below
    }
  }
  return results;
}

export function detectDesktopSurface(): DesktopSurfaceInfo {
  const now = new Date().toISOString();
  const dpr = window.devicePixelRatio || 1;
  const zoom = window.visualViewport?.scale || 1;
  const vw = window.innerWidth;
  const vh = window.innerHeight;

  let bestEl: HTMLElement | null = null;
  let bestType: "canvas" | "video" | "iframe" | "none" = "none";
  let bestArea = 0;
  let bestSelector = "";
  let offsetX = 0;
  let offsetY = 0;

  // 1. Prioritize explicit Skillable / LabPilot desktop canvas or video
  const explicitSelectors = [
    "[data-labpilot='vm-canvas']",
    "#vmCanvas",
    "#screen canvas",
    ".vm-display canvas",
    "canvas.remote-desktop",
    "canvas",
    "video",
  ];

  for (const sel of explicitSelectors) {
    const nodes = Array.from(document.querySelectorAll<HTMLElement>(sel));
    for (const node of nodes) {
      if (node.dataset.labpilotOverlay === "true") continue;
      const rect = node.getBoundingClientRect();
      const area = rect.width * rect.height;
      if (rect.width >= 200 && rect.height >= 150 && area > bestArea) {
        bestArea = area;
        bestEl = node;
        bestType = node.tagName.toLowerCase() === "video" ? "video" : "canvas";
        bestSelector = sel;
        offsetX = 0;
        offsetY = 0;
      }
    }
    if (bestEl && sel !== "canvas" && sel !== "video") break;
  }

  // 2. Check accessible nested iframes
  if (!bestEl) {
    for (const cand of getAccessibleIframeCandidates()) {
      const rect = cand.el.getBoundingClientRect();
      const area = rect.width * rect.height;
      if (rect.width >= 200 && rect.height >= 150 && area > bestArea) {
        bestArea = area;
        bestEl = cand.el;
        bestType = cand.type;
        bestSelector = cand.selector;
        offsetX = cand.offsetX;
        offsetY = cand.offsetY;
      }
    }
  }

  // 3. Fallback to large cross-origin iframe on left pane
  if (!bestEl) {
    const iframes = Array.from(document.querySelectorAll<HTMLIFrameElement>("iframe"));
    for (const f of iframes) {
      const rect = f.getBoundingClientRect();
      const area = rect.width * rect.height;
      if (rect.width >= 300 && rect.height >= 220 && area > bestArea) {
        bestArea = area;
        bestEl = f;
        bestType = "iframe";
        bestSelector = f.id ? `#${f.id}` : "iframe";
        offsetX = 0;
        offsetY = 0;
      }
    }
  }

  if (!bestEl) {
    return {
      detected: false,
      renderType: "none",
      selector: "",
      viewportRect: { x: 0, y: 0, width: 0, height: 0 },
      iframeOffsetX: 0,
      iframeOffsetY: 0,
      intrinsicWidth: 0,
      intrinsicHeight: 0,
      devicePixelRatio: dpr,
      browserZoom: zoom,
      viewportWidth: vw,
      viewportHeight: vh,
      letterbox: { offsetX: 0, offsetY: 0, contentWidth: 0, contentHeight: 0 },
      calibratedAt: now,
    };
  }

  const rect = bestEl.getBoundingClientRect();
  let intrinsicWidth = Math.round(rect.width);
  let intrinsicHeight = Math.round(rect.height);

  if (bestType === "canvas" && bestEl instanceof HTMLCanvasElement) {
    intrinsicWidth = bestEl.width || intrinsicWidth;
    intrinsicHeight = bestEl.height || intrinsicHeight;
  } else if (bestType === "video" && bestEl instanceof HTMLVideoElement) {
    intrinsicWidth = bestEl.videoWidth || intrinsicWidth;
    intrinsicHeight = bestEl.videoHeight || intrinsicHeight;
  }

  const letterbox = computeLetterbox(rect.width, rect.height, intrinsicWidth, intrinsicHeight);

  return {
    detected: true,
    renderType: bestType,
    selector: bestSelector,
    viewportRect: {
      x: Math.round(rect.left * 100) / 100,
      y: Math.round(rect.top * 100) / 100,
      width: Math.round(rect.width * 100) / 100,
      height: Math.round(rect.height * 100) / 100,
    },
    iframeOffsetX: Math.round(offsetX * 100) / 100,
    iframeOffsetY: Math.round(offsetY * 100) / 100,
    intrinsicWidth,
    intrinsicHeight,
    devicePixelRatio: dpr,
    browserZoom: zoom,
    viewportWidth: vw,
    viewportHeight: vh,
    letterbox,
    calibratedAt: now,
  };
}

export function captureCanvasFrameIfAccessible(): {
  ok: boolean;
  dataUrl?: string;
  width?: number;
  height?: number;
} {
  const surface = detectDesktopSurface();
  if (!surface.detected || surface.renderType !== "canvas") {
    return { ok: false };
  }
  try {
    let canvas: HTMLCanvasElement | null = null;
    if (surface.selector.startsWith("iframe ")) {
      for (const frame of Array.from(document.querySelectorAll("iframe"))) {
        const c = frame.contentDocument?.querySelector("canvas");
        if (c instanceof HTMLCanvasElement) {
          canvas = c;
          break;
        }
      }
    } else {
      const el = document.querySelector(surface.selector);
      if (el instanceof HTMLCanvasElement) {
        canvas = el;
      }
    }
    if (!canvas) return { ok: false };
    const dataUrl = canvas.toDataURL("image/png");
    return { ok: true, dataUrl, width: canvas.width, height: canvas.height };
  } catch {
    return { ok: false };
  }
}

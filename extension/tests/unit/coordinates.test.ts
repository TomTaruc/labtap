import { describe, expect, it } from "vitest";
import {
  clampPointToSurface,
  computeLetterbox,
  computeSurfaceCropInScreenshot,
  hasSurfaceLayoutChanged,
  mapGuestImagePointToCdpViewport,
  mapNormalizedGuestPointToCdpViewport,
} from "../../src/shared/coordinates";
import type { DesktopSurfaceInfo } from "../../src/shared/types";

function makeSurface(overrides: Partial<DesktopSurfaceInfo> = {}): DesktopSurfaceInfo {
  const base: DesktopSurfaceInfo = {
    detected: true,
    renderType: "canvas",
    selector: "#vmCanvas",
    viewportRect: { x: 20, y: 50, width: 800, height: 600 },
    iframeOffsetX: 10,
    iframeOffsetY: 15,
    intrinsicWidth: 1024,
    intrinsicHeight: 768,
    devicePixelRatio: 1.5,
    browserZoom: 1.0,
    viewportWidth: 1280,
    viewportHeight: 800,
    letterbox: { offsetX: 0, offsetY: 0, contentWidth: 800, contentHeight: 600 },
    calibratedAt: new Date().toISOString(),
  };
  return { ...base, ...overrides };
}

describe("Coordinate transformation & scaling", () => {
  it("computes pillarboxing when surface is wider than guest aspect ratio", () => {
    const lb = computeLetterbox(1000, 600, 800, 600);
    expect(lb.contentHeight).toBeCloseTo(600, 1);
    expect(lb.contentWidth).toBeCloseTo(800, 1);
    expect(lb.offsetX).toBeCloseTo(100, 1);
    expect(lb.offsetY).toBe(0);
  });

  it("computes letterboxing when surface is taller than guest aspect ratio", () => {
    const lb = computeLetterbox(800, 800, 1600, 900);
    expect(lb.contentWidth).toBeCloseTo(800, 1);
    expect(lb.contentHeight).toBeCloseTo(450, 1);
    expect(lb.offsetX).toBe(0);
    expect(lb.offsetY).toBeCloseTo(175, 1);
  });

  it("maps cropped guest image center accurately with iframe offsets & letterboxing", () => {
    const lb = computeLetterbox(1000, 600, 800, 600);
    const surface = makeSurface({
      viewportRect: { x: 40, y: 60, width: 1000, height: 600 },
      iframeOffsetX: 20,
      iframeOffsetY: 10,
      letterbox: lb,
    });

    const mapped = mapGuestImagePointToCdpViewport({ x: 400, y: 300 }, 800, 600, surface, false);
    // originX = 40 + 20 + 100 = 160; + 0.5 * 800 = 560
    // originY = 60 + 10 + 0 = 70; + 0.5 * 600 = 370
    expect(mapped.x).toBeCloseTo(560, 1);
    expect(mapped.y).toBeCloseTo(370, 1);
  });

  it("maps full-tab HiDPI screenshots back to CSS viewport pixels and clamps to desktop surface", () => {
    const surface = makeSurface({
      viewportRect: { x: 0, y: 40, width: 800, height: 600 },
      iframeOffsetX: 0,
      iframeOffsetY: 0,
      viewportWidth: 1280,
      viewportHeight: 800,
      devicePixelRatio: 2,
    });
    // Full-tab screenshot at DPR 2 is 2560x1600; pixel (800, 680) => CSS (400, 340)
    const pt = mapGuestImagePointToCdpViewport({ x: 800, y: 680 }, 2560, 1600, surface, true);
    expect(pt.x).toBeCloseTo(400, 1);
    expect(pt.y).toBeCloseTo(340, 1);

    // Clamps out-of-surface point strictly inside VM canvas
    const clamped = clampPointToSurface({ x: 1200, y: 5 }, surface);
    expect(clamped.x).toBeLessThanOrEqual(799);
    expect(clamped.y).toBeGreaterThanOrEqual(41);
  });

  it("computes crop box in HiDPI full screenshot and detects layout changes", () => {
    const s1 = makeSurface({ iframeOffsetX: 0, iframeOffsetY: 0 });
    const crop = computeSurfaceCropInScreenshot(s1, 2560, 1600);
    expect(crop.x).toBe(40);
    expect(crop.y).toBe(100);
    expect(crop.width).toBe(1600);
    expect(crop.height).toBe(1200);

    const s2 = makeSurface({ iframeOffsetX: 0, iframeOffsetY: 0, browserZoom: 1.25 });
    expect(hasSurfaceLayoutChanged(s1, s2)).toBe(true);
    expect(hasSurfaceLayoutChanged(s1, s1)).toBe(false);

    const norm = mapNormalizedGuestPointToCdpViewport(0.5, 0.5, s1);
    expect(norm.x).toBeCloseTo(420, 1);
    expect(norm.y).toBeCloseTo(350, 1);
  });
});

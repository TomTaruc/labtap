import type { BoundingBox, DesktopSurfaceInfo } from "./types";

export interface ScreenPoint {
  x: number;
  y: number;
}

/**
 * Computes active content rect inside a rendered surface accounting for aspect-ratio letterboxing.
 */
export function computeLetterbox(
  renderedWidth: number,
  renderedHeight: number,
  intrinsicWidth: number,
  intrinsicHeight: number
): DesktopSurfaceInfo["letterbox"] {
  if (renderedWidth <= 0 || renderedHeight <= 0 || intrinsicWidth <= 0 || intrinsicHeight <= 0) {
    return {
      offsetX: 0,
      offsetY: 0,
      contentWidth: Math.max(1, renderedWidth),
      contentHeight: Math.max(1, renderedHeight),
    };
  }

  const surfaceAspect = renderedWidth / renderedHeight;
  const guestAspect = intrinsicWidth / intrinsicHeight;

  if (Math.abs(surfaceAspect - guestAspect) < 0.01) {
    return {
      offsetX: 0,
      offsetY: 0,
      contentWidth: renderedWidth,
      contentHeight: renderedHeight,
    };
  }

  if (surfaceAspect > guestAspect) {
    // Pillarboxed (bars left & right)
    const contentHeight = renderedHeight;
    const contentWidth = contentHeight * guestAspect;
    return {
      offsetX: (renderedWidth - contentWidth) / 2,
      offsetY: 0,
      contentWidth,
      contentHeight,
    };
  }

  // Letterboxed (bars top & bottom)
  const contentWidth = renderedWidth;
  const contentHeight = contentWidth / guestAspect;
  return {
    offsetX: 0,
    offsetY: (renderedHeight - contentHeight) / 2,
    contentWidth,
    contentHeight,
  };
}

/**
 * Converts a coordinate inside a captured guest desktop screenshot (intrinsic or cropped bitmap pixel space)
 * into CSS viewport coordinates suitable for Chrome DevTools Protocol `Input.dispatchMouseEvent`.
 *
 * Handles:
 * - Viewport surface rect + nested iframe offsets
 * - Letterboxing / pillarboxing
 * - Remote desktop scaling (intrinsicWidth/Height vs rendered CSS size)
 * - Device pixel ratio & browser zoom (screenshot pixel space vs CSS pixel space)
 */
export function mapGuestImagePointToCdpViewport(
  pointInImage: ScreenPoint,
  imageWidth: number,
  imageHeight: number,
  surface: DesktopSurfaceInfo,
  isFullTabScreenshot = false
): ScreenPoint {
  if (imageWidth <= 0 || imageHeight <= 0) {
    throw new Error("Invalid screenshot dimensions for coordinate mapping.");
  }

  if (isFullTabScreenshot) {
    // Full-tab captureVisibleTab returns bitmap sized by viewport * effectivePixelScale
    const scaleX = surface.viewportWidth > 0 ? surface.viewportWidth / imageWidth : 1 / (surface.devicePixelRatio || 1);
    const scaleY = surface.viewportHeight > 0 ? surface.viewportHeight / imageHeight : 1 / (surface.devicePixelRatio || 1);
    const rawX = pointInImage.x * scaleX;
    const rawY = pointInImage.y * scaleY;
    return clampPointToSurface({ x: rawX, y: rawY }, surface);
  }

  // Cropped / guest-frame image coordinates -> map into active letterboxed content area
  const normX = Math.max(0, Math.min(1, pointInImage.x / imageWidth));
  const normY = Math.max(0, Math.min(1, pointInImage.y / imageHeight));

  const contentOriginX = surface.viewportRect.x + surface.iframeOffsetX + surface.letterbox.offsetX;
  const contentOriginY = surface.viewportRect.y + surface.iframeOffsetY + surface.letterbox.offsetY;

  const x = contentOriginX + normX * surface.letterbox.contentWidth;
  const y = contentOriginY + normY * surface.letterbox.contentHeight;

  return clampPointToSurface({ x, y }, surface);
}

/**
 * Converts normalized guest coordinates (0..1, 0..1) directly to CDP viewport coordinates.
 */
export function mapNormalizedGuestPointToCdpViewport(
  normX: number,
  normY: number,
  surface: DesktopSurfaceInfo
): ScreenPoint {
  const clampedX = Math.max(0, Math.min(1, normX));
  const clampedY = Math.max(0, Math.min(1, normY));
  const contentOriginX = surface.viewportRect.x + surface.iframeOffsetX + surface.letterbox.offsetX;
  const contentOriginY = surface.viewportRect.y + surface.iframeOffsetY + surface.letterbox.offsetY;

  return clampPointToSurface(
    {
      x: contentOriginX + clampedX * surface.letterbox.contentWidth,
      y: contentOriginY + clampedY * surface.letterbox.contentHeight,
    },
    surface
  );
}

/**
 * Clamps a point strictly inside the detected virtual desktop surface so we never click
 * outside the VM into the browser chrome, address bar, or unintended regions.
 */
export function clampPointToSurface(point: ScreenPoint, surface: DesktopSurfaceInfo): ScreenPoint {
  const minX = surface.viewportRect.x + surface.iframeOffsetX + 1;
  const minY = surface.viewportRect.y + surface.iframeOffsetY + 1;
  const maxX = surface.viewportRect.x + surface.iframeOffsetX + Math.max(1, surface.viewportRect.width - 1);
  const maxY = surface.viewportRect.y + surface.iframeOffsetY + Math.max(1, surface.viewportRect.height - 1);

  return {
    x: Math.round(Math.max(minX, Math.min(maxX, point.x)) * 100) / 100,
    y: Math.round(Math.max(minY, Math.min(maxY, point.y)) * 100) / 100,
  };
}

/**
 * Computes the crop rectangle in full-tab screenshot pixel coordinates corresponding
 * to the virtual desktop surface.
 */
export function computeSurfaceCropInScreenshot(
  surface: DesktopSurfaceInfo,
  screenshotWidth: number,
  screenshotHeight: number
): BoundingBox {
  const scaleX = surface.viewportWidth > 0 ? screenshotWidth / surface.viewportWidth : surface.devicePixelRatio || 1;
  const scaleY = surface.viewportHeight > 0 ? screenshotHeight / surface.viewportHeight : surface.devicePixelRatio || 1;

  const x = Math.max(0, Math.floor((surface.viewportRect.x + surface.iframeOffsetX) * scaleX));
  const y = Math.max(0, Math.floor((surface.viewportRect.y + surface.iframeOffsetY) * scaleY));
  const width = Math.min(screenshotWidth - x, Math.max(1, Math.ceil(surface.viewportRect.width * scaleX)));
  const height = Math.min(screenshotHeight - y, Math.max(1, Math.ceil(surface.viewportRect.height * scaleY)));

  return { x, y, width, height };
}

/**
 * Detects whether the desktop surface geometry has drifted meaningfully since last calibration.
 */
export function hasSurfaceLayoutChanged(prev: DesktopSurfaceInfo | null, next: DesktopSurfaceInfo): boolean {
  if (!prev || prev.detected !== next.detected) return true;
  const tol = 2;
  return (
    Math.abs(prev.viewportRect.x - next.viewportRect.x) > tol ||
    Math.abs(prev.viewportRect.y - next.viewportRect.y) > tol ||
    Math.abs(prev.viewportRect.width - next.viewportRect.width) > tol ||
    Math.abs(prev.viewportRect.height - next.viewportRect.height) > tol ||
    Math.abs(prev.devicePixelRatio - next.devicePixelRatio) > 0.01 ||
    Math.abs(prev.browserZoom - next.browserZoom) > 0.01 ||
    prev.intrinsicWidth !== next.intrinsicWidth ||
    prev.intrinsicHeight !== next.intrinsicHeight
  );
}

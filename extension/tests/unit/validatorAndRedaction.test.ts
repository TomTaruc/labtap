import { describe, expect, it } from "vitest";
import { validateActionProposal } from "../../src/shared/actionValidator";
import { redactObject, redactSensitiveText } from "../../src/shared/redaction";
import type { DesktopSurfaceInfo } from "../../src/shared/types";

const SURFACE: DesktopSurfaceInfo = {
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
};

describe("Credential redaction & Action safety validation", () => {
  it("redacts passwords, API keys, local tokens, and dynamic secrets", () => {
    const raw = "Logging in with password=Pa$$w0rd99 and token=lp_abcdef12345678901234567890";
    const safe = redactSensitiveText(raw, ["CustomLabSecret42"]);
    expect(safe).not.toContain("Pa$$w0rd99");
    expect(safe).not.toContain("lp_abcdef");

    const obj = redactObject({
      username: "Administrator",
      password: "MySecretPassword",
      nested: { apiKey: "AIzaSyExampleKey12345678901234", note: "CustomLabSecret42" },
    }, ["CustomLabSecret42"]);

    expect(obj.password).toBe("[REDACTED]");
    expect(obj.nested.apiKey).toBe("[REDACTED]");
    expect(obj.nested.note).toBe("[REDACTED]");
    expect(obj.username).toBe("Administrator");
  });

  it("blocks host OS targets and out-of-bounds VM coordinates", () => {
    const badHost = validateActionProposal({
      action: "click",
      target: "browser address bar chrome://settings",
      machine: "host",
      expectedResult: "open settings",
      confidence: 0.9,
      requiresConfirmation: false,
      rationale: "",
    }, SURFACE);
    expect(badHost.valid).toBe(false);

    const outOfBounds = validateActionProposal({
      action: "click",
      target: "Start button",
      machine: "SRV-01",
      expectedResult: "open start",
      confidence: 0.9,
      requiresConfirmation: false,
      rationale: "",
      targetCoords: { x: 1150, y: 12 },
    }, SURFACE);
    expect(outOfBounds.valid).toBe(false);
  });

  it("forces confirmation on destructive or low-confidence actions", () => {
    const endLab = validateActionProposal({
      action: "click_dom",
      target: "End Lab button",
      machine: "instructions_pane",
      expectedResult: "Lab ends",
      confidence: 0.95,
      requiresConfirmation: false,
      rationale: "",
    }, SURFACE);
    expect(endLab.valid).toBe(true);
    expect(endLab.requiresConfirmation).toBe(true);
  });
});

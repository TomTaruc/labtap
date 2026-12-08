import { describe, expect, it } from "vitest";
import {
  ALL_EXECUTION_STATES,
  computeBackoffDelayMs,
  ExecutionStateMachine,
  shouldEscalateRetry,
} from "../../src/shared/stateMachine";

describe("ExecutionStateMachine & Retry Logic", () => {
  it("contains all 13 required states", () => {
    expect(ALL_EXECUTION_STATES).toHaveLength(13);
    expect(ALL_EXECUTION_STATES).toContain("NEEDS_USER_INPUT");
    expect(ALL_EXECUTION_STATES).toContain("RETRYING");
    expect(ALL_EXECUTION_STATES).toContain("VERIFYING");
  });

  it("enforces valid transitions and rejects invalid jumps", () => {
    const fsm = new ExecutionStateMachine("IDLE");
    expect(fsm.transition("CONNECTING", "start")).toBe("CONNECTING");
    expect(fsm.transition("ANALYZING", "ready")).toBe("ANALYZING");
    expect(fsm.transition("PLANNING", "parsed")).toBe("PLANNING");
    expect(fsm.transition("EXECUTING", "step 1")).toBe("EXECUTING");
    expect(fsm.transition("VERIFYING", "check")).toBe("VERIFYING");
    expect(fsm.transition("COMPLETED", "done")).toBe("COMPLETED");

    // Cannot jump directly from COMPLETED to EXECUTING without ANALYZING
    expect(() => fsm.transition("EXECUTING", "illegal")).toThrow(/Invalid state transition/);
  });

  it("forceStop transitions immediately from any state", () => {
    const fsm = new ExecutionStateMachine("EXECUTING");
    expect(fsm.forceStop("Ctrl+Shift+X")).toBe("STOPPED");
    expect(fsm.history[fsm.history.length - 1].to).toBe("STOPPED");
  });

  it("computes bounded exponential backoff and escalates after 3 failed attempts", () => {
    expect(computeBackoffDelayMs(1)).toBe(600);
    expect(computeBackoffDelayMs(2)).toBe(1200);
    expect(computeBackoffDelayMs(3)).toBe(2400);
    expect(computeBackoffDelayMs(6)).toBe(4000);

    expect(shouldEscalateRetry(1)).toBe(false);
    expect(shouldEscalateRetry(2)).toBe(false);
    expect(shouldEscalateRetry(3)).toBe(true);
  });
});

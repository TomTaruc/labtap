import type { ExecutionState } from "./types";

export const ALL_EXECUTION_STATES: readonly ExecutionState[] = [
  "IDLE",
  "CONNECTING",
  "ANALYZING",
  "PLANNING",
  "EXECUTING",
  "WAITING",
  "VERIFYING",
  "RETRYING",
  "PAUSED",
  "NEEDS_USER_INPUT",
  "COMPLETED",
  "FAILED",
  "STOPPED",
] as const;

const ALLOWED_TRANSITIONS: Record<ExecutionState, ExecutionState[]> = {
  IDLE: ["CONNECTING", "ANALYZING", "STOPPED"],
  CONNECTING: ["ANALYZING", "WAITING", "PAUSED", "NEEDS_USER_INPUT", "FAILED", "STOPPED"],
  ANALYZING: ["PLANNING", "WAITING", "PAUSED", "NEEDS_USER_INPUT", "COMPLETED", "FAILED", "STOPPED"],
  PLANNING: ["EXECUTING", "NEEDS_USER_INPUT", "PAUSED", "COMPLETED", "FAILED", "STOPPED"],
  EXECUTING: ["WAITING", "VERIFYING", "RETRYING", "PAUSED", "NEEDS_USER_INPUT", "FAILED", "STOPPED"],
  WAITING: ["ANALYZING", "VERIFYING", "RETRYING", "PAUSED", "NEEDS_USER_INPUT", "FAILED", "STOPPED"],
  VERIFYING: ["ANALYZING", "PLANNING", "RETRYING", "COMPLETED", "PAUSED", "NEEDS_USER_INPUT", "FAILED", "STOPPED"],
  RETRYING: ["ANALYZING", "EXECUTING", "WAITING", "PAUSED", "NEEDS_USER_INPUT", "FAILED", "STOPPED"],
  PAUSED: ["CONNECTING", "ANALYZING", "PLANNING", "EXECUTING", "STOPPED", "IDLE"],
  NEEDS_USER_INPUT: ["ANALYZING", "PLANNING", "EXECUTING", "PAUSED", "STOPPED", "IDLE"],
  COMPLETED: ["IDLE", "ANALYZING", "STOPPED"],
  FAILED: ["IDLE", "CONNECTING", "ANALYZING", "RETRYING", "STOPPED"],
  STOPPED: ["IDLE", "CONNECTING", "ANALYZING"],
};

export interface RetryPolicy {
  maxAttempts: number;
  baseDelayMs: number;
  maxDelayMs: number;
}

export const DEFAULT_RETRY_POLICY: RetryPolicy = {
  maxAttempts: 3,
  baseDelayMs: 600,
  maxDelayMs: 4000,
};

export class ExecutionStateMachine {
  private _state: ExecutionState;
  private _history: Array<{ from: ExecutionState; to: ExecutionState; reason: string; at: string }> = [];

  constructor(initial: ExecutionState = "IDLE") {
    this._state = initial;
  }

  get state(): ExecutionState {
    return this._state;
  }

  get history() {
    return [...this._history];
  }

  canTransition(next: ExecutionState): boolean {
    if (next === this._state) return true;
    return ALLOWED_TRANSITIONS[this._state].includes(next);
  }

  transition(next: ExecutionState, reason = ""): ExecutionState {
    if (!this.canTransition(next)) {
      throw new Error(`Invalid state transition: ${this._state} -> ${next} (${reason})`);
    }
    const prev = this._state;
    this._state = next;
    this._history.push({
      from: prev,
      to: next,
      reason,
      at: new Date().toISOString(),
    });
    if (this._history.length > 100) {
      this._history.shift();
    }
    return this._state;
  }

  forceStop(reason = "Emergency stop"): ExecutionState {
    const prev = this._state;
    this._state = "STOPPED";
    this._history.push({ from: prev, to: "STOPPED", reason, at: new Date().toISOString() });
    return this._state;
  }
}

export function computeBackoffDelayMs(attempt: number, policy: RetryPolicy = DEFAULT_RETRY_POLICY): number {
  const safeAttempt = Math.max(1, attempt);
  const exp = policy.baseDelayMs * Math.pow(2, safeAttempt - 1);
  return Math.min(policy.maxDelayMs, exp);
}

export function shouldEscalateRetry(attemptCount: number, policy: RetryPolicy = DEFAULT_RETRY_POLICY): boolean {
  return attemptCount >= policy.maxAttempts;
}

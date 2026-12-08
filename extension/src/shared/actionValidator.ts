import type { ActionProposal, ActionType, DesktopSurfaceInfo } from "./types";

const ALLOWED_ACTIONS: ReadonlySet<ActionType> = new Set([
  "read",
  "click",
  "double_click",
  "right_click",
  "drag",
  "scroll",
  "type_text",
  "key_combo",
  "open_app",
  "change_setting",
  "run_command",
  "inspect_result",
  "select_vm",
  "login_vm",
  "click_dom",
  "verify_dom",
  "navigate_next",
  "navigate_prev",
  "check_task",
  "verify_lab_checks",
  "fill_instruction_input",
  "wait",
  "pause_for_user",
]);

const DESTRUCTIVE_PATTERNS = [
  /\bend\s+lab\b/i,
  /\bsubmit\s+(?:lab|assessment|final|exam|quiz)\b/i,
  /\breset\s+(?:machine|vm|virtual\s+machine|lab)\b/i,
  /\bformat\s+[a-z]:/i,
  /\brm\s+-rf\b/i,
  /\bdel\s+\/f\s+\/s\b/i,
  /\bshutdown\s+\/[sr]\b/i,
  /\bgrade\s+lab\b/i,
];

const FORBIDDEN_HOST_TARGETS = [
  /\bchrome:\/\//i,
  /\baddress\s+bar\b/i,
  /\bhost\s+(?:os|desktop|machine|computer|explorer)\b/i,
  /\bother\s+tab\b/i,
  /\bgmail\b/i,
  /\bbrowser\s+passwords?\b/i,
];

export interface ActionValidationResult {
  valid: boolean;
  requiresConfirmation: boolean;
  errors: string[];
  warnings: string[];
}

export function validateActionProposal(
  proposal: ActionProposal,
  surface?: DesktopSurfaceInfo | null
): ActionValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  let requiresConfirmation = Boolean(proposal.requiresConfirmation);

  if (!ALLOWED_ACTIONS.has(proposal.action)) {
    errors.push(`Unsupported action type: '${String(proposal.action)}'`);
  }

  if (!proposal.target || proposal.target.trim().length === 0) {
    errors.push("Action target must be non-empty.");
  }

  if (typeof proposal.confidence !== "number" || Number.isNaN(proposal.confidence) || proposal.confidence < 0 || proposal.confidence > 1) {
    errors.push("Confidence must be a number between 0 and 1.");
  } else if (proposal.confidence < 0.5) {
    warnings.push(`Low confidence (${Math.round(proposal.confidence * 100)}%); confirmation required.`);
    requiresConfirmation = true;
  }

  const combinedText = `${proposal.target} ${proposal.inputValue ?? ""} ${proposal.expectedResult} ${proposal.rationale}`;
  for (const forbidden of FORBIDDEN_HOST_TARGETS) {
    if (forbidden.test(combinedText)) {
      errors.push("Action appears to target host OS or unauthorized browser surfaces outside the lab.");
      break;
    }
  }

  for (const destructive of DESTRUCTIVE_PATTERNS) {
    if (destructive.test(combinedText)) {
      requiresConfirmation = true;
      warnings.push("Potentially irreversible or assessed submission action detected; explicit confirmation required.");
      break;
    }
  }

  // Validate guest coordinates stay inside the detected virtual desktop surface
  if (
    proposal.targetCoords &&
    surface &&
    surface.detected &&
    !["click_dom", "verify_dom", "navigate_next", "navigate_prev", "select_vm", "check_task", "verify_lab_checks", "fill_instruction_input"].includes(proposal.action)
  ) {
    const minX = surface.viewportRect.x + surface.iframeOffsetX;
    const minY = surface.viewportRect.y + surface.iframeOffsetY;
    const maxX = minX + surface.viewportRect.width;
    const maxY = minY + surface.viewportRect.height;

    const { x, y } = proposal.targetCoords;
    if (x < minX || x > maxX || y < minY || y > maxY) {
      errors.push(
        `Target coordinates (${x}, ${y}) fall outside virtual desktop bounds [${minX},${minY}..${maxX},${maxY}].`
      );
    }
  }

  return {
    valid: errors.length === 0,
    requiresConfirmation,
    errors,
    warnings,
  };
}

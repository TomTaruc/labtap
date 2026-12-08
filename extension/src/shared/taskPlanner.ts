import type {
  ActionProposal,
  CheckYourWorkStatus,
  ParsedInstructionPage,
  ResourceVmInfo,
  StructuredTask,
} from "./types";

export interface LocalPlanResult {
  tasks: StructuredTask[];
  nextProposal: ActionProposal | null;
  warnings: string[];
}

export function planTasksLocally(params: {
  parsed: ParsedInstructionPage;
  activeVm: string;
  availableVms: ResourceVmInfo[];
  vmScreenState: string;
  hasNextPage?: boolean;
  checkYourWork?: CheckYourWorkStatus;
}): LocalPlanResult {
  const { parsed, activeVm, availableVms, vmScreenState, checkYourWork } = params;
  const hasNext = params.hasNextPage ?? parsed.pageNumber < parsed.totalPages;
  const tasks: StructuredTask[] = [];
  const warnings: string[] = [];
  const page = parsed.pageNumber;

  // Section 11 Reference Screenshot Acceptance Scenario:
  // Instructions pane display settings (Settings gear -> verify text-size & color-mode -> close -> Next).
  // Must NOT attempt VM login even if Administrator login screen is visible on the left!
  if (parsed.involvesPaneSettings && !parsed.involvesVmInteraction) {
    const t1 = `p${page}-open-settings`;
    const t2 = `p${page}-verify-display-options`;
    const t3 = `p${page}-close-settings`;
    const t4 = `p${page}-next-page`;

    tasks.push({
      taskId: t1,
      instructionPage: page,
      originalInstruction: "Open the Settings dialog in the instructions pane.",
      targetVm: "instructions_pane",
      requiredApplication: "Skillable Instructions Pane",
      requiredAction: "click_dom",
      targetElement: "Settings gear button",
      expectedResult: "Settings dialog opens and display options become visible",
      verificationMethod: "dom_settings_dialog_open",
      dependencies: [],
      status: "pending",
      retryCount: 0,
      confidence: 0.98,
      requiresConfirmation: false,
      isOptional: false,
      domSelector: "[data-labpilot='settings-gear'], button[aria-label*='Settings' i], .settings-gear, #settingsBtn",
    });

    tasks.push({
      taskId: t2,
      instructionPage: page,
      originalInstruction:
        "Verify that text-size and color-mode options are visible; leave optional display settings unchanged.",
      targetVm: "instructions_pane",
      requiredApplication: "Skillable Instructions Pane",
      requiredAction: "verify_dom",
      targetElement: "Text size and color mode options",
      expectedResult: "Text size and color mode controls are visible and unchanged",
      verificationMethod: "dom_display_options_visible",
      dependencies: [t1],
      status: "pending",
      retryCount: 0,
      confidence: 0.98,
      requiresConfirmation: false,
      isOptional: false,
    });

    tasks.push({
      taskId: t3,
      instructionPage: page,
      originalInstruction: "Close the Settings dialog and verify the instructions pane is restored.",
      targetVm: "instructions_pane",
      requiredApplication: "Skillable Instructions Pane",
      requiredAction: "click_dom",
      targetElement: "Close Settings button",
      expectedResult: "Settings dialog is closed and instructions pane is restored",
      verificationMethod: "dom_settings_dialog_closed",
      dependencies: [t2],
      status: "pending",
      retryCount: 0,
      confidence: 0.98,
      requiresConfirmation: false,
      isOptional: false,
      domSelector: "[data-labpilot='settings-close'], .settings-dialog button[aria-label*='Close' i], #closeSettingsBtn",
    });

    if (hasNext) {
      tasks.push({
        taskId: t4,
        instructionPage: page,
        originalInstruction: `Click Next to proceed from page ${page} to page ${page + 1}.`,
        targetVm: "instructions_pane",
        requiredApplication: "Skillable Instructions Pane",
        requiredAction: "navigate_next",
        targetElement: "Next button",
        expectedResult: `Page advances beyond page ${page}`,
        verificationMethod: "dom_page_incremented",
        dependencies: [t3],
        status: "pending",
        retryCount: 0,
        confidence: 0.98,
        requiresConfirmation: false,
        isOptional: false,
        domSelector: "[data-labpilot='next-page'], button.next-page, #nextPageBtn",
      });
    }

    if (vmScreenState === "login_screen") {
      warnings.push(
        "Administrator login screen is visible, but current instruction only targets the instructions pane; skipping VM login."
      );
    }

    return {
      tasks,
      nextProposal: taskToProposal(
        tasks[0],
        "Current instruction is about changing instructions pane display via Settings gear; VM login is not required."
      ),
      warnings,
    };
  }

  let prevTaskId: string | null = null;
  let currentVm = activeVm || availableVms[0]?.name || "current_lab_vm";
  let prependedSelectVm = false;
  let prependedLoginVm = false;

  // Only prepend select_vm at the top of the page when the VERY FIRST actionable step requires a different VM
  // (never hoist a mid-page "Switch to Linux01" above earlier KaliLinux steps!).
  const firstActionableStep = parsed.steps.find(
    (s) => !s.isExplanatoryOnly && !s.alreadyCompleted && s.actionHint !== "read" && !s.isVerifyCheckbox
  );
  const firstStepNeedsSwitch =
    firstActionableStep?.actionHint === "select_vm" && firstActionableStep.targetVm
      ? firstActionableStep.targetVm
      : firstActionableStep?.targetVm && firstActionableStep.targetVm.toLowerCase() !== currentVm.toLowerCase()
      ? firstActionableStep.targetVm
      : null;

  if (parsed.involvesVmInteraction && firstStepNeedsSwitch && firstStepNeedsSwitch.toLowerCase() !== currentVm.toLowerCase()) {
    const neededVm = firstStepNeedsSwitch;
    const selId = `p${page}-select-vm-${neededVm}`;
    tasks.push({
      taskId: selId,
      instructionPage: page,
      originalInstruction: `Switch active virtual machine to ${neededVm}.`,
      targetVm: neededVm,
      requiredApplication: "Skillable Resources Tab",
      requiredAction: "select_vm",
      targetElement: `VM ${neededVm}`,
      inputValue: neededVm,
      expectedResult: `Active virtual machine changes to ${neededVm}`,
      verificationMethod: "dom_active_vm_matches",
      dependencies: [],
      status: "pending",
      retryCount: 0,
      confidence: 0.94,
      requiresConfirmation: false,
      isOptional: false,
    });
    prevTaskId = selId;
    currentVm = neededVm;
    prependedSelectVm = true;
  }

  // Only prepend login_vm when screen is genuinely a login screen AND not already a Linux/Windows terminal!
  if (parsed.involvesVmInteraction && vmScreenState === "login_screen") {
    const loginId = `p${page}-login-${currentVm}`;
    tasks.push({
      taskId: loginId,
      instructionPage: page,
      originalInstruction: `Sign in to ${currentVm} using lab-supplied credentials.`,
      targetVm: currentVm,
      requiredApplication: "Guest OS Login Screen",
      requiredAction: "login_vm",
      targetElement: "Password field",
      expectedResult: "Guest desktop becomes visible after sign-in",
      verificationMethod: "vision_desktop_ready",
      dependencies: prevTaskId ? [prevTaskId] : [],
      status: "pending",
      retryCount: 0,
      confidence: 0.9,
      requiresConfirmation: false,
      isOptional: false,
    });
    prevTaskId = loginId;
    prependedLoginVm = true;
  }

  // Deduplicate commands per VM section so summary bullets + hints don't run twice on the same VM,
  // while still allowing Linux01 to run its own `sudo su` + `Passw0rd!` after switching from KaliLinux!
  const seenCommands = new Set<string>();
  let sectionVm = currentVm;

  for (const step of parsed.steps) {
    // CRITICAL: Never turn pure explanatory / read-only prose paragraphs or Check-Your-Work boxes into manual tasks!
    if (step.isExplanatoryOnly || step.alreadyCompleted || step.actionHint === "read" || step.isVerifyCheckbox) continue;
    if (step.isOptional && !step.isQuestion) continue;
    if (step.actionHint === "navigate_next") continue;
    if (prependedLoginVm && step.actionHint === "login_vm") continue;

    // Update section VM sequentially whenever an instruction says "Switch to <VM>"
    if (step.actionHint === "select_vm" && step.targetVm) {
      if (prependedSelectVm && step.targetVm.toLowerCase() === sectionVm.toLowerCase()) {
        continue;
      }
      sectionVm = step.targetVm;
    } else if (prependedSelectVm && step.actionHint === "select_vm") {
      continue;
    }

    const taskId = `p${page}-s${step.stepIndex}`;
    const targetVm =
      step.actionHint === "select_vm"
        ? step.targetVm || sectionVm
        : parsed.involvesVmInteraction
        ? sectionVm
        : "instructions_pane";
    const targetElement = step.uiTargets[0] || step.requiredApplication || "active_window";
    let inputValue = step.commands[0] ?? step.exactValues[0];
    if (step.actionHint === "select_vm" && !inputValue) {
      inputValue = targetVm;
    }
    if (!inputValue && step.actionHint === "open_app" && step.requiredApplication) {
      inputValue = step.requiredApplication;
    }
    // Never schedule empty run_command/type_text OR bare port numbers (e.g. "8088") as terminal commands
    if (step.actionHint === "run_command" || step.actionHint === "type_text") {
      if (!inputValue || /^\d{1,5}$/.test(inputValue.trim())) {
        continue;
      }
      const cmdKey = `${sectionVm.toLowerCase()}::${inputValue.trim()}`;
      if (seenCommands.has(cmdKey)) continue;
      seenCommands.add(cmdKey);
    }
    const requiresConfirmation = step.isDestructive || step.isQuestion;

    let verificationMethod = "vision_visual_and_ocr";
    if (step.actionHint === "select_vm") verificationMethod = "dom_active_vm_matches";
    else if (step.actionHint === "login_vm") verificationMethod = "vision_desktop_ready";
    else if (step.actionHint === "check_task") verificationMethod = "dom_checkbox_checked";
    else if (step.actionHint === "fill_instruction_input") verificationMethod = "dom_input_filled";
    else if (step.actionHint === "inspect_result") verificationMethod = "observation_check";

    tasks.push({
      taskId,
      instructionPage: page,
      originalInstruction: step.originalInstruction,
      targetVm: step.actionHint === "fill_instruction_input" ? currentVm : targetVm,
      requiredApplication:
        step.actionHint === "fill_instruction_input"
          ? "Terminal + Instructions Textbox"
          : step.requiredApplication || (parsed.involvesVmInteraction ? "Guest OS" : "Instructions Pane"),
      requiredAction: step.actionHint,
      targetElement: step.actionHint === "fill_instruction_input" ? "Instruction textbox" : targetElement,
      inputValue,
      expectedResult:
        step.actionHint === "run_command"
          ? "Command executes cleanly in terminal without errors"
          : step.actionHint === "open_app"
          ? `${step.requiredApplication || "Application"} opens on guest desktop`
          : step.actionHint === "check_task"
          ? "Instruction checkbox is checked"
          : step.actionHint === "fill_instruction_input"
          ? "Observed value from VM is entered into the instruction textbox"
          : step.actionHint === "inspect_result"
          ? "Observed state recorded from lab environment"
          : "Expected UI state is visible",
      verificationMethod,
      dependencies: prevTaskId ? [prevTaskId] : [],
      status: "pending",
      retryCount: 0,
      confidence: step.isQuestion ? 0.78 : 0.9,
      requiresConfirmation,
      isOptional: step.isOptional,
      domSelector: step.domSelector,
      nativeTypeButtonSelector: step.nativeTypeButtonSelector,
    });
    prevTaskId = taskId;
  }

  // If the page has Skillable's "Check your work" Verify button and unchecked checks remain,
  // ALWAYS verify all lab checks pass BEFORE clicking Next!
  if (checkYourWork?.hasVerifyButton && (checkYourWork.total === 0 || checkYourWork.passed < checkYourWork.total)) {
    const verifyId = `p${page}-verify-checks`;
    tasks.push({
      taskId: verifyId,
      instructionPage: page,
      originalInstruction: `Click Verify under 'Check your work' and confirm all ${checkYourWork.total || "lab"} requirement checks pass before proceeding.`,
      targetVm: "instructions_pane",
      requiredApplication: "Skillable Check Your Work",
      requiredAction: "verify_lab_checks",
      targetElement: "Verify button",
      expectedResult: "All 'Check your work' requirements are checked and verified",
      verificationMethod: "dom_all_checks_passed",
      dependencies: prevTaskId ? [prevTaskId] : [],
      status: "pending",
      retryCount: 0,
      confidence: 0.97,
      requiresConfirmation: false,
      isOptional: false,
    });
    prevTaskId = verifyId;
  }

  if (hasNext && !tasks.some((t) => t.requiredAction === "navigate_next")) {
    tasks.push({
      taskId: `p${page}-next-page`,
      instructionPage: page,
      originalInstruction: `Click Next to proceed to the next instruction page.`,
      targetVm: "instructions_pane",
      requiredApplication: "Skillable Instructions Pane",
      requiredAction: "navigate_next",
      targetElement: "Next button",
      expectedResult: `Instructions pane advances to the next page`,
      verificationMethod: "dom_page_incremented",
      dependencies: prevTaskId ? [prevTaskId] : [],
      status: "pending",
      retryCount: 0,
      confidence: 0.96,
      requiresConfirmation: false,
      isOptional: false,
      domSelector: "[data-labpilot='next-page'], button.next-page, #nextPageBtn",
    });
  }

  return {
    tasks,
    nextProposal: tasks[0] ? taskToProposal(tasks[0], "Next verified planned step on current instruction page.") : null,
    warnings,
  };
}

export function taskToProposal(task: StructuredTask, rationale: string): ActionProposal {
  return {
    action: task.requiredAction,
    target: task.targetElement,
    machine: task.targetVm,
    inputValue: task.inputValue,
    expectedResult: task.expectedResult,
    confidence: task.confidence,
    requiresConfirmation: task.requiresConfirmation,
    rationale,
  };
}

import { describe, expect, it } from "vitest";
import { extractCleanCommandText } from "../../src/content/instructionReader";
import { parseInstructionsLocally } from "../../src/shared/instructionParser";
import { planTasksLocally } from "../../src/shared/taskPlanner";
import type { ResourceVmInfo } from "../../src/shared/types";

const VMS: ResourceVmInfo[] = [
  { name: "SRV-01", osType: "windows", username: "Administrator", hasCredentials: true, isActive: true },
  { name: "LINUX-02", osType: "linux", username: "student", hasCredentials: true, isActive: false },
];

describe("Instruction parsing & task planning", () => {
  it("handles Section 11 Page 3 Settings acceptance scenario without attempting VM login", () => {
    const parsed = parseInstructionsLocally({
      pageNumber: 3,
      totalPages: 11,
      activeVm: "SRV-01",
      availableVms: VMS,
      blocks: [
        { tag: "h2", text: "Changing the Display of the Instructions Pane", isCode: false, isTypeText: false, isCheckbox: false, checked: false, order: 1 },
        { tag: "p", text: "You can change the display of the instructions pane at any time without logging into the virtual machine.", isCode: false, isTypeText: false, isCheckbox: false, checked: false, order: 2 },
        { tag: "p", text: "Click the Settings gear in the instructions pane to open display options for text-size and color-mode.", isCode: false, isTypeText: false, isCheckbox: false, checked: false, order: 3 },
        { tag: "p", text: "Leave optional settings unchanged unless desired, close the Settings dialog, and click Next.", isCode: false, isTypeText: false, isCheckbox: false, checked: false, order: 4 },
      ],
    });

    expect(parsed.involvesPaneSettings).toBe(true);
    expect(parsed.involvesVmInteraction).toBe(false);

    const plan = planTasksLocally({
      parsed,
      activeVm: "SRV-01",
      availableVms: VMS,
      vmScreenState: "login_screen",
    });

    expect(plan.tasks.map((t) => t.requiredAction)).toEqual([
      "click_dom",
      "verify_dom",
      "click_dom",
      "navigate_next",
    ]);
    expect(plan.tasks.some((t) => t.requiredAction === "login_vm")).toBe(false);
    expect(plan.warnings.some((w) => w.toLowerCase().includes("login screen"))).toBe(true);
  });

  it("preserves exact command capitalization, paths, multi-VM switches, and destructive confirmation flags", () => {
    const parsed = parseInstructionsLocally({
      pageNumber: 5,
      totalPages: 11,
      activeVm: "SRV-01",
      availableVms: VMS,
      blocks: [
        { tag: "p", text: "Switch to LINUX-02 and open Terminal.", isCode: false, isTypeText: false, isCheckbox: false, checked: false, order: 1 },
        { tag: "code", text: "grep -i 'PermitRootLogin' /etc/ssh/sshd_config", isCode: true, isTypeText: false, isCheckbox: false, checked: false, order: 2 },
        { tag: "checkbox", text: "Verified SSH configuration", isCode: false, isTypeText: false, isCheckbox: true, checked: false, order: 3 },
        { tag: "p", text: "Click End Lab to finish.", isCode: false, isTypeText: false, isCheckbox: false, checked: false, order: 4 },
      ],
    });

    expect(parsed.involvesVmInteraction).toBe(true);
    expect(parsed.requiredVms).toContain("LINUX-02");

    const cmdStep = parsed.steps.find((s) => s.commands.length > 0);
    expect(cmdStep?.commands[0]).toBe("grep -i 'PermitRootLogin' /etc/ssh/sshd_config");

    const plan = planTasksLocally({
      parsed,
      activeVm: "SRV-01",
      availableVms: VMS,
      vmScreenState: "login_screen",
    });

    expect(plan.tasks[0].requiredAction).toBe("select_vm");
    expect(plan.tasks[0].targetVm).toBe("LINUX-02");
    expect(plan.tasks[1].requiredAction).toBe("login_vm");
    const endLabTask = plan.tasks.find((t) => t.originalInstruction.includes("End Lab"));
    expect(endLabTask?.requiresConfirmation).toBe(true);
  });

  it("handles live Cengage introductory Page 1 prose by planning ONLY navigate_next (zero bogus read/VM tasks)", () => {
    const parsed = parseInstructionsLocally({
      pageNumber: 1,
      totalPages: 2,
      activeVm: "current_lab_vm",
      availableVms: [],
      blocks: [
        { tag: "h2", text: "Navigating the Cengage Virtual Lab interface", isCode: false, isTypeText: false, isCheckbox: false, checked: false, order: 1 },
        { tag: "p", text: "Welcome to Cengage Virtual Labs!", isCode: false, isTypeText: false, isCheckbox: false, checked: false, order: 2 },
        { tag: "p", text: "Cengage Virtual Labs may be a little different from other online learning materials you've experienced. With Cengage Virtual Labs, learning happens through hands-on exercises (also known as labs), rather than presentations or videos.", isCode: false, isTypeText: false, isCheckbox: false, checked: false, order: 3 },
      ],
    });

    const plan = planTasksLocally({
      parsed,
      activeVm: "current_lab_vm",
      availableVms: [],
      vmScreenState: "unknown",
      hasNextPage: true,
    });

    expect(plan.tasks).toHaveLength(1);
    expect(plan.tasks[0].requiredAction).toBe("navigate_next");
  });

  it("handles live KaliLinux Wazuh lab: sudo su runs with Enter, hints ignored, and IPv4 textbox planned as fill_instruction_input", () => {
    const parsed = parseInstructionsLocally({
      pageNumber: 1,
      totalPages: 2,
      activeVm: "KaliLinux",
      availableVms: [{ name: "KaliLinux", osType: "linux", hasCredentials: true, isActive: true }],
      blocks: [
        {
          tag: "p",
          text: "The Wazuh manager, dashboard, and indexer are already installed and running on KaliLinux. KaliLinux and Linux01 run in console-only mode in this environment (no desktop).",
          isCode: false,
          isTypeText: false,
          isCheckbox: false,
          checked: false,
          order: 0,
        },
        { tag: "type_text", text: "sudo su", isCode: false, isTypeText: true, isCheckbox: false, checked: false, order: 1 },
        { tag: "p", text: "Expand this hint for guidance on finding the manager's IP address.", isCode: false, isTypeText: false, isCheckbox: false, checked: false, order: 2 },
        {
          tag: "text_input",
          text: "In the same Terminal window, determine the Wazuh manager's IPv4 address, and then enter it into the following textbox.",
          isCode: false,
          isTypeText: false,
          isCheckbox: false,
          isTextInput: true,
          inputValue: "",
          checked: false,
          selector: "[data-labpilot-input-id='lp-in-1']",
          order: 3,
        },
      ],
    });

    const plan = planTasksLocally({
      parsed,
      activeVm: "KaliLinux",
      availableVms: [{ name: "KaliLinux", osType: "linux", hasCredentials: true, isActive: true }],
      vmScreenState: "terminal_active",
      hasNextPage: true,
    });

    expect(plan.tasks.map((t) => t.requiredAction)).toEqual([
      "run_command",
      "fill_instruction_input",
      "navigate_next",
    ]);
    expect(plan.tasks[0].inputValue).toBe("sudo su");
    expect(plan.tasks[1].verificationMethod).toBe("dom_input_filled");
    expect(plan.tasks[1].domSelector).toBe("[data-labpilot-input-id='lp-in-1']");
  });

  it("strips Skillable Type/Copy button labels from <pre> code blocks cleanly", () => {
    const pre = document.createElement("pre");
    pre.innerHTML = `<button class="type-button">Type</button><button class="copy-button">Copy</button><code>systemctl restart wazuh-dashboard</code>`;
    expect(extractCleanCommandText(pre)).toBe("systemctl restart wazuh-dashboard");

    const plain = document.createElement("div");
    plain.textContent = "TypeCopysystemctl status wazuh-dashboard";
    expect(extractCleanCommandText(plain)).toBe("systemctl status wazuh-dashboard");
  });

  it("never scrapes English prose after 'sudo', deduplicates commands, and gates Next behind Check Your Work Verify", () => {
    const parsed = parseInstructionsLocally({
      pageNumber: 2,
      totalPages: 3,
      activeVm: "KaliLinux",
      availableVms: [{ name: "KaliLinux", osType: "linux", hasCredentials: true, isActive: true }],
      blocks: [
        {
          tag: "li",
          text: "In the Terminal window on KaliLinux, elevate to root by using sudo su and Passw0rd! as the password, and then reconfigure the Wazuh dashboard to listen on port 8088.",
          isCode: false,
          isTypeText: false,
          isCheckbox: false,
          checked: false,
          order: 1,
        },
        { tag: "pre", text: "sudo su", isCode: true, isTypeText: false, isCheckbox: false, checked: false, order: 2 },
        { tag: "pre", text: "Passw0rd!", isCode: true, isTypeText: false, isCheckbox: false, checked: false, order: 3 },
        {
          tag: "checkbox",
          text: "Verify that you have enrolled Linux01 as an active Wazuh agent.",
          isCode: false,
          isTypeText: false,
          isCheckbox: true,
          isVerifyCheckbox: true,
          checked: false,
          order: 4,
        },
      ],
    });

    const plan = planTasksLocally({
      parsed,
      activeVm: "KaliLinux",
      availableVms: [{ name: "KaliLinux", osType: "linux", hasCredentials: true, isActive: true }],
      vmScreenState: "terminal_active",
      hasNextPage: true,
      checkYourWork: {
        hasVerifyButton: true,
        total: 4,
        passed: 0,
        uncheckedLabels: ["Verify that you have enrolled Linux01 as an active Wazuh agent."],
      },
    });

    // Must never contain any prose-scraped sudo sentence or manual click on verify checkbox
    expect(plan.tasks.some((t) => (t.inputValue || "").includes("as the password"))).toBe(false);
    expect(plan.tasks.some((t) => t.requiredAction === "check_task")).toBe(false);
    expect(plan.tasks.map((t) => t.requiredAction)).toEqual([
      "run_command",
      "run_command",
      "verify_lab_checks",
      "navigate_next",
    ]);
    expect(plan.tasks[0].inputValue).toBe("sudo su");
    expect(plan.tasks[1].inputValue).toBe("Passw0rd!");
    expect(plan.tasks[2].verificationMethod).toBe("dom_all_checks_passed");
  });

  it("tracks per-section VM switches (KaliLinux -> Linux01) without mixing VMs or executing bare port numbers like 8088", () => {
    const parsed = parseInstructionsLocally({
      pageNumber: 2,
      totalPages: 3,
      activeVm: "KaliLinux",
      availableVms: [
        { name: "KaliLinux", osType: "linux", hasCredentials: true, isActive: true },
        { name: "Linux01", osType: "linux", hasCredentials: true, isActive: false },
      ],
      blocks: [
        { tag: "pre", text: "sudo su", isCode: true, isTypeText: false, isCheckbox: false, checked: false, order: 1 },
        { tag: "pre", text: "Passw0rd!", isCode: true, isTypeText: false, isCheckbox: false, checked: false, order: 2 },
        { tag: "type_text", text: "8088", isCode: false, isTypeText: true, isCheckbox: false, checked: false, order: 3 },
        { tag: "li", text: "Switch to Linux01, and then in the Terminal window, elevate to root.", isCode: false, isTypeText: false, isCheckbox: false, checked: false, order: 4 },
        { tag: "pre", text: "sudo su", isCode: true, isTypeText: false, isCheckbox: false, checked: false, order: 5 },
        { tag: "pre", text: "Passw0rd!", isCode: true, isTypeText: false, isCheckbox: false, checked: false, order: 6 },
      ],
    });

    const plan = planTasksLocally({
      parsed,
      activeVm: "KaliLinux",
      availableVms: [
        { name: "KaliLinux", osType: "linux", hasCredentials: true, isActive: true },
        { name: "Linux01", osType: "linux", hasCredentials: true, isActive: false },
      ],
      vmScreenState: "terminal_active",
      hasNextPage: false,
    });

    // Bare port 8088 must NOT be scheduled as a command
    expect(plan.tasks.some((t) => t.inputValue === "8088")).toBe(false);
    // KaliLinux gets sudo su + Passw0rd!, then select_vm Linux01, then Linux01 gets its own sudo su + Passw0rd!
    expect(plan.tasks.map((t) => `${t.requiredAction}@${t.targetVm}:${t.inputValue}`)).toEqual([
      "run_command@KaliLinux:sudo su",
      "run_command@KaliLinux:Passw0rd!",
      "select_vm@Linux01:Linux01",
      "run_command@Linux01:sudo su",
      "run_command@Linux01:Passw0rd!",
    ]);
  });
});

(function () {
  const TOTAL_PAGES = 11;
  const params = new URLSearchParams(window.location.search);
  let currentPage = Math.max(1, Math.min(TOTAL_PAGES, parseInt(params.get("page") || "3", 10) || 3));

  const PAGES = {
    1: {
      title: "Lab Overview and Environment",
      html: `
        <h2>Lab Overview</h2>
        <p>Welcome to the Cengage MindTap Virtual Lab environment.</p>
        <p>Review the environment and click Next to continue.</p>
      `,
    },
    2: {
      title: "Virtual Machine Toolbar",
      html: `
        <h2>Using the Virtual Machine Toolbar</h2>
        <p>The toolbar at the top of the virtual desktop displays your active machine and connection status.</p>
        <p>Click Next to explore instructions display settings.</p>
      `,
    },
    3: {
      title: "Changing the Display of the Instructions Pane",
      html: `
        <h2>Changing the Display of the Instructions Pane</h2>
        <p>You can change the display of the instructions pane at any time without logging into the virtual machine.</p>
        <ol>
          <li>Locate and click the Settings gear icon in the upper-right corner of the instructions pane.</li>
          <li>Verify that the Text Size and Color Mode display options are visible in the Settings dialog.</li>
          <li>Leave optional settings unchanged unless you wish to customize them, then close the Settings dialog.</li>
          <li>Click Next to continue to the next page.</li>
        </ol>
      `,
    },
    4: {
      title: "Sign In and Run Hostname in PowerShell",
      html: `
        <h2>Sign In to SRV-01 and Verify Hostname</h2>
        <ol>
          <li>Sign in to <strong>SRV-01</strong> using the lab-supplied Administrator password from the Resources tab.</li>
          <li>Open PowerShell on the SRV-01 desktop.</li>
          <li>Run the command <code>hostname</code> in PowerShell and verify the output displays SRV-01.</li>
        </ol>
        <label class="task-check-label">
          <input type="checkbox" id="chk-p4-hostname" data-task-id="p4-hostname" />
          <span>I verified the hostname output in PowerShell</span>
        </label>
      `,
    },
    5: {
      title: "Switch to LINUX-02 and Inspect System",
      html: `
        <h2>Working with LINUX-02</h2>
        <ol>
          <li>Open the Resources tab and switch to <strong>LINUX-02</strong>.</li>
          <li>Open Terminal on LINUX-02.</li>
          <li>Run the command <code>uname -a</code> and observe the kernel version.</li>
        </ol>
      `,
    },
  };

  function getPageHtml(page) {
    if (PAGES[page]) return PAGES[page].html;
    if (page === TOTAL_PAGES) {
      return `
        <h2>Lab Completion</h2>
        <p>Review all completed steps and verify your observed results.</p>
        <p>When ready, click End Lab to conclude the session.</p>
      `;
    }
    return `
      <h2>Lab Procedure Page ${page}</h2>
      <p>Review the environment on page ${page} and click Next when verified.</p>
    `;
  }

  const instContent = document.getElementById("instructionsContent");
  const resContent = document.getElementById("resourcesContent");
  const tabInst = document.getElementById("tabInstructions");
  const tabRes = document.getElementById("tabResources");
  const pageInd = document.getElementById("pageIndicator");
  const prevBtn = document.getElementById("prevPageBtn");
  const nextBtn = document.getElementById("nextPageBtn");
  const settingsBtn = document.getElementById("settingsBtn");
  const settingsDialog = document.getElementById("settingsDialog");
  const closeSettingsBtn = document.getElementById("closeSettingsBtn");
  const rightPane = document.getElementById("rightPane");
  const textSizeSelect = document.getElementById("textSizeSelect");
  const colorModeSelect = document.getElementById("colorModeSelect");

  function renderPage() {
    instContent.innerHTML = getPageHtml(currentPage);
    pageInd.textContent = `Page ${currentPage} of ${TOTAL_PAGES}`;
    prevBtn.disabled = currentPage <= 1;
    nextBtn.disabled = currentPage >= TOTAL_PAGES;
  }

  prevBtn.addEventListener("click", () => {
    if (currentPage > 1) {
      currentPage -= 1;
      renderPage();
    }
  });

  nextBtn.addEventListener("click", () => {
    if (currentPage < TOTAL_PAGES) {
      currentPage += 1;
      renderPage();
    }
  });

  tabInst.addEventListener("click", () => {
    tabInst.classList.add("active");
    tabInst.setAttribute("aria-selected", "true");
    tabRes.classList.remove("active");
    tabRes.setAttribute("aria-selected", "false");
    instContent.hidden = false;
    resContent.hidden = true;
  });

  tabRes.addEventListener("click", () => {
    tabRes.classList.add("active");
    tabRes.setAttribute("aria-selected", "true");
    tabInst.classList.remove("active");
    tabInst.setAttribute("aria-selected", "false");
    instContent.hidden = true;
    resContent.hidden = false;
  });

  settingsBtn.addEventListener("click", () => {
    settingsDialog.hidden = !settingsDialog.hidden;
  });

  closeSettingsBtn.addEventListener("click", () => {
    settingsDialog.hidden = true;
  });

  textSizeSelect.addEventListener("change", () => {
    rightPane.classList.remove("text-small", "text-large");
    if (textSizeSelect.value === "small") rightPane.classList.add("text-small");
    if (textSizeSelect.value === "large") rightPane.classList.add("text-large");
  });

  colorModeSelect.addEventListener("change", () => {
    rightPane.classList.toggle("dark-mode", colorModeSelect.value === "dark");
  });

  // VM switching and Type Password buttons in Resources tab
  document.querySelectorAll("[data-labpilot='vm-item']").forEach((item) => {
    const vmName = item.dataset.vmName;
    const selectBtn = item.querySelector("[data-labpilot='select-vm']");
    const typePwdBtn = item.querySelector("[data-labpilot='type-password']");
    const pwdEl = item.querySelector("[data-labpilot='vm-password']");

    selectBtn.addEventListener("click", () => {
      document.querySelectorAll("[data-labpilot='vm-item']").forEach((el) => {
        el.classList.remove("active");
        el.dataset.active = "false";
      });
      item.classList.add("active");
      item.dataset.active = "true";
      window.__SIM_VM__.setActiveVm(vmName);
    });

    typePwdBtn.addEventListener("click", () => {
      if (pwdEl && pwdEl.dataset.secretValue) {
        window.__SIM_VM__.typeIntoGuest(pwdEl.dataset.secretValue);
      }
    });
  });

  renderPage();
})();

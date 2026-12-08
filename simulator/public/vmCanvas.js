(function () {
  const canvas = document.getElementById("vmCanvas");
  const ctx = canvas.getContext("2d");

  const VM_CONFIGS = {
    "SRV-01": {
      os: "windows",
      username: "Administrator",
      expectedPassword: "LabPass!2026",
      loggedIn: false,
      passwordFocused: false,
      passwordBuffer: "",
      loginError: "",
      terminalOpen: false,
      terminalFocused: false,
      terminalInput: "",
      terminalLines: ["Windows PowerShell", "Copyright (C) Microsoft Corporation.", ""],
      startMenuOpen: false,
      lastClick: null,
    },
    "LINUX-02": {
      os: "linux",
      username: "student",
      expectedPassword: "LinuxLab#99",
      loggedIn: true,
      passwordFocused: false,
      passwordBuffer: "",
      loginError: "",
      terminalOpen: false,
      terminalFocused: false,
      terminalInput: "",
      terminalLines: ["Ubuntu 22.04.4 LTS (GNU/Linux 5.15.0 x86_64)", ""],
      startMenuOpen: false,
      lastClick: null,
    },
  };

  let activeVmName = "SRV-01";
  let loadingOverlay = false;
  let disconnectedOverlay = false;

  // Exposed state for simulator assertions and diagnostics
  window.__SIM_VM__ = {
    getActiveVm: () => activeVmName,
    getState: (name) => VM_CONFIGS[name || activeVmName],
    setActiveVm: (name) => {
      if (VM_CONFIGS[name]) {
        activeVmName = name;
        document.getElementById("activeVmName").textContent = name;
        render();
      }
    },
    typeIntoGuest: (text) => {
      const st = VM_CONFIGS[activeVmName];
      if (!st.loggedIn) {
        st.passwordFocused = true;
        st.passwordBuffer += text;
      } else if (st.terminalOpen) {
        st.terminalFocused = true;
        st.terminalInput += text;
      }
      render();
    },
    setLoading: (flag) => {
      loadingOverlay = flag;
      const badge = document.getElementById("connectionStatus");
      badge.textContent = flag ? "Connecting to virtual machine..." : "Connected";
      badge.className = flag ? "badge badge-warn" : "badge badge-ok";
      render();
    },
    setDisconnected: (flag) => {
      disconnectedOverlay = flag;
      const badge = document.getElementById("connectionStatus");
      badge.textContent = flag ? "Disconnected" : "Connected";
      badge.className = flag ? "badge badge-err" : "badge badge-ok";
      render();
    },
    resetVm: () => {
      const st = VM_CONFIGS[activeVmName];
      st.loggedIn = false;
      st.passwordBuffer = "";
      st.loginError = "";
      st.terminalOpen = false;
      st.terminalInput = "";
      render();
    },
  };

  function getCanvasCoords(evt) {
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    return {
      x: (evt.clientX - rect.left) * scaleX,
      y: (evt.clientY - rect.top) * scaleY,
    };
  }

  function runGuestCommand(st, cmd) {
    const trimmed = cmd.trim();
    const prompt = st.os === "windows" ? "PS C:\\Users\\Administrator> " : "student@linux-02:~$ ";
    st.terminalLines.push(prompt + trimmed);

    const lower = trimmed.toLowerCase();
    if (lower === "hostname") {
      st.terminalLines.push(activeVmName);
    } else if (lower.startsWith("ipconfig")) {
      st.terminalLines.push("Ethernet adapter Ethernet0:");
      st.terminalLines.push("   IPv4 Address. . . . . . . . . . . : 10.10.1.15");
      st.terminalLines.push("   Subnet Mask . . . . . . . . . . . : 255.255.255.0");
    } else if (lower === "whoami") {
      st.terminalLines.push(st.os === "windows" ? "srv-01\\administrator" : "student");
    } else if (lower.startsWith("uname")) {
      st.terminalLines.push("Linux linux-02 5.15.0-101-generic x86_64 GNU/Linux");
    } else if (lower.startsWith("pwd")) {
      st.terminalLines.push("/home/student");
    } else if (trimmed.length > 0) {
      st.terminalLines.push(`Executed: ${trimmed}`);
    }
    st.terminalLines.push("");
    if (st.terminalLines.length > 16) {
      st.terminalLines = st.terminalLines.slice(-16);
    }
  }

  function handleCanvasClick(evt, isDouble) {
    canvas.focus();
    const st = VM_CONFIGS[activeVmName];
    const { x, y } = getCanvasCoords(evt);
    st.lastClick = { x: Math.round(x), y: Math.round(y), isDouble };

    if (loadingOverlay || disconnectedOverlay) return;

    if (!st.loggedIn) {
      // Password field region: x in [330..630], y in [315..360]
      if (x >= 320 && x <= 640 && y >= 310 && y <= 370) {
        st.passwordFocused = true;
      }
      // Sign In button: x in [420..540], y in [380..420]
      if (x >= 415 && x <= 545 && y >= 375 && y <= 425) {
        attemptLogin(st);
      }
      render();
      return;
    }

    // Logged in desktop interactions
    // Start button bottom-left: x in [0..60], y in [555..600]
    if (x <= 65 && y >= 550) {
      st.startMenuOpen = !st.startMenuOpen;
      render();
      return;
    }

    // Desktop icon 1: PowerShell / Terminal at x in [24..140], y in [40..130]
    if (x >= 20 && x <= 150 && y >= 35 && y <= 145) {
      if (isDouble || true) {
        st.terminalOpen = true;
        st.terminalFocused = true;
        st.startMenuOpen = false;
      }
      render();
      return;
    }

    // Click inside terminal window
    if (st.terminalOpen && x >= 180 && x <= 860 && y >= 80 && y <= 490) {
      st.terminalFocused = true;
      render();
    }
  }

  function attemptLogin(st) {
    if (st.passwordBuffer === st.expectedPassword) {
      st.loggedIn = true;
      st.loginError = "";
      st.passwordBuffer = "";
    } else {
      st.loginError = "The password is incorrect. Try again.";
      st.passwordBuffer = "";
    }
  }

  canvas.addEventListener("mousedown", (e) => handleCanvasClick(e, false));
  canvas.addEventListener("dblclick", (e) => handleCanvasClick(e, true));

  window.addEventListener("keydown", (e) => {
    if (document.activeElement && ["INPUT", "SELECT", "TEXTAREA"].includes(document.activeElement.tagName)) {
      return;
    }
    const st = VM_CONFIGS[activeVmName];
    if (loadingOverlay || disconnectedOverlay) return;

    if (!st.loggedIn) {
      if (e.key === "Enter") {
        attemptLogin(st);
        e.preventDefault();
      } else if (e.key === "Backspace") {
        st.passwordBuffer = st.passwordBuffer.slice(0, -1);
        e.preventDefault();
      } else if (e.key.length === 1 && !e.ctrlKey && !e.altKey && !e.metaKey) {
        st.passwordFocused = true;
        st.passwordBuffer += e.key;
        e.preventDefault();
      }
      render();
      return;
    }

    if (st.terminalOpen && st.terminalFocused) {
      if (e.key === "Enter") {
        runGuestCommand(st, st.terminalInput);
        st.terminalInput = "";
        e.preventDefault();
      } else if (e.key === "Backspace") {
        st.terminalInput = st.terminalInput.slice(0, -1);
        e.preventDefault();
      } else if (e.key.length === 1 && !e.ctrlKey && !e.altKey && !e.metaKey) {
        st.terminalInput += e.key;
        e.preventDefault();
      }
      render();
    }
  });

  function render() {
    const st = VM_CONFIGS[activeVmName];
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    if (disconnectedOverlay) {
      ctx.fillStyle = "#090b0f";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = "#f85149";
      ctx.font = "bold 28px Segoe UI, sans-serif";
      ctx.fillText("Disconnected from Virtual Machine", 240, 290);
      return;
    }

    if (loadingOverlay) {
      ctx.fillStyle = "#0d1b2a";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = "#ffffff";
      ctx.font = "bold 26px Segoe UI, sans-serif";
      ctx.fillText("Connecting to Virtual Machine... Please wait", 205, 290);
      return;
    }

    if (!st.loggedIn) {
      // Realistic Windows Administrator Login Screen (matching Section 11 reference screenshot)
      ctx.fillStyle = "#0f3d6e";
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      // Hyper-V Connectivity Check banner top-left
      ctx.fillStyle = "rgba(0,0,0,0.35)";
      ctx.fillRect(16, 16, 360, 34);
      ctx.fillStyle = "#e2f1ff";
      ctx.font = "14px Segoe UI, sans-serif";
      ctx.fillText("Hyper-V Connectivity Check: Connected", 28, 38);

      // User avatar circle
      ctx.fillStyle = "#d0e4f7";
      ctx.beginPath();
      ctx.arc(480, 190, 52, 0, Math.PI * 2);
      ctx.fill();

      // Administrator label
      ctx.fillStyle = "#ffffff";
      ctx.font = "bold 32px Segoe UI, sans-serif";
      ctx.textAlign = "center";
      ctx.fillText(st.username, 480, 285);

      // Password input box
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(330, 315, 300, 42);
      ctx.strokeStyle = st.passwordFocused ? "#60a5fa" : "#94a3b8";
      ctx.lineWidth = 3;
      ctx.strokeRect(330, 315, 300, 42);

      ctx.textAlign = "left";
      ctx.fillStyle = st.passwordBuffer ? "#111827" : "#64748b";
      ctx.font = "20px Segoe UI, sans-serif";
      const displayPwd = st.passwordBuffer ? "•".repeat(st.passwordBuffer.length) : "Password";
      ctx.fillText(displayPwd, 344, 343);

      // Sign In button
      ctx.fillStyle = "#1a73e8";
      ctx.fillRect(420, 378, 120, 38);
      ctx.fillStyle = "#ffffff";
      ctx.font = "bold 16px Segoe UI, sans-serif";
      ctx.textAlign = "center";
      ctx.fillText("Sign in", 480, 403);

      if (st.loginError) {
        ctx.fillStyle = "#fecaca";
        ctx.font = "16px Segoe UI, sans-serif";
        ctx.fillText(st.loginError, 480, 450);
      }
      ctx.textAlign = "left";
      return;
    }

    // Logged-in Desktop (Windows or Linux)
    ctx.fillStyle = st.os === "windows" ? "#1d4e89" : "#2c1a3a";
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // Desktop icon: PowerShell / Terminal
    ctx.fillStyle = "#0b192c";
    ctx.fillRect(36, 44, 84, 62);
    ctx.strokeStyle = "#93c5fd";
    ctx.lineWidth = 2;
    ctx.strokeRect(36, 44, 84, 62);
    ctx.fillStyle = "#ffffff";
    ctx.font = "bold 18px Consolas, monospace";
    ctx.fillText(st.os === "windows" ? "PS>" : "$_", 56, 82);
    ctx.font = "bold 15px Segoe UI, sans-serif";
    ctx.fillText(st.os === "windows" ? "PowerShell" : "Terminal", 34, 128);

    // Desktop icon 2: File Explorer
    ctx.fillStyle = "#eab308";
    ctx.fillRect(36, 165, 84, 56);
    ctx.fillStyle = "#ffffff";
    ctx.font = "bold 14px Segoe UI, sans-serif";
    ctx.fillText("File Explorer", 32, 240);

    // Terminal window if open
    if (st.terminalOpen) {
      ctx.fillStyle = st.os === "windows" ? "#012456" : "#18181b";
      ctx.fillRect(180, 80, 680, 410);
      ctx.strokeStyle = "#94a3b8";
      ctx.lineWidth = 2;
      ctx.strokeRect(180, 80, 680, 410);

      // Titlebar
      ctx.fillStyle = "#e2e8f0";
      ctx.fillRect(180, 80, 680, 32);
      ctx.fillStyle = "#0f172a";
      ctx.font = "bold 15px Segoe UI, sans-serif";
      ctx.fillText(
        st.os === "windows" ? "Administrator: Windows PowerShell" : "student@linux-02: ~ (Terminal)",
        196,
        102
      );

      // Terminal lines
      ctx.fillStyle = "#f8fafc";
      ctx.font = "16px Consolas, monospace";
      let y = 138;
      for (const line of st.terminalLines) {
        ctx.fillText(line, 196, y);
        y += 22;
      }
      const prompt = st.os === "windows" ? "PS C:\\Users\\Administrator> " : "student@linux-02:~$ ";
      ctx.fillText(prompt + st.terminalInput + "_", 196, y);
    }

    // Start Menu if open
    if (st.startMenuOpen) {
      ctx.fillStyle = "#1f2937";
      ctx.fillRect(6, 330, 260, 224);
      ctx.strokeStyle = "#4b5563";
      ctx.strokeRect(6, 330, 260, 224);
      ctx.fillStyle = "#ffffff";
      ctx.font = "bold 16px Segoe UI, sans-serif";
      ctx.fillText("Start Menu", 24, 362);
      ctx.font = "14px Segoe UI, sans-serif";
      ctx.fillText("• PowerShell", 24, 398);
      ctx.fillText("• Command Prompt", 24, 426);
      ctx.fillText("• File Explorer", 24, 454);
      ctx.fillText("• Windows Settings", 24, 482);
    }

    // Taskbar
    ctx.fillStyle = "#111827";
    ctx.fillRect(0, 556, canvas.width, 44);
    ctx.fillStyle = "#2563eb";
    ctx.fillRect(8, 563, 52, 30);
    ctx.fillStyle = "#ffffff";
    ctx.font = "bold 13px Segoe UI, sans-serif";
    ctx.fillText(st.os === "windows" ? "Start" : "Apps", 18, 583);
    ctx.fillStyle = "#cbd5e1";
    ctx.font = "13px Segoe UI, sans-serif";
    ctx.fillText(`${activeVmName} — Guest Desktop Ready`, 80, 583);
  }

  document.getElementById("simDelayBtn").addEventListener("click", () => {
    window.__SIM_VM__.setLoading(true);
    setTimeout(() => window.__SIM_VM__.setLoading(false), 1800);
  });
  document.getElementById("simDisconnectBtn").addEventListener("click", () => {
    window.__SIM_VM__.setDisconnected(!disconnectedOverlay);
  });
  document.getElementById("simResetVmBtn").addEventListener("click", () => {
    window.__SIM_VM__.resetVm();
  });

  render();
})();

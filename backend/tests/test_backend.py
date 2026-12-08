from __future__ import annotations

import base64
import io
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw, ImageFont
import pytest
from fastapi.testclient import TestClient

from app.config import Settings
from app.main import create_app
from app.security import redact_structure, redact_text


def _make_image_b64(width: int = 640, height: int = 400, bg=(240, 244, 248), lines: list[tuple[int, int, str]] | None = None, boxes: list[tuple[int, int, int, int]] | None = None) -> str:
    img = Image.new("RGB", (width, height), color=bg)
    draw = ImageDraw.Draw(img)
    if boxes:
        for (x1, y1, x2, y2) in boxes:
            draw.rectangle([x1, y1, x2, y2], outline=(30, 30, 30), width=2, fill=(255, 255, 255))
    if lines:
        for (x, y, text) in lines:
            draw.text((x, y), text, fill=(10, 10, 10))
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return "data:image/png;base64," + base64.b64encode(buf.getvalue()).decode("ascii")


@pytest.fixture()
def client(tmp_path: Path) -> TestClient:
    db_file = tmp_path / "test_labpilot.sqlite3"
    settings = Settings(
        host="127.0.0.1",
        port=8765,
        auth_token="lp_test_secret_token_1234567890",
        db_path=str(db_file),
    )
    app = create_app(settings)
    return TestClient(app)


@pytest.fixture()
def auth_headers() -> dict[str, str]:
    return {"Authorization": "Bearer lp_test_secret_token_1234567890"}


def test_loopback_enforcement() -> None:
    s = Settings(host="0.0.0.0", auth_token="lp_test_12345678901234567890")
    with pytest.raises(ValueError, match="127.0.0.1"):
        s.ensure_host_is_loopback()


def test_credential_redaction() -> None:
    sample = "User entered password=Pa$$w0rd123 and api_key=AIzaSyDummySecretKeyValue123456789"
    redacted = redact_text(sample)
    assert "Pa$$w0rd123" not in redacted
    assert "AIzaSyDummy" not in redacted
    struct = redact_structure({"username": "Administrator", "password": "SuperSecretValue", "note": "pwd: Hidden123"})
    assert struct["password"] == "[REDACTED]"
    assert "Hidden123" not in struct["note"]
    assert struct["username"] == "Administrator"


def test_health_and_auth_guards(client: TestClient, auth_headers: dict[str, str]) -> None:
    r = client.get("/health")
    assert r.status_code == 200
    body = r.json()
    assert body["status"] == "ok"
    assert body["opencv_available"] is True

    # Capabilities without auth should fail 401
    unauth = client.get("/capabilities")
    assert unauth.status_code == 401

    # Invalid origin should fail 403
    bad_origin = client.get("/capabilities", headers={**auth_headers, "Origin": "https://evil.example.com"})
    assert bad_origin.status_code == 403

    # Valid auth succeeds
    cap = client.get("/capabilities", headers=auth_headers)
    assert cap.status_code == 200
    assert "/vision/analyze" in cap.json()["endpoints"]


def test_session_lifecycle_and_websocket(client: TestClient, auth_headers: dict[str, str]) -> None:
    # Initially inactive
    st0 = client.get("/session/status", headers=auth_headers).json()
    assert st0["active"] is False
    assert st0["state"] == "IDLE"

    # Start
    started = client.post(
        "/session/start",
        headers=auth_headers,
        json={
            "lab_title": "Cengage Virtual Lab: Hyper-V Connectivity",
            "mode": "ASSISTED_AUTOMATION",
            "current_page": 3,
            "total_pages": 11,
            "active_vm": "SRV-01",
        },
    ).json()
    assert started["active"] is True
    assert started["current_page"] == 3
    assert started["state"] == "ANALYZING"

    # Pause -> Resume -> Stop
    paused = client.post("/session/pause", headers=auth_headers, json={"reason": "user check"}).json()
    assert paused["state"] == "PAUSED"
    resumed = client.post("/session/resume", headers=auth_headers, json={}).json()
    assert resumed["state"] == "ANALYZING"

    # WebSocket receives live status
    with client.websocket_connect("/ws/status?token=lp_test_secret_token_1234567890") as ws:
        initial = ws.receive_json()
        assert initial["session_id"] == started["session_id"]
        ws.send_text("ping")
        pong = ws.receive_json()
        assert pong["type"] == "pong"

    stopped = client.post("/session/stop", headers=auth_headers, json={"reason": "done"}).json()
    assert stopped["state"] == "STOPPED"
    assert stopped["active"] is False


def test_vision_black_screen_and_visual_diff(client: TestClient, auth_headers: dict[str, str]) -> None:
    black_b64 = _make_image_b64(320, 200, bg=(0, 0, 0))
    resp = client.post(
        "/vision/analyze",
        headers=auth_headers,
        json={"image_base64": black_b64, "run_ocr": False},
    )
    assert resp.status_code == 200
    data = resp.json()
    assert data["is_black_screen"] is True
    assert data["screen_state"] == "black_screen"

    # Two distinct frames show non-zero visual change
    frame1 = _make_image_b64(320, 200, bg=(235, 235, 235), boxes=[(40, 60, 220, 95)])
    frame2 = _make_image_b64(320, 200, bg=(20, 40, 80), boxes=[(100, 100, 280, 145)])
    diff_resp = client.post(
        "/vision/analyze",
        headers=auth_headers,
        json={"image_base64": frame2, "previous_image_base64": frame1, "run_ocr": False},
    ).json()
    assert diff_resp["is_black_screen"] is False
    assert diff_resp["is_frozen"] is False
    assert diff_resp["visual_change_ratio"] > 0.5
    assert len(diff_resp["detected_elements"]) > 0


def test_ocr_extract_real_text(client: TestClient, auth_headers: dict[str, str]) -> None:
    # Draw crisp TrueType text using Pillow 11 font sizing so RapidOCR reads it accurately
    img = Image.new("RGB", (600, 180), color=(255, 255, 255))
    draw = ImageDraw.Draw(img)
    font = ImageFont.load_default(size=42)
    draw.text((40, 60), "Administrator", fill=(0, 0, 0), font=font)
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    b64 = base64.b64encode(buf.getvalue()).decode("ascii")

    res = client.post("/ocr/extract", headers=auth_headers, json={"image_base64": b64})
    assert res.status_code == 200
    body = res.json()
    assert body["image_width"] == 600
    assert body["engine"] == "rapidocr-onnxruntime"
    assert "administrator" in body["full_text"].lower().replace(" ", "")


def test_acceptance_scenario_page3_settings_skips_vm_login(client: TestClient, auth_headers: dict[str, str]) -> None:
    """
    Section 11 Acceptance Scenario:
    Page 3 of 11 with Administrator login screen visible on left, instruction about changing
    the display of the instructions pane using Settings gear (text-size and color-mode).
    Must NOT generate a VM login task!
    """
    parse_req = {
        "lab_title": "Cengage MindTap Virtual Lab - Hyper-V Connectivity Check",
        "page_number": 3,
        "total_pages": 11,
        "active_vm": "SRV-01",
        "available_vms": [
            {"name": "SRV-01", "os_type": "windows", "has_credentials": True, "username": "Administrator", "is_active": True}
        ],
        "blocks": [
            {"tag": "h2", "text": "Adjusting the Instructions Display", "order": 1},
            {
                "tag": "p",
                "text": "You can change the display of the instructions pane at any time. Click the Settings gear in the instructions pane to view text-size and color-mode options.",
                "order": 2,
            },
            {
                "tag": "p",
                "text": "Optionally customize the text size or color mode, or leave them unchanged, then close the Settings dialog and click Next.",
                "order": 3,
            },
        ],
    }

    parsed = client.post("/instructions/parse", headers=auth_headers, json=parse_req).json()
    assert parsed["involves_pane_settings"] is True
    assert parsed["involves_vm_interaction"] is False

    planned = client.post(
        "/tasks/plan",
        headers=auth_headers,
        json={
            "lab_title": parse_req["lab_title"],
            "page_number": 3,
            "total_pages": 11,
            "parsed": parsed,
            "active_vm": "SRV-01",
            "available_vms": parse_req["available_vms"],
            "vm_screen_state": "login_screen",
        },
    ).json()

    actions = [t["required_action"] for t in planned["tasks"]]
    assert "login_vm" not in actions
    assert actions == ["click_dom", "verify_dom", "click_dom", "navigate_next"]
    assert any("login screen detected" in w.lower() for w in planned["warnings"])

    # Verify each step's verification endpoint
    t_open, t_opts, t_close, t_next = planned["tasks"]
    v1 = client.post("/tasks/verify", headers=auth_headers, json={"task": t_open, "dom_state": {"settingsDialogOpen": True}}).json()
    assert v1["verified"] is True

    v2 = client.post(
        "/tasks/verify",
        headers=auth_headers,
        json={"task": t_opts, "dom_state": {"hasTextSizeOption": True, "hasColorModeOption": True}},
    ).json()
    assert v2["verified"] is True

    v3 = client.post(
        "/tasks/verify",
        headers=auth_headers,
        json={"task": t_close, "dom_state": {"settingsDialogOpen": False, "instructionsPaneVisible": True}},
    ).json()
    assert v3["verified"] is True

    v4 = client.post(
        "/tasks/verify",
        headers=auth_headers,
        json={"task": t_next, "dom_state": {"currentPage": 4}, "expected_page_number": 4},
    ).json()
    assert v4["verified"] is True


def test_multivm_and_destructive_confirmation(client: TestClient, auth_headers: dict[str, str]) -> None:
    parse_req = {
        "lab_title": "Multi-VM Lab",
        "page_number": 5,
        "total_pages": 11,
        "active_vm": "SRV-01",
        "available_vms": [
            {"name": "SRV-01", "os_type": "windows", "has_credentials": True, "is_active": True},
            {"name": "LINUX-02", "os_type": "linux", "has_credentials": True, "is_active": False},
        ],
        "blocks": [
            {"tag": "p", "text": "Switch to LINUX-02 and open the terminal.", "order": 1},
            {"tag": "code", "text": "ipconfig /all", "is_code": True, "order": 2},
            {"tag": "p", "text": "Click End Lab when finished.", "order": 3},
        ],
    }
    parsed = client.post("/instructions/parse", headers=auth_headers, json=parse_req).json()
    assert parsed["involves_vm_interaction"] is True
    assert "LINUX-02" in parsed["required_vms"]

    planned = client.post(
        "/tasks/plan",
        headers=auth_headers,
        json={
            "lab_title": "Multi-VM Lab",
            "page_number": 5,
            "total_pages": 11,
            "parsed": parsed,
            "active_vm": "SRV-01",
            "available_vms": parse_req["available_vms"],
            "vm_screen_state": "login_screen",
        },
    ).json()
    actions = [t["required_action"] for t in planned["tasks"]]
    assert actions[0] == "select_vm"
    assert actions[1] == "login_vm"
    destructive_tasks = [t for t in planned["tasks"] if "end lab" in t["original_instruction"].lower()]
    assert len(destructive_tasks) == 1
    assert destructive_tasks[0]["requires_confirmation"] is True


def test_ai_provider_local_and_optin_guard(client: TestClient, auth_headers: dict[str, str]) -> None:
    res = client.post("/ai/test-connection", headers=auth_headers, json={"provider": "local_deterministic"}).json()
    assert res["ok"] is True

    # External AI without opt-in must fail clearly
    res2 = client.post(
        "/ai/test-connection",
        headers=auth_headers,
        json={"provider": "gemini_compatible", "external_ai_enabled": False, "api_key": "fake"},
    ).json()
    assert res2["ok"] is False
    assert "disabled" in res2["message"].lower()


def test_verify_rejects_terminal_command_errors(client: TestClient, auth_headers: dict[str, str]) -> None:
    task = {
        "task_id": "p1-cmd",
        "instruction_page": 1,
        "original_instruction": "systemctl restart wazuh-dashboard",
        "target_vm": "KaliLinux",
        "required_application": "Linux Terminal",
        "required_action": "run_command",
        "target_element": "Terminal",
        "input_value": "systemctl restart wazuh-dashboard",
        "expected_result": "Command executes",
        "verification_method": "vision_visual_and_ocr",
    }
    res = client.post(
        "/tasks/verify",
        headers=auth_headers,
        json={
            "task": task,
            "observed_output": "bash: TypeCopysystemctl: command not found",
        },
    ).json()
    assert res["verified"] is False
    assert "command not found" in res["reason"].lower()


def test_kali_terminal_with_last_login_and_sudo_prompt_not_login_screen(client: TestClient, auth_headers: dict[str, str]) -> None:
    img = Image.new("RGB", (760, 260), color=(0, 0, 0))
    draw = ImageDraw.Draw(img)
    font = ImageFont.load_default(size=24)
    draw.text((20, 20), "Last login: Tue Dec 8 08:20:33 from 172.20.0.4", fill=(230, 230, 230), font=font)
    draw.text((20, 70), "(labuser@kali) [~] $ sudo su", fill=(100, 240, 100), font=font)
    draw.text((20, 120), "[sudo] password for labuser:", fill=(230, 230, 230), font=font)
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    b64 = base64.b64encode(buf.getvalue()).decode("ascii")

    res = client.post("/vision/analyze", headers=auth_headers, json={"image_base64": b64, "run_ocr": True}).json()
    assert res["is_login_screen"] is False
    assert res["screen_state"] == "terminal_active"


def test_agent_next_action_surface_crop_and_verify_safety_gate(
    client: TestClient, auth_headers: dict[str, str], monkeypatch: pytest.MonkeyPatch
) -> None:
    import httpx
    from app.vision import crop_base64_image
    from app.models import BoundingBox

    # 1. Verify surface crop isolates only the left-side VM area
    full_tab = _make_image_b64(1200, 700, bg=(20, 20, 20))
    cropped_bgr, cropped_b64 = crop_base64_image(full_tab, BoundingBox(x=10, y=40, width=600, height=500))
    assert cropped_bgr.shape[1] == 600
    assert cropped_bgr.shape[0] == 500
    assert len(cropped_b64) > 50

    # 2. Configure Gemini provider with explicit opt-in
    cfg_resp = client.post(
        "/ai/configure",
        headers=auth_headers,
        json={
            "provider": "gemini_compatible",
            "external_ai_enabled": True,
            "model": "gemini-2.5-flash",
            "api_key": "AIzaSyFakeUnitTestKey1234567890",
            "timeout_seconds": 15,
        },
    )
    assert cfg_resp.status_code == 200
    assert cfg_resp.json()["multimodal_agent_ready"] is True

    # 3. Mock Gemini returning premature navigate_next while 2/4 Check Your Work items are unchecked
    class _FakeResp:
        status_code = 200
        text = ""

        def json(self):
            return {
                "candidates": [
                    {
                        "content": {
                            "parts": [
                                {
                                    "text": '{"action":"navigate_next","reasoning":"Moving to next page","target":"Next button","machine":"instructions_pane","expected_result":"Page advances","confidence":0.95,"requires_confirmation":false}'
                                }
                            ]
                        }
                    }
                ]
            }

    async def _fake_post(self, url, *args, **kwargs):
        return _FakeResp()

    monkeypatch.setattr(httpx.AsyncClient, "post", _fake_post)

    agent_resp = client.post(
        "/agent/next-action",
        headers=auth_headers,
        json={
            "lab_title": "CINV-003",
            "page_number": 2,
            "total_pages": 3,
            "has_next_page": True,
            "active_vm": "KaliLinux",
            "available_vms": ["KaliLinux", "Linux01"],
            "instructions_text": "Enroll Linux01 and verify all checks.",
            "check_your_work": {
                "has_verify_button": True,
                "total": 4,
                "passed": 2,
                "unchecked_labels": ["Verify wazuh-agent is running"],
            },
            "screenshot_base64": full_tab,
            "surface_crop": {"x": 10, "y": 40, "width": 600, "height": 500},
            "recent_history": [],
        },
    )
    assert agent_resp.status_code == 200
    body = agent_resp.json()
    # Hard safety gate MUST convert premature navigate_next into click_verify!
    assert body["action"] == "click_verify"
    assert "safety gate" in body["reasoning"].lower()
    assert body["provider_used"] == "gemini_compatible:gemini-2.5-flash"

    # 4. Verify OpenAI-compatible opt-in guard
    oai_guard = client.post(
        "/ai/test-connection",
        headers=auth_headers,
        json={
            "provider": "openai_compatible",
            "external_ai_enabled": False,
            "api_base": "https://api.openai.com/v1",
            "model": "gpt-4o-mini",
            "api_key": "sk-fake",
        },
    ).json()
    assert oai_guard["ok"] is False
    assert "disabled" in oai_guard["message"].lower()


def test_hybrid_agent_sequence_sudo_password_root_and_schema_repair(
    client: TestClient, auth_headers: dict[str, str], monkeypatch: pytest.MonkeyPatch
) -> None:
    import httpx
    from app.models import AgentNextActionRequest

    # Configure local Ollama provider
    client.post(
        "/ai/configure",
        headers=auth_headers,
        json={
            "provider": "local_vision_http",
            "model": "qwen2.5vl:3b",
            "api_base": "http://127.0.0.1:11434/api/chat",
            "timeout_seconds": 90,
        },
    )

    ai_mgr = client.app.state.ai
    base_blocks = [
        {"order": 1, "text": "sudo su", "native_type_button_selector": "[data-labpilot-type-btn='lp-tb-1']"},
        {"order": 2, "text": "Passw0rd!", "native_type_button_selector": "[data-labpilot-type-btn='lp-tb-2']"},
        {"order": 3, "text": "systemctl restart wazuh-dashboard", "native_type_button_selector": "[data-labpilot-type-btn='lp-tb-3']"},
    ]

    # Step 1: On normal user prompt (labuser@kali $), MUST run `sudo su` — NEVER `Passw0rd!`
    r1 = ai_mgr._decide_hybrid_deterministic_step(
        AgentNextActionRequest(active_vm="KaliLinux", code_blocks=base_blocks),
        "(labuser@kali)-[~] $",
    )
    assert r1 is not None
    assert r1.text == "sudo su"

    # Step 2: When `[sudo] password for labuser:` is visible, MUST enter `Passw0rd!`
    r2 = ai_mgr._decide_hybrid_deterministic_step(
        AgentNextActionRequest(active_vm="KaliLinux", code_blocks=base_blocks),
        "(labuser@kali)-[~] $ sudo su\n[sudo] password for labuser:",
    )
    assert r2 is not None
    assert r2.text == "Passw0rd!"

    # Step 3: Once `root@kali #` appears BELOW an older `[sudo] password` line,
    # MUST recognize it is ALREADY root (NOT still prompting!) and run systemctl restart!
    r3 = ai_mgr._decide_hybrid_deterministic_step(
        AgentNextActionRequest(active_vm="KaliLinux", code_blocks=base_blocks),
        "(labuser@kali)-[~] $ sudo su\n[sudo] password for labuser:\n(root@kali)-[/home/labuser]\n#",
    )
    assert r3 is not None
    assert r3.text == "systemctl restart wazuh-dashboard"

    # Step 4: Schema auto-repair handles missing `reasoning` from small 3B models without crashing
    repaired = ai_mgr._normalize_llm_decision_dict(
        {"action": "click_guest", "target": "Deploy new agent"},
        AgentNextActionRequest(active_vm="WinSecVM"),
    )
    assert repaired["reasoning"]
    assert repaired["machine"] == "WinSecVM"

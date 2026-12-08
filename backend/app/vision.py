from __future__ import annotations

import base64
import io
import re
import time
from typing import Literal

import cv2
import numpy as np
from PIL import Image

from .models import BoundingBox, DetectedElement, OcrItem, VisionAnalyzeResponse
from .ocr import LocalOcrEngine


def decode_base64_image(data: str) -> np.ndarray:
    """Decode base64 image (with or without data URI prefix) to OpenCV BGR ndarray."""
    if "," in data and data.strip().lower().startswith("data:image"):
        data = data.split(",", 1)[1]
    raw = base64.b64decode(data)
    pil_img = Image.open(io.BytesIO(raw)).convert("RGB")
    arr = np.array(pil_img)
    return cv2.cvtColor(arr, cv2.COLOR_RGB2BGR)


def crop_base64_image(data: str, crop: BoundingBox | None, max_width: int = 1280) -> tuple[np.ndarray, str]:
    """Crop a screenshot to the virtual desktop surface and return (OpenCV BGR, clean base64 PNG)."""
    img_bgr = decode_base64_image(data)
    h, w = img_bgr.shape[:2]
    if crop is not None and crop.width >= 32 and crop.height >= 32:
        x1 = max(0, min(w - 1, int(round(crop.x))))
        y1 = max(0, min(h - 1, int(round(crop.y))))
        x2 = max(x1 + 1, min(w, int(round(crop.x + crop.width))))
        y2 = max(y1 + 1, min(h, int(round(crop.y + crop.height))))
        img_bgr = img_bgr[y1:y2, x1:x2]

    ch, cw = img_bgr.shape[:2]
    if cw > max_width:
        scale = max_width / float(cw)
        img_bgr = cv2.resize(img_bgr, (max_width, max(1, int(round(ch * scale)))), interpolation=cv2.INTER_AREA)

    rgb = cv2.cvtColor(img_bgr, cv2.COLOR_BGR2RGB)
    buf = io.BytesIO()
    Image.fromarray(rgb).save(buf, format="PNG", optimize=True)
    return img_bgr, base64.b64encode(buf.getvalue()).decode("ascii")


def compute_visual_change_ratio(before_bgr: np.ndarray, after_bgr: np.ndarray) -> float:
    """Return fraction of pixels [0.0, 1.0] that meaningfully changed between frames."""
    if before_bgr.shape != after_bgr.shape:
        after_resized = cv2.resize(after_bgr, (before_bgr.shape[1], before_bgr.shape[0]))
    else:
        after_resized = after_bgr
    diff = cv2.absdiff(before_bgr, after_resized)
    gray = cv2.cvtColor(diff, cv2.COLOR_BGR2GRAY)
    changed = np.count_nonzero(gray > 14)
    total = gray.size
    return round(float(changed) / float(total), 5) if total > 0 else 0.0


def match_template(screen_bgr: np.ndarray, template_bgr: np.ndarray, threshold: float = 0.78) -> DetectedElement | None:
    if (
        template_bgr.shape[0] > screen_bgr.shape[0]
        or template_bgr.shape[1] > screen_bgr.shape[1]
    ):
        return None
    res = cv2.matchTemplate(screen_bgr, template_bgr, cv2.TM_CCOEFF_NORMED)
    _, max_val, _, max_loc = cv2.minMaxLoc(res)
    if float(max_val) < threshold:
        return None
    th, tw = template_bgr.shape[:2]
    x, y = float(max_loc[0]), float(max_loc[1])
    return DetectedElement(
        kind="template_match",
        label="matched_template",
        bbox=BoundingBox(x=x, y=y, width=float(tw), height=float(th)),
        center_x=round(x + tw / 2.0, 2),
        center_y=round(y + th / 2.0, 2),
        confidence=round(min(1.0, max(0.0, float(max_val))), 3),
        source="opencv_template",
    )


class ComputerVisionEngine:
    """Analyzes streamed virtual desktop frames using OpenCV, layout heuristics, and Local OCR."""

    def __init__(self, ocr_engine: LocalOcrEngine) -> None:
        self.ocr = ocr_engine

    def analyze(
        self,
        image_base64: str,
        previous_image_base64: str | None = None,
        target_query: str | None = None,
        template_base64: str | None = None,
        expected_keywords: list[str] | None = None,
        os_hint: Literal["windows", "linux", "unknown"] = "unknown",
        run_ocr: bool = True,
    ) -> VisionAnalyzeResponse:
        t0 = time.perf_counter()
        img = decode_base64_image(image_base64)
        h, w = img.shape[:2]

        # 1. Black / blank screen check
        gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
        mean_luma = float(np.mean(gray))
        std_luma = float(np.std(gray))
        is_black_screen = mean_luma < 10.0 and std_luma < 8.0

        # 2. Visual change / frozen frame check
        visual_change_ratio: float | None = None
        is_frozen = False
        if previous_image_base64:
            prev_img = decode_base64_image(previous_image_base64)
            visual_change_ratio = compute_visual_change_ratio(prev_img, img)
            is_frozen = visual_change_ratio < 0.0005

        # 3. OCR extraction
        ocr_items: list[OcrItem] = []
        ocr_text = ""
        if run_ocr and not is_black_screen and self.ocr.available:
            ocr_items, ocr_text, _ = self.ocr.extract(img, redact_sensitive=True)

        lower_text = ocr_text.lower()
        compact_text = re.sub(r"\s+", "", lower_text)

        # Detect active terminal FIRST so "Last login:" or "[sudo] password" NEVER triggers login_screen!
        is_terminal = any(
            kw in lower_text
            for kw in (
                "c:\\users\\",
                "ps c:\\",
                "powershell",
                "command prompt",
                "cmd.exe",
                "root@",
                "labuser@",
                "@kali",
                "student@",
                "ubuntu@",
                "last login:",
                "[sudo] password",
                "sorry, try again",
                "/usr/share/doc",
                "kali gnu/linux",
                "you have new mail",
                "command not found",
                "bash",
                "~$",
                "~#",
                "]$",
                "]#",
            )
        )

        # 4. State classification
        is_loading = any(
            kw in lower_text
            for kw in (
                "connecting",
                "please wait",
                "starting virtual machine",
                "loading",
                "reconnecting",
                "initializing",
                "hyper-v connectivity",
            )
        ) and not is_terminal

        is_login_screen = (
            not is_terminal
            and any(
                kw in lower_text or kw.replace(" ", "") in compact_text
                for kw in (
                    "administrator",
                    "sign in",
                    "enter password",
                    "other user",
                    "press ctrl+alt+del",
                )
            )
            and not any(kw in lower_text for kw in ("file explorer", "desktop ready", "start menu"))
        )
        # Also detect bare Windows/Linux GUI login box showing "Password" with no terminal prompt
        if not is_terminal and not is_login_screen and "password" in lower_text and not any(
            kw in lower_text for kw in ("file explorer", "browser", "wazuh", "dashboard", "settings")
        ):
            is_login_screen = True

        # 5. Detect UI elements dynamically via OCR + OpenCV contours
        elements: list[DetectedElement] = []

        # OCR-backed elements (buttons, text fields, desktop icons, dialogs, terminal headers)
        for item in ocr_items:
            cx = round(item.bbox.x + item.bbox.width / 2.0, 2)
            cy = round(item.bbox.y + item.bbox.height / 2.0, 2)
            kind = self._classify_ocr_element(item, w, h)
            elements.append(
                DetectedElement(
                    kind=kind,
                    label=item.text,
                    bbox=item.bbox,
                    center_x=cx,
                    center_y=cy,
                    confidence=item.confidence,
                    source="ocr",
                )
            )

        # OpenCV rectangular UI detection (input boxes, buttons, dialog frames)
        rect_elements = self._detect_rectangles(gray, w, h)
        elements.extend(rect_elements)

        # Heuristic taskbar / Start button detection for Windows desktops (only if not black/login)
        if not is_black_screen and not is_login_screen:
            bottom_strip = gray[int(h * 0.92) : h, :]
            if bottom_strip.size > 0 and float(np.std(bottom_strip)) < 55.0:
                elements.append(
                    DetectedElement(
                        kind="taskbar",
                        label="Taskbar",
                        bbox=BoundingBox(x=0.0, y=round(h * 0.93, 2), width=float(w), height=round(h * 0.07, 2)),
                        center_x=round(w / 2.0, 2),
                        center_y=round(h * 0.965, 2),
                        confidence=0.72,
                        source="opencv_layout",
                    )
                )
                if os_hint in ("windows", "unknown"):
                    start_w = max(28.0, w * 0.035)
                    start_h = max(24.0, h * 0.055)
                    elements.append(
                        DetectedElement(
                            kind="start_button",
                            label="Windows Start button",
                            bbox=BoundingBox(x=2.0, y=round(h - start_h - 2.0, 2), width=round(start_w, 2), height=round(start_h, 2)),
                            center_x=round(2.0 + start_w / 2.0, 2),
                            center_y=round(h - start_h / 2.0 - 2.0, 2),
                            confidence=0.75,
                            source="opencv_layout",
                        )
                    )

        # 6. Target matching (template or semantic query)
        matched_target: DetectedElement | None = None
        if template_base64:
            tmpl = decode_base64_image(template_base64)
            matched_target = match_template(img, tmpl)
            if matched_target:
                elements.append(matched_target)

        if matched_target is None and target_query:
            matched_target = self._find_best_target(target_query, elements, w, h)

        # Determine screen_state summary
        if is_black_screen:
            screen_state = "black_screen"
        elif is_loading and not is_login_screen:
            screen_state = "loading"
        elif is_terminal:
            screen_state = "terminal_active"
        elif is_login_screen:
            screen_state = "login_screen"
        elif any(kw in lower_text for kw in ("file explorer", "this pc", "documents", "quick access")):
            screen_state = "file_explorer"
        elif any(kw in lower_text for kw in ("error", "failed", "access denied", "not recognized")):
            screen_state = "error_dialog"
        else:
            screen_state = "desktop_ready"

        elapsed_ms = round((time.perf_counter() - t0) * 1000, 2)
        return VisionAnalyzeResponse(
            image_width=w,
            image_height=h,
            is_black_screen=is_black_screen,
            is_loading=is_loading,
            is_login_screen=is_login_screen,
            is_frozen=is_frozen,
            visual_change_ratio=visual_change_ratio,
            screen_state=screen_state,
            detected_elements=elements,
            ocr_items=ocr_items,
            ocr_text=ocr_text,
            matched_target=matched_target,
            elapsed_ms=elapsed_ms,
        )

    def _classify_ocr_element(self, item: OcrItem, img_w: int, img_h: int) -> str:
        t = item.text.strip().lower()
        if any(k in t for k in ("password", "passcode", "pin")):
            return "password_field_label"
        if any(k in t for k in ("sign in", "log in", "ok", "cancel", "next", "apply", "save", "close", "finish", "yes", "no")):
            return "button"
        if any(k in t for k in ("terminal", "powershell", "command prompt", "cmd", "bash")):
            return "terminal"
        if any(k in t for k in ("explorer", "files", "documents", "this pc")):
            return "file_explorer"
        if any(k in t for k in ("error", "warning", "failed", "denied")):
            return "error_message"
        if item.bbox.y > img_h * 0.90:
            return "taskbar_item"
        if item.bbox.x < img_w * 0.25 and item.bbox.y < img_h * 0.85:
            return "desktop_icon_or_label"
        return "text_element"

    def _detect_rectangles(self, gray: np.ndarray, w: int, h: int) -> list[DetectedElement]:
        edges = cv2.Canny(gray, 50, 150)
        contours, _ = cv2.findContours(edges, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
        found: list[DetectedElement] = []
        for cnt in contours:
            x, y, rw, rh = cv2.boundingRect(cnt)
            # Filter for input-box / button-like rectangular controls
            if 70 <= rw <= int(w * 0.55) and 20 <= rh <= 54:
                aspect = rw / float(rh)
                if 2.2 <= aspect <= 18.0:
                    found.append(
                        DetectedElement(
                            kind="input_field" if rw >= 140 else "button_box",
                            label="Detected rectangular control",
                            bbox=BoundingBox(x=float(x), y=float(y), width=float(rw), height=float(rh)),
                            center_x=round(x + rw / 2.0, 2),
                            center_y=round(y + rh / 2.0, 2),
                            confidence=0.62,
                            source="opencv_contour",
                        )
                    )
        # Keep top 12 by area descending to avoid noise
        found.sort(key=lambda e: e.bbox.width * e.bbox.height, reverse=True)
        return found[:12]

    def _find_best_target(
        self,
        query: str,
        elements: list[DetectedElement],
        img_w: int,
        img_h: int,
    ) -> DetectedElement | None:
        q = query.strip().lower()
        q_tokens = [tok for tok in re.split(r"[^a-z0-9]+", q) if len(tok) >= 2]
        if not q_tokens:
            return None

        best_el: DetectedElement | None = None
        best_score = 0.0

        for el in elements:
            label_l = el.label.lower()
            kind_l = el.kind.lower()
            if q == label_l:
                score = 1.0
            elif q in label_l:
                score = 0.92
            else:
                hits = sum(1 for tok in q_tokens if tok in label_l or tok in kind_l)
                score = (hits / float(len(q_tokens))) * 0.85

            # Boost OCR matches over generic contour boxes unless query explicitly asks for password/input field
            if el.source == "ocr":
                score += 0.05

            if score > best_score and score >= 0.45:
                best_score = score
                best_el = el

        # Special handling: if query asks for password field and we found a password label near an input_field
        if ("password" in q or "input" in q) and best_el and best_el.kind == "password_field_label":
            input_boxes = [e for e in elements if e.kind == "input_field"]
            if input_boxes:
                # Find closest input box near or just below the label
                closest = min(
                    input_boxes,
                    key=lambda b: abs(b.center_x - best_el.center_x) + abs(b.center_y - best_el.center_y),
                )
                if abs(closest.center_y - best_el.center_y) < img_h * 0.15:
                    return closest

        return best_el

from __future__ import annotations

import time
from typing import Any
import numpy as np

from .models import BoundingBox, OcrItem
from .security import redact_text


class LocalOcrEngine:
    """Local offline OCR engine backed by RapidOCR (ONNX Runtime)."""

    def __init__(self) -> None:
        self._engine: Any = None
        self._engine_name: str = "unavailable"
        self._init_error: str | None = None
        self._try_load()

    def _try_load(self) -> None:
        try:
            from rapidocr_onnxruntime import RapidOCR

            self._engine = RapidOCR()
            self._engine_name = "rapidocr-onnxruntime"
            self._init_error = None
        except Exception as exc:
            self._engine = None
            self._engine_name = "unavailable"
            self._init_error = str(exc)

    @property
    def available(self) -> bool:
        return self._engine is not None

    @property
    def engine_name(self) -> str:
        return self._engine_name

    @property
    def init_error(self) -> str | None:
        return self._init_error

    def extract(
        self,
        image_bgr: np.ndarray,
        region: BoundingBox | None = None,
        redact_sensitive: bool = True,
    ) -> tuple[list[OcrItem], str, float]:
        t0 = time.perf_counter()
        if self._engine is None:
            return [], "", round((time.perf_counter() - t0) * 1000, 2)

        offset_x = 0.0
        offset_y = 0.0
        work = image_bgr

        if region is not None:
            h, w = image_bgr.shape[:2]
            x1 = max(0, min(w - 1, int(round(region.x))))
            y1 = max(0, min(h - 1, int(round(region.y))))
            x2 = max(x1 + 1, min(w, int(round(region.x + region.width))))
            y2 = max(y1 + 1, min(h, int(round(region.y + region.height))))
            work = image_bgr[y1:y2, x1:x2]
            offset_x = float(x1)
            offset_y = float(y1)

        raw_result, _ = self._engine(work)
        items: list[OcrItem] = []
        lines: list[str] = []

        if raw_result:
            for entry in raw_result:
                # entry: [polygon_points, text, score]
                poly, text, score = entry[0], str(entry[1]), float(entry[2])
                safe_text = redact_text(text) if redact_sensitive else text
                xs = [float(p[0]) for p in poly]
                ys = [float(p[1]) for p in poly]
                min_x, max_x = min(xs), max(xs)
                min_y, max_y = min(ys), max(ys)
                items.append(
                    OcrItem(
                        text=safe_text,
                        confidence=max(0.0, min(1.0, score)),
                        bbox=BoundingBox(
                            x=round(min_x + offset_x, 2),
                            y=round(min_y + offset_y, 2),
                            width=round(max(1.0, max_x - min_x), 2),
                            height=round(max(1.0, max_y - min_y), 2),
                        ),
                    )
                )
                lines.append(safe_text)

        elapsed_ms = round((time.perf_counter() - t0) * 1000, 2)
        return items, "\n".join(lines), elapsed_ms

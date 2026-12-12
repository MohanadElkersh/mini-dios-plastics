"""Request and upload size limits (Render Free: 512 MB RAM).

Plant workbooks (.xlsx), plant CSVs and backtest logs are capped at `MAX_UPLOAD_MB` (default 10 MB).
Larger requests get HTTP 413 with a plain English and Arabic message, before the body is parsed.
"""
from __future__ import annotations

import os


DEFAULT_MAX_UPLOAD_MB = 10
# Multipart boundaries and small form fields (config, currency) ride along with the file.
MULTIPART_OVERHEAD_BYTES = 256 * 1024


def max_upload_bytes() -> int:
    try:
        mb = int(os.environ.get("MAX_UPLOAD_MB", DEFAULT_MAX_UPLOAD_MB))
    except ValueError:
        mb = DEFAULT_MAX_UPLOAD_MB
    return max(1, min(50, mb)) * 1024 * 1024


def max_request_bytes() -> int:
    return max_upload_bytes() + MULTIPART_OVERHEAD_BYTES


def too_large_payload() -> dict:
    mb = max_upload_bytes() // (1024 * 1024)
    en = f"File is too large. The maximum size is {mb} MB."
    ar = f"الملف كبير جدًا. الحد الأقصى للحجم هو {mb} ميجابايت."
    # The UI shows `detail` as-is, so it carries both languages; `detail_en` / `detail_ar` are for clients
    # that pick one.
    return {"detail": f"{en} {ar}", "detail_en": en, "detail_ar": ar, "code": "file_too_large", "max_mb": mb}


class UploadTooLargeError(Exception):
    """An uploaded file is over `MAX_UPLOAD_MB`; `main.py` answers it with HTTP 413 and `too_large_payload()`."""

    status_code = 413


def ensure_upload_size(size: int) -> None:
    """Raise `UploadTooLargeError` (HTTP 413) when an uploaded file is over the limit."""
    if size > max_upload_bytes():
        raise UploadTooLargeError(too_large_payload()["detail_en"])


async def read_upload_capped(upload) -> bytes:
    """Read an uploaded file, reading at most one byte past the limit so an oversized file never sits in memory."""
    data = await upload.read(max_upload_bytes() + 1)
    ensure_upload_size(len(data))
    return data

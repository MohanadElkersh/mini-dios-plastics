"""Lightweight HMAC-SHA256 session authentication, rate limiting, and Copilot quota shield.

Designed for shareable hosted demos of Mini-DIOS Plastics:
- `AUTH_ENABLED=false` (default): local frictionless mode (`start.bat`, `pytest`).
- `AUTH_ENABLED=true`: protects all operational `/api/*` endpoints behind an `HttpOnly`
  HMAC-SHA256 signed session cookie (`dios_session`).
- Per-IP sliding-window brute-force rate limiting on `POST /api/auth/login`.
- Hourly sliding-window quota shield protecting live Gemini / AI Gateway calls with automatic fallback
  to deterministic offline CP-SAT. The per-client cap (`COPILOT_MAX_LIVE_CALLS_PER_HOUR`) is counted per
  access code, not per login, so signing in again does not reset it; an app-wide cap
  (`COPILOT_MAX_LIVE_CALLS_PER_HOUR_GLOBAL`) bounds total spend across all clients.
- Memory bound (Render Free, 512 MB): each bucket holds at most its limit of timestamps, and the number of
  tracked keys (IPs, access codes, sessions) is capped at `RATE_LIMIT_MAX_TRACKED_KEYS` (default 2048);
  stale keys are dropped first, then the least recently active. The app-wide bucket is never dropped.
"""
from __future__ import annotations

import base64
import hashlib
import hmac
import json
import os
import secrets
import threading
import time
from collections import defaultdict, deque
from typing import Optional

from fastapi import HTTPException, Request, Response
from pydantic import BaseModel

SESSION_COOKIE_NAME = "dios_session"
SESSION_TTL_SECONDS = 60 * 60 * 24  # 24 hours
LOGIN_WINDOW_SECONDS = 60 * 5  # 5 minutes
LOGIN_MAX_FAILURES = 10
COPILOT_WINDOW_SECONDS = 60 * 60  # 1 hour
COPILOT_GLOBAL_BUCKET = "__global__"

_EPHEMERAL_FALLBACK_SECRET = secrets.token_hex(32)
_lock = threading.Lock()
_login_failures: dict[str, deque[float]] = defaultdict(deque)
_copilot_calls: dict[str, deque[float]] = defaultdict(deque)
DEFAULT_MAX_TRACKED_KEYS = 2048


def _max_tracked_keys() -> int:
    try:
        return max(64, min(100_000, int(os.environ.get("RATE_LIMIT_MAX_TRACKED_KEYS", DEFAULT_MAX_TRACKED_KEYS))))
    except ValueError:
        return DEFAULT_MAX_TRACKED_KEYS


def _prune_buckets(buckets: dict[str, deque[float]], window_s: float, now: float, keep: tuple[str, ...] = ()) -> None:
    """Keep the number of tracked keys bounded. Caller must hold `_lock`."""
    cap = _max_tracked_keys()
    if len(buckets) <= cap:
        return
    for key in list(buckets):
        if key in keep:
            continue
        dq = buckets[key]
        while dq and now - dq[0] > window_s:
            dq.popleft()
        if not dq:
            del buckets[key]
    if len(buckets) <= cap:
        return
    by_last_seen = sorted((k for k in buckets if k not in keep), key=lambda k: buckets[k][-1] if buckets[k] else 0.0)
    for key in by_last_seen[: len(buckets) - cap]:
        del buckets[key]


class AuthSession(BaseModel):
    session_id: str
    client_label: str
    authenticated: bool = True
    auth_enabled: bool = False
    is_admin: bool = False


def is_admin_label(client_label: Optional[str], auth_enabled: Optional[bool] = None) -> bool:
    """Return True if the session has Admin privileges (local dev when AUTH_ENABLED=false, or Admin passcode)."""
    enabled = is_auth_enabled() if auth_enabled is None else auth_enabled
    if not enabled:
        return True
    lbl = (client_label or "").strip().lower()
    return lbl in ("admin", "system admin", "superadmin")


def is_auth_enabled() -> bool:
    return os.environ.get("AUTH_ENABLED", "false").strip().lower() in ("true", "1", "yes")


def is_neon_auth_bearer_enabled() -> bool:
    return os.environ.get("NEON_AUTH_BEARER_ENABLED", "false").strip().lower() in ("true", "1", "yes")


def is_instant_demo_enabled() -> bool:
    return os.environ.get("ALLOW_INSTANT_DEMO", "false").strip().lower() in ("true", "1", "yes")


def get_auth_secret() -> str:
    secret = os.environ.get("AUTH_SECRET_KEY", "").strip()
    return secret if secret else _EPHEMERAL_FALLBACK_SECRET


def get_copilot_hourly_limit() -> int:
    raw = os.environ.get("COPILOT_MAX_LIVE_CALLS_PER_HOUR", "15").strip()
    try:
        val = int(raw)
        return max(0, val)
    except ValueError:
        return 15


def get_copilot_global_hourly_limit() -> int:
    """App-wide cap on live AI calls per hour across every client (default: 4x the per-client cap)."""
    raw = os.environ.get("COPILOT_MAX_LIVE_CALLS_PER_HOUR_GLOBAL", "").strip()
    if raw:
        try:
            return max(0, int(raw))
        except ValueError:
            pass
    return get_copilot_hourly_limit() * 4


def copilot_quota_key(session: "AuthSession") -> str:
    """Bucket key for the live AI quota.

    With the Login Gate on, every login mints a new `session_id`, so a per-session bucket would reset on
    each sign-in. Count per access-code label instead (all logins with the same code share one bucket).
    """
    if session.auth_enabled:
        label = (session.client_label or "").strip().lower() or "unknown"
        return f"label:{label}"
    return f"session:{session.session_id}"


def parse_access_codes() -> dict[str, str]:
    """Return mapping of `{passcode: client_label}` from `DEMO_ACCESS_CODES` and `ADMIN_PASSWORD`."""
    mapping: dict[str, str] = {}
    raw_codes = os.environ.get("DEMO_ACCESS_CODES", "").strip()
    if raw_codes:
        for entry in raw_codes.split(","):
            entry = entry.strip()
            if not entry:
                continue
            if ":" in entry:
                label, code = entry.split(":", 1)
                label = label.strip() or "Executive Demo"
                code = code.strip()
                if code:
                    mapping[code] = label
            else:
                mapping[entry] = "Executive Demo"

    admin_pw = os.environ.get("ADMIN_PASSWORD", "").strip()
    if admin_pw:
        mapping[admin_pw] = "Admin"

    return mapping


def verify_passcode(passcode: str) -> Optional[str]:
    """Constant-time lookup of passcode against configured access codes. Returns client_label or None."""
    candidate = (passcode or "").strip()
    if not candidate:
        return None
    codes = parse_access_codes()
    matched_label: Optional[str] = None
    for valid_code, label in codes.items():
        if hmac.compare_digest(candidate.encode("utf-8"), valid_code.encode("utf-8")):
            matched_label = label
    return matched_label


def _b64url_encode(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def _b64url_decode(s: str) -> bytes:
    pad = "=" * (-len(s) % 4)
    return base64.urlsafe_b64decode(s + pad)


def sign_session_token(session_id: str, client_label: str, ttl_seconds: int = SESSION_TTL_SECONDS) -> str:
    now = int(time.time())
    payload = {
        "sid": session_id,
        "lbl": client_label,
        "iat": now,
        "exp": now + ttl_seconds,
    }
    payload_bytes = json.dumps(payload, separators=(",", ":"), sort_keys=True).encode("utf-8")
    payload_b64 = _b64url_encode(payload_bytes)
    sig = hmac.new(get_auth_secret().encode("utf-8"), payload_b64.encode("ascii"), hashlib.sha256).digest()
    sig_b64 = _b64url_encode(sig)
    return f"{payload_b64}.{sig_b64}"


def verify_session_token(token: Optional[str]) -> Optional[AuthSession]:
    if not token or "." not in token:
        return None
    parts = token.split(".", 1)
    if len(parts) != 2:
        return None
    payload_b64, sig_b64 = parts
    expected_sig = hmac.new(
        get_auth_secret().encode("utf-8"), payload_b64.encode("ascii"), hashlib.sha256
    ).digest()
    try:
        actual_sig = _b64url_decode(sig_b64)
    except Exception:
        return None
    if not hmac.compare_digest(actual_sig, expected_sig):
        return None
    try:
        payload = json.loads(_b64url_decode(payload_b64).decode("utf-8"))
        if int(payload.get("exp", 0)) < int(time.time()):
            return None
        sid = str(payload.get("sid", "")).strip()
        lbl = str(payload.get("lbl", "Executive Demo")).strip() or "Executive Demo"
        if not sid:
            return None
        auth_on = is_auth_enabled()
        return AuthSession(
            session_id=sid,
            client_label=lbl,
            authenticated=True,
            auth_enabled=auth_on,
            is_admin=is_admin_label(lbl, auth_on),
        )
    except Exception:
        return None


def set_session_cookie(response: Response, request: Request, token: str) -> None:
    forwarded_proto = (request.headers.get("x-forwarded-proto") or "").lower()
    force_secure = os.environ.get("COOKIE_SECURE", "").strip().lower() in ("true", "1", "yes")
    is_secure = force_secure or request.url.scheme == "https" or forwarded_proto == "https"
    response.set_cookie(
        key=SESSION_COOKIE_NAME,
        value=token,
        max_age=SESSION_TTL_SECONDS,
        httponly=True,
        samesite="lax",
        secure=is_secure,
        path="/",
    )


def clear_session_cookie(response: Response) -> None:
    response.delete_cookie(key=SESSION_COOKIE_NAME, path="/", samesite="lax")


def get_trusted_proxy_hops() -> int:
    """Number of trusted proxies that append to `X-Forwarded-For` in front of this service.

    `TRUSTED_PROXY_HOPS` (default 2: Cloudflare edge + Render load balancer). Render appends to,
    rather than replaces, any client-sent `X-Forwarded-For`, so only entries added by trusted
    proxies (counted from the right) can be believed.
    """
    raw = os.environ.get("TRUSTED_PROXY_HOPS", "2").strip()
    try:
        return max(1, min(10, int(raw)))
    except ValueError:
        return 2


def resolve_client_ip_from_xff(xff: Optional[str], hops: Optional[int] = None) -> Optional[str]:
    """Pick the client address from `X-Forwarded-For` without trusting client-supplied entries.

    Takes the entry `hops` positions from the right (the address the outermost trusted proxy saw).
    A single-entry header (as sent by our own Next.js proxy over Render's private network) is used
    as-is. Leftmost entries, which any client can forge, are never preferred.
    """
    if not xff:
        return None
    parts = [p.strip() for p in xff.split(",") if p.strip()]
    if not parts:
        return None
    n_hops = get_trusted_proxy_hops() if hops is None else max(1, hops)
    idx = max(0, len(parts) - n_hops)
    return parts[idx]


def get_client_ip(request: Request) -> str:
    """Per-client key for the login brute-force limiter (never one shared global bucket)."""
    ip = resolve_client_ip_from_xff(request.headers.get("x-forwarded-for"))
    if ip:
        return ip
    if request.client and request.client.host:
        return request.client.host
    return "unknown"


def check_login_rate_limit(ip: str) -> None:
    now = time.time()
    with _lock:
        dq = _login_failures.get(ip)
        if dq is None:
            return
        while dq and now - dq[0] > LOGIN_WINDOW_SECONDS:
            dq.popleft()
        if not dq:
            del _login_failures[ip]
            return
        if len(dq) >= LOGIN_MAX_FAILURES:
            raise HTTPException(
                status_code=429,
                detail="Too many failed login attempts. Please wait a few minutes and try again.",
            )


def record_login_failure(ip: str) -> None:
    now = time.time()
    with _lock:
        _prune_buckets(_login_failures, LOGIN_WINDOW_SECONDS, now, keep=(ip,))
        dq = _login_failures[ip]
        while dq and now - dq[0] > LOGIN_WINDOW_SECONDS:
            dq.popleft()
        dq.append(now)


def clear_login_failures(ip: str) -> None:
    with _lock:
        _login_failures.pop(ip, None)


def consume_copilot_live_quota(quota_key: str) -> tuple[bool, int, int]:
    """Check and consume 1 live AI call for `quota_key` (see `copilot_quota_key`).

    Both the per-client and the app-wide hourly caps must have room; a call is only counted when it is
    allowed. Returns `(allowed, used_in_window, limit)` for the per-client bucket.
    """
    limit = get_copilot_hourly_limit()
    if limit <= 0:
        return False, 0, 0
    global_limit = get_copilot_global_hourly_limit()
    now = time.time()
    with _lock:
        _prune_buckets(_copilot_calls, COPILOT_WINDOW_SECONDS, now, keep=(COPILOT_GLOBAL_BUCKET, quota_key))
        dq = _copilot_calls[quota_key]
        gdq = _copilot_calls[COPILOT_GLOBAL_BUCKET]
        for q in (dq, gdq):
            while q and now - q[0] > COPILOT_WINDOW_SECONDS:
                q.popleft()
        if len(dq) >= limit or len(gdq) >= global_limit:
            return False, len(dq), limit
        dq.append(now)
        gdq.append(now)
        return True, len(dq), limit


def reset_auth_runtime_state() -> None:
    """Clear in-memory rate-limit, quota counters, and sandbox engine overrides (for tests)."""
    with _lock:
        _login_failures.clear()
        _copilot_calls.clear()
    try:
        from .solver import clear_all_sandbox_engine_overrides

        clear_all_sandbox_engine_overrides()
    except Exception:
        pass


def get_optional_session(request: Request) -> Optional[AuthSession]:
    token = request.cookies.get(SESSION_COOKIE_NAME)
    sess = verify_session_token(token)
    if sess is not None:
        return sess
    # Optional Neon Auth JWT Bearer tokens verified against NEON_AUTH_JWKS_URL. Off unless
    # NEON_AUTH_BEARER_ENABLED=true: otherwise anyone who can create a Neon Auth account would bypass
    # the access-code Login Gate.
    if not is_neon_auth_bearer_enabled():
        return None
    auth_header = (request.headers.get("authorization") or "").strip()
    if auth_header.lower().startswith("bearer "):
        bearer_token = auth_header[7:].strip()
        if bearer_token:
            from .neon_services import verify_neon_auth_jwt

            neon_claims = verify_neon_auth_jwt(bearer_token)
            if neon_claims is not None:
                auth_on = is_auth_enabled()
                lbl = neon_claims["client_label"]
                # A self-chosen account name must never grant Admin (labels like "admin" do).
                if is_admin_label(lbl, True):
                    lbl = "Neon Auth User"
                return AuthSession(
                    session_id=neon_claims["session_id"],
                    client_label=lbl,
                    authenticated=True,
                    auth_enabled=auth_on,
                    is_admin=False,
                )
    return None


def require_auth_session(request: Request) -> AuthSession:
    """FastAPI dependency protecting operational `/api/*` endpoints when `AUTH_ENABLED=true`."""
    if not is_auth_enabled():
        return AuthSession(
            session_id="local",
            client_label="Local Plant",
            authenticated=True,
            auth_enabled=False,
            is_admin=True,
        )
    session = get_optional_session(request)
    if session is None:
        raise HTTPException(status_code=401, detail="Authentication required. Please sign in with an access code.")
    return session


def require_admin_session(request: Request) -> AuthSession:
    """FastAPI dependency restricting engine-mode switching strictly to Admin sessions."""
    session = require_auth_session(request)
    if not session.is_admin and not is_admin_label(session.client_label, session.auth_enabled):
        raise HTTPException(
            status_code=403,
            detail="Admin privileges required to inspect or switch the optimization engine.",
        )
    return session


def new_session_id() -> str:
    return f"sess_{secrets.token_hex(12)}"

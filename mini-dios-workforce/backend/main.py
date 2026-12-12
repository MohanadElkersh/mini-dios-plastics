"""FastAPI application entrypoint for Mini-DIOS Plastics."""
from __future__ import annotations

import os

from dotenv import load_dotenv
from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from core.neon_services import load_neon_env

load_neon_env()
load_dotenv()

from api.routes import router
from core.audit import PostgresUnavailableError
from core.disruptions import UnknownMachineError
from core.solver import SolverBusyError
from core.upload_limits import UploadTooLargeError, max_request_bytes, too_large_payload

app = FastAPI(
    title="Mini-DIOS Plastics API",
    description="Deterministic Google OR-Tools CP-SAT Plastic Manufacturing Decision Intelligence OS (Egypt & KSA)",
    version="2.1.0",
)

origins_env = os.environ.get("ALLOWED_ORIGINS") or os.environ.get(
    "CORS_ORIGINS", "http://localhost:3000,http://127.0.0.1:3000"
)
allow_origins = [o.strip() for o in origins_env.split(",") if o.strip()] or [
    "http://localhost:3000",
    "http://127.0.0.1:3000",
]
allow_credentials = "*" not in allow_origins


@app.middleware("http")
async def request_size_limit(request: Request, call_next):
    """Reject oversized uploads (plant .xlsx / CSV, backtest logs) with 413 before the body is read."""
    if request.method in ("POST", "PUT", "PATCH"):
        raw_len = request.headers.get("content-length")
        if raw_len is not None:
            try:
                too_big = int(raw_len) > max_request_bytes()
            except ValueError:
                too_big = False
            if too_big:
                return JSONResponse(status_code=413, content=too_large_payload())
    return await call_next(request)


# Added after the size guard so CORS wraps it and a 413 still carries CORS headers.
app.add_middleware(
    CORSMiddleware,
    allow_origins=allow_origins,
    allow_credentials=allow_credentials,
    allow_methods=["*"],
    allow_headers=["*"],
    expose_headers=["Content-Disposition"],
)

app.include_router(router)


SOLVER_BUSY_MESSAGE_AR = "يتم حساب خطة إنتاج أخرى الآن على الخادم. يرجى إعادة المحاولة بعد ثوانٍ."


@app.exception_handler(SolverBusyError)
async def solver_busy_handler(request: Request, exc: SolverBusyError) -> JSONResponse:
    """Render Free (512 MB) guard: answer a clean 429 instead of running a second CP-SAT solve."""
    return JSONResponse(
        status_code=429,
        headers={"Retry-After": "5"},
        content={
            "detail": str(exc),
            "detail_ar": SOLVER_BUSY_MESSAGE_AR,
            "code": "solver_busy",
            "retry_after_s": 5,
        },
    )


@app.exception_handler(PostgresUnavailableError)
async def database_unavailable_handler(request: Request, exc: PostgresUnavailableError) -> JSONResponse:
    """Neon is configured but unreachable (e.g. still waking): answer 503 so the client retries, never
    silently save to throwaway storage."""
    return JSONResponse(
        status_code=503,
        headers={"Retry-After": "5"},
        content={
            "detail": "The database is waking up or unreachable. Please retry in a few seconds.",
            "code": "database_unavailable",
            "retry_after_s": 5,
        },
    )


@app.exception_handler(UploadTooLargeError)
async def upload_too_large_handler(request: Request, exc: UploadTooLargeError) -> JSONResponse:
    """Plant workbook / CSV / backtest file over MAX_UPLOAD_MB (default 10 MB)."""
    return JSONResponse(status_code=413, content=too_large_payload())


@app.exception_handler(UnknownMachineError)
async def unknown_press_handler(request: Request, exc: UnknownMachineError) -> JSONResponse:
    """A scenario that targets a press id missing from the plant is a client error, not a skipped shock."""
    return JSONResponse(status_code=422, content={"detail": str(exc), "code": "unknown_press"})


@app.get("/")
def root() -> dict:
    return {"service": "Mini-DIOS Plastics", "docs": "/docs", "health": "/api/health"}

/**
 * Server-side session check for Next.js route handlers that do NOT go through the
 * `/api/[...path]` proxy (e.g. `/api/neon/*`). Asks the FastAPI backend who the caller is,
 * using the caller's own cookie / bearer token, so these routes honour the same Login Gate and
 * sandbox isolation as every proxied endpoint.
 */
import { NextRequest, NextResponse } from "next/server";

export interface ServerSession {
  sessionId: string;
  isAdmin: boolean;
}

function resolveBackendBase(): string {
  const raw = (process.env.BACKEND_INTERNAL_URL || "http://127.0.0.1:8000").trim();
  return (/^https?:\/\//i.test(raw) ? raw : `http://${raw}`).replace(/\/+$/, "");
}

/**
 * Returns the caller's session, or a ready-to-send error response (401 signed out, 503 backend down).
 */
export async function requireServerSession(
  req: NextRequest
): Promise<{ session: ServerSession; error: null } | { session: null; error: Response }> {
  const headers = new Headers();
  const cookie = req.headers.get("cookie");
  const authorization = req.headers.get("authorization");
  if (cookie) headers.set("cookie", cookie);
  if (authorization) headers.set("authorization", authorization);
  headers.set("accept", "application/json");

  try {
    const res = await fetch(`${resolveBackendBase()}/api/auth/me`, {
      headers,
      cache: "no-store",
      redirect: "manual",
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) {
      return {
        session: null,
        error: NextResponse.json({ ok: false, error: "Session check failed." }, { status: 503 }),
      };
    }
    const me = (await res.json()) as {
      authenticated?: boolean;
      session_id?: string | null;
      is_admin?: boolean;
    };
    if (!me.authenticated || !me.session_id) {
      return {
        session: null,
        error: NextResponse.json(
          { ok: false, error: "Authentication required. Please sign in with an access code." },
          { status: 401 }
        ),
      };
    }
    return { session: { sessionId: me.session_id, isAdmin: Boolean(me.is_admin) }, error: null };
  } catch {
    return {
      session: null,
      error: NextResponse.json(
        { ok: false, error: "Backend service is unreachable or waking up. Please retry in a few seconds." },
        { status: 503 }
      ),
    };
  }
}

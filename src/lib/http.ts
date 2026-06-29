import { NextResponse } from "next/server";

export function ok<T>(data: T, init?: ResponseInit) {
  return NextResponse.json({ ok: true, data }, init);
}

export function fail(message: string, status = 400) {
  return NextResponse.json({ ok: false, error: message }, { status });
}

/** Wrap a handler so thrown errors become a clean JSON 500 instead of a crash. */
export function handler<T>(fn: () => Promise<T>) {
  return fn().catch((e: unknown) => {
    const msg = e instanceof Error ? e.message : "Internal error";
    // eslint-disable-next-line no-console
    console.error("[api]", e);
    return fail(msg, 500);
  });
}

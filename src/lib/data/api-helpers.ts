// VIORA — shared API route helpers
//
// Tiny utilities to keep every API route consistent: JSON success/error
// envelopes, body parsing, and a wrapper that turns thrown errors into 500s
// instead of crashing the route.

import { NextResponse } from 'next/server';

export function ok<T>(data: T, init?: ResponseInit) {
  return NextResponse.json({ ok: true, data }, init);
}

export function fail(error: string, status = 400, details?: Record<string, unknown>) {
  return NextResponse.json({ ok: false, error, ...details }, { status });
}

/** Parse a JSON body, returning null on malformed input. */
export async function parseBody<T = Record<string, unknown>>(
  req: Request,
): Promise<T | null> {
  try {
    return (await req.json()) as T;
  } catch {
    return null;
  }
}

/**
 * Run a route handler, converting any thrown error into a 500 JSON envelope.
 * Keeps individual handlers free of repetitive try/catch.
 */
export async function handle(
  fn: () => Promise<NextResponse>,
): Promise<NextResponse> {
  try {
    return await fn();
  } catch (err) {
    const message = err instanceof Error ? err.message : 'internal_error';
    // Log server-side; never leak internals to the client.
    console.error('[api] unhandled error:', message);
    return fail('internal_error', 500);
  }
}

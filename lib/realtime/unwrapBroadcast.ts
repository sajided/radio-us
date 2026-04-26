/**
 * Realtime "broadcast" callbacks may receive the inner payload, or a wrapper with
 * `event` + `payload`, or nested `payload.p` (Supabase v2+ varies by client).
 */
function asRecord(x: unknown): Record<string, unknown> | null {
  if (x == null || typeof x !== "object" || Array.isArray(x)) {
    return null;
  }
  return x as Record<string, unknown>;
}

export function unwrapBroadcast<T>(raw: unknown, key: string): T | undefined {
  const m = asRecord(raw);
  if (!m) {
    return undefined;
  }
  const v = m[key];
  if (v !== undefined && v !== null) {
    return v as T;
  }
  const pl = asRecord(m.payload) ?? asRecord(m.data);
  if (pl) {
    const inner = pl[key];
    if (inner !== undefined && inner !== null) {
      return inner as T;
    }
  }
  return undefined;
}

/** For WebRTC, also accept a flat { type, from, sdp } on the custom payload. */
export function unwrapRtcPayload(raw: unknown): unknown {
  const p = unwrapBroadcast<unknown>(raw, "p");
  if (p != null) {
    return p;
  }
  const m = asRecord(raw);
  if (m && typeof m.type === "string" && typeof m.from === "string") {
    return m;
  }
  if (m) {
    const pl = asRecord(m.payload);
    if (pl && typeof pl.type === "string" && typeof pl.from === "string") {
      return pl;
    }
  }
  return undefined;
}

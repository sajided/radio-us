import { createClient } from "@supabase/supabase-js";

/** Server-only client for queue and storage (Route Handlers / server actions). */
export function createServiceClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    throw new Error("Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY");
  }
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export function getRoomId(): string {
  const id = process.env.COZYCAST_ROOM_ID ?? process.env.NEXT_PUBLIC_COZYCAST_ROOM_ID;
  if (!id) {
    throw new Error("Missing COZYCAST_ROOM_ID or NEXT_PUBLIC_COZYCAST_ROOM_ID");
  }
  return id;
}

import type { SupabaseClient } from "@supabase/supabase-js";

const BUCKET = "voicemails";

/**
 * Best-effort removal of a voicemail file from Storage. On failure, logs; callers
 * should still remove the `queue_items` row so the UI does not get stuck.
 */
export async function removeVoicemailFromStorage(
  supabase: SupabaseClient,
  storagePath: string | null | undefined
): Promise<void> {
  if (storagePath == null) {
    return;
  }
  const path = storagePath.trim();
  if (path.length === 0) {
    return;
  }
  const { error } = await supabase.storage.from(BUCKET).remove([path]);
  if (error) {
    console.error("[voicemails] storage.remove failed:", path, error.message);
  }
}

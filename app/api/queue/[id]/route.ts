import { NextRequest, NextResponse } from "next/server";
import { removeVoicemailFromStorage } from "@/lib/voicemail/removeFromStorage";
import { createServiceClient, getRoomId } from "@/lib/supabase/service";

export async function DELETE(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const supabase = createServiceClient();
  const roomId = getRoomId();

  const { data: row, error: fetchErr } = await supabase
    .from("queue_items")
    .select("id, voicemail_storage_path")
    .eq("id", id)
    .eq("room_id", roomId)
    .maybeSingle();

  if (fetchErr) {
    return NextResponse.json({ error: fetchErr.message }, { status: 500 });
  }
  if (!row) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  await removeVoicemailFromStorage(supabase, row.voicemail_storage_path);

  const { error } = await supabase
    .from("queue_items")
    .delete()
    .eq("id", id)
    .eq("room_id", roomId);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  return NextResponse.json({ ok: true });
}

import { NextRequest, NextResponse } from "next/server";
import { removeVoicemailFromStorage } from "@/lib/voicemail/removeFromStorage";
import { createServiceClient, getRoomId } from "@/lib/supabase/service";

/** After a track ends: remove the head row if it matches `endedVideoId`, return next first row. */
export async function POST(request: NextRequest) {
  const supabase = createServiceClient();
  const roomId = getRoomId();
  let body: { endedVideoId: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }
  if (!body.endedVideoId) {
    return NextResponse.json({ error: "endedVideoId required" }, { status: 400 });
  }

  const { data: first, error: firstErr } = await supabase
    .from("queue_items")
    .select("id, position, youtube_video_id, title, thumbnail_url, voicemail_storage_path, voicemail_duration_sec")
    .eq("room_id", roomId)
    .order("position", { ascending: true })
    .limit(1)
    .maybeSingle();

  if (firstErr) {
    return NextResponse.json({ error: firstErr.message }, { status: 500 });
  }
  if (!first || first.youtube_video_id !== body.endedVideoId) {
    const { data: nextItems } = await supabase
      .from("queue_items")
      .select("id, position, youtube_video_id, title, thumbnail_url, voicemail_storage_path, voicemail_duration_sec")
      .eq("room_id", roomId)
      .order("position", { ascending: true })
      .limit(1);
    return NextResponse.json({ removed: false, next: nextItems?.[0] ?? null });
  }

  await removeVoicemailFromStorage(supabase, first.voicemail_storage_path);

  const { error: delErr } = await supabase.from("queue_items").delete().eq("id", first.id);
  if (delErr) {
    return NextResponse.json({ error: delErr.message }, { status: 500 });
  }

  const { data: nextItems } = await supabase
    .from("queue_items")
    .select("id, position, youtube_video_id, title, thumbnail_url, voicemail_storage_path, voicemail_duration_sec")
    .eq("room_id", roomId)
    .order("position", { ascending: true })
    .limit(1);

  return NextResponse.json({ removed: true, next: nextItems?.[0] ?? null });
}

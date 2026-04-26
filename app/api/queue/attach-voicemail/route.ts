import { NextRequest, NextResponse } from "next/server";
import { createServiceClient, getRoomId } from "@/lib/supabase/service";

export async function POST(request: NextRequest) {
  const supabase = createServiceClient();
  const roomId = getRoomId();
  let body: { queueItemId: string; storagePath: string; durationSec: number };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }
  if (!body.queueItemId || !body.storagePath) {
    return NextResponse.json({ error: "queueItemId and storagePath required" }, { status: 400 });
  }

  const { data, error } = await supabase
    .from("queue_items")
    .update({
      voicemail_storage_path: body.storagePath,
      voicemail_duration_sec: body.durationSec ?? 0,
    })
    .eq("id", body.queueItemId)
    .eq("room_id", roomId)
    .select("id, voicemail_storage_path, voicemail_duration_sec")
    .single();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  return NextResponse.json({ item: data });
}

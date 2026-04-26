import { NextRequest, NextResponse } from "next/server";
import { createServiceClient, getRoomId } from "@/lib/supabase/service";

export async function GET() {
  const supabase = createServiceClient();
  const roomId = getRoomId();
  const { data, error } = await supabase
    .from("queue_items")
    .select("id, position, youtube_video_id, title, thumbnail_url, voicemail_storage_path, voicemail_duration_sec, created_at")
    .eq("room_id", roomId)
    .order("position", { ascending: true });

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  return NextResponse.json({ items: data ?? [] });
}

export async function POST(request: NextRequest) {
  const supabase = createServiceClient();
  const roomId = getRoomId();
  let body: {
    videoId: string;
    title: string;
    thumbnail?: string;
  };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }
  if (!body.videoId || !body.title) {
    return NextResponse.json({ error: "videoId and title required" }, { status: 400 });
  }

  const { data: maxRow, error: maxErr } = await supabase
    .from("queue_items")
    .select("position")
    .eq("room_id", roomId)
    .order("position", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (maxErr) {
    return NextResponse.json({ error: maxErr.message }, { status: 500 });
  }

  const nextPos = (maxRow?.position ?? -1) + 1;
  const { data: row, error } = await supabase
    .from("queue_items")
    .insert({
      room_id: roomId,
      position: nextPos,
      youtube_video_id: body.videoId,
      title: body.title,
      thumbnail_url: body.thumbnail ?? null,
    })
    .select("id, position, youtube_video_id, title, thumbnail_url, voicemail_storage_path, voicemail_duration_sec, created_at")
    .single();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  return NextResponse.json({ item: row });
}

import { NextRequest, NextResponse } from "next/server";
import { createServiceClient, getRoomId } from "@/lib/supabase/service";
import { randomBytes } from "node:crypto";

export async function POST(request: NextRequest) {
  const supabase = createServiceClient();
  const roomId = getRoomId();
  const form = await request.formData();
  const file = form.get("file");
  if (!file || !(file instanceof File)) {
    return NextResponse.json({ error: "file required" }, { status: 400 });
  }

  const t = (file.type || "").toLowerCase();
  const ext = t.includes("webm")
    ? "webm"
    : t.includes("ogg")
      ? "ogg"
      : t.includes("mp4") || t.includes("m4a") || t.includes("mpeg4")
        ? "m4a"
        : t.includes("mp3")
          ? "mp3"
          : "webm";
  const name = `${roomId}/${Date.now()}-${randomBytes(4).toString("hex")}.${ext}`;

  const ab = await file.arrayBuffer();
  const { data, error } = await supabase.storage.from("voicemails").upload(name, ab, {
    contentType: file.type || (ext === "m4a" ? "audio/mp4" : `audio/${ext}`),
    upsert: false,
  });

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  return NextResponse.json({ path: data.path, fullPath: data.path });
}

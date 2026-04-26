import { NextRequest, NextResponse } from "next/server";
import { createServiceClient, getRoomId } from "@/lib/supabase/service";

/**
 * Returns a time-limited signed URL so the browser can play the memo even if
 * the bucket is not public, or the public URL path encoding was wrong.
 */
export async function GET(request: NextRequest) {
  const path = request.nextUrl.searchParams.get("path");
  if (!path) {
    return NextResponse.json({ error: "path required" }, { status: 400 });
  }
  const roomId = getRoomId();
  if (!path.startsWith(`${roomId}/`)) {
    return NextResponse.json({ error: "path not in this room" }, { status: 403 });
  }
  const supabase = createServiceClient();
  const { data, error } = await supabase.storage
    .from("voicemails")
    .createSignedUrl(path, 3600);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  if (!data?.signedUrl) {
    return NextResponse.json({ error: "no signed url" }, { status: 500 });
  }
  return NextResponse.json({ url: data.signedUrl });
}

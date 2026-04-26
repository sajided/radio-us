import { NextRequest, NextResponse } from "next/server";

export async function GET(request: NextRequest) {
  const key = process.env.YOUTUBE_DATA_API_KEY;
  if (!key) {
    return NextResponse.json({ error: "YOUTUBE_DATA_API_KEY is not set" }, { status: 500 });
  }
  const q = request.nextUrl.searchParams.get("q")?.trim();
  if (!q) {
    return NextResponse.json({ error: "Missing query param q" }, { status: 400 });
  }

  const url = new URL("https://www.googleapis.com/youtube/v3/search");
  url.searchParams.set("key", key);
  url.searchParams.set("part", "snippet");
  url.searchParams.set("type", "video");
  url.searchParams.set("maxResults", "12");
  url.searchParams.set("q", q);

  const res = await fetch(url.toString());
  if (!res.ok) {
    const text = await res.text();
    return NextResponse.json(
      { error: "YouTube search failed", detail: text },
      { status: 502 }
    );
  }

  const data = (await res.json()) as {
    items?: Array<{
      id: { videoId?: string };
      snippet?: { title?: string; thumbnails?: { default?: { url?: string } } };
    }>;
  };

  const items = (data.items ?? [])
    .map((it) => {
      const videoId = it.id?.videoId;
      if (!videoId) return null;
      return {
        videoId,
        title: it.snippet?.title ?? "Unknown",
        thumbnail: it.snippet?.thumbnails?.default?.url ?? "",
      };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null);

  return NextResponse.json({ items });
}

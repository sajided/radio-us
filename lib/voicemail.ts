/**
 * Fetches a time-limited signed URL from the server (service role) so playback works
 * even if the public bucket URL fails (private bucket, encoding, CORS, etc.).
 */
export async function getVoicemailPlayUrl(storagePath: string): Promise<string | null> {
  if (!storagePath) {
    return null;
  }
  const res = await fetch(
    `/api/voicemail/signed-url?path=${encodeURIComponent(storagePath)}`
  );
  if (!res.ok) {
    return null;
  }
  const { url } = (await res.json()) as { url: string };
  return url ?? null;
}

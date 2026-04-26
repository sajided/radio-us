-- Run in Supabase SQL Editor after creating a project. Set COZYCAST_ROOM_ID to match your env.

-- Queue items (server uses service role; no RLS required for that path)
create table if not exists public.queue_items (
  id uuid primary key default gen_random_uuid(),
  room_id text not null,
  position int not null,
  youtube_video_id text not null,
  title text not null,
  thumbnail_url text,
  voicemail_storage_path text,
  voicemail_duration_sec real,
  created_at timestamptz not null default now()
);

create index if not exists queue_items_room_position_idx on public.queue_items (room_id, position);

-- Storage bucket for voice memos (create in Dashboard → Storage, or:)
insert into storage.buckets (id, name, public)
  values ('voicemails', 'voicemails', true)
  on conflict (id) do nothing;

-- Allow public read for voicemails bucket (couple app; obfuscated paths)
create policy "voicemails public read" on storage.objects
  for select using (bucket_id = 'voicemails');

-- Authenticated write via service role bypasses RLS; optional policy for anon if using signed URLs later

-- MIVO Creator Analytics Schema (Privacy-Safe, Creator-Only RLS)
-- Run this SQL once in Supabase Dashboard -> SQL Editor to enable cross-device analytics sync.
-- IMPORTANT: Does NOT store viewer user_id, email, name, or IP address.

create table if not exists public.video_analytics_events (
  id uuid primary key default gen_random_uuid(),
  video_id uuid not null references public.videos(id) on delete cascade,
  event_type text not null check (event_type in (
    'impression',
    'view',
    'watch_time',
    'retention',
    'dropoff',
    'seek_forward',
    'seek_back',
    'share',
    'subscribe'
  )),
  anon_session text, -- random non-PII browser session ID for unique viewer count
  traffic_source text check (traffic_source in ('home','search','shorts','related','share','external')),
  device_type text check (device_type in ('mobile','desktop')),
  approx_country text, -- estimated region/country only, never IP
  approx_state text,
  bucket smallint check (bucket between 0 and 9), -- 10% retention bucket
  watch_seconds integer check (watch_seconds >= 0 and watch_seconds <= 3600),
  created_at timestamptz not null default now()
);

create index if not exists idx_vae_video_created
  on public.video_analytics_events (video_id, created_at desc);

alter table public.video_analytics_events enable row level security;

-- Allow anyone to record anonymous non-PII analytics events
create policy "Allow anonymous analytics insert"
  on public.video_analytics_events
  for insert
  with check (true);

-- STRICT CREATOR-ONLY READ: only the owner of the video can view its analytics
create policy "Creator can read own video analytics"
  on public.video_analytics_events
  for select
  using (
    exists (
      select 1
      from public.videos v
      where v.id = video_analytics_events.video_id
        and v.user_id = auth.uid()
    )
  );

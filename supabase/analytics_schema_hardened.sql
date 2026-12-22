-- MIVO Hardened Analytics RLS (Remove Open Browser Insert!)
-- Run this SQL once in Supabase Dashboard -> SQL Editor.
-- After running this, ONLY your server endpoint (/api/analytics using SUPABASE_SERVICE_ROLE_KEY)
-- can insert validated, rate-limited anonymous events. Direct browser inserts are blocked.

-- 1) Drop the old open insert policy
drop policy if exists "Allow anonymous analytics insert" on public.video_analytics_events;

-- 2) Ensure RLS stays enabled
alter table public.video_analytics_events enable row level security;

-- 3) Ensure strict creator-only SELECT policy exists
drop policy if exists "Creator can read own video analytics" on public.video_analytics_events;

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

-- 4) Explicitly deny anonymous/authenticated direct INSERT/UPDATE/DELETE from client
--    (With RLS enabled and NO insert/update/delete policies, client writes are rejected.
--     Only the server-side service_role key bypasses RLS after strict validation + rate limit.)

-- 5) Add helpful index for server-side rate limiting & fast creator queries
create index if not exists idx_vae_session_created
  on public.video_analytics_events (anon_session, created_at desc);

create index if not exists idx_vae_video_type_created
  on public.video_analytics_events (video_id, event_type, created_at desc);

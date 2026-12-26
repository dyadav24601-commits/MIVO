-- =====================================================================
-- MIVO: Minimal Server-Only Grants for `service_role` (Fixes /api/analytics 502)
-- =====================================================================
-- - Weakens NO `anon` or `authenticated` RLS policies or permissions.
-- - Deletes NO data, videos, or accounts.
-- - Changes NO table structure.
-- - Fixes Postgres 42501 (permission denied for table videos) hit by
--   /api/analytics (GET & POST) when using the server-only sb_secret key.
-- - Also ensures /api/delete-account can cleanly remove a deleted user's
--   own rows across existing public tables.
-- Run this once in Supabase Dashboard -> SQL Editor -> Run.
-- =====================================================================

GRANT USAGE ON SCHEMA public TO service_role;

-- Required by /api/analytics (POST & GET)
GRANT SELECT ON TABLE public.videos TO service_role;
GRANT SELECT, INSERT ON TABLE public.video_analytics_events TO service_role;

-- Optional cleanup grants used strictly by /api/delete-account (only if table exists)
DO $$
DECLARE
  t text;
  tbls text[] := ARRAY[
    'playlist_videos',
    'video_playlists',
    'community_post_likes',
    'community_posts',
    'comments',
    'likes',
    'subscriptions',
    'subscribes',
    'saved_videos',
    'feedback',
    'reports',
    'videos',
    'profiles'
  ];
BEGIN
  FOREACH t IN ARRAY tbls LOOP
    IF to_regclass('public.' || t) IS NOT NULL THEN
      EXECUTE format('GRANT SELECT, DELETE ON TABLE public.%I TO service_role', t);
    END IF;
  END LOOP;
END $$;

-- Verify grants on videos and video_analytics_events
SELECT table_name, privilege_type
FROM information_schema.role_table_grants
WHERE grantee = 'service_role'
  AND table_name IN ('videos', 'video_analytics_events', 'reports', 'profiles')
ORDER BY table_name, privilege_type;

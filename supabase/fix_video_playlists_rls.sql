-- =====================================================================
-- MIVO: Fix Permissions & RLS for public.video_playlists (+ playlist_videos)
-- =====================================================================
-- Fixes: "Playlists load error: permission denied for table video_playlists"
-- Safe & non-destructive:
-- - Deletes NO data, playlists, or videos.
-- - Grants required privileges on public schema, video_playlists,
--   playlist_videos (if present), and sequences.
-- - Enables RLS and enforces strict owner-only INSERT/UPDATE/DELETE
--   so anon users can never modify or delete anyone's playlists.
-- Run this once in Supabase Dashboard -> SQL Editor -> Run.
-- =====================================================================

-- 1) Schema & table grants
GRANT USAGE ON SCHEMA public TO anon, authenticated;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.video_playlists TO anon, authenticated;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO anon, authenticated;

-- Also grant access on public.playlist_videos if it exists
DO $$
BEGIN
  IF to_regclass('public.playlist_videos') IS NOT NULL THEN
    EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.playlist_videos TO anon, authenticated';
  END IF;
END $$;

-- 2) Enable Row Level Security on public.video_playlists
ALTER TABLE public.video_playlists ENABLE ROW LEVEL SECURITY;

-- Drop any stale or conflicting policies before recreating
DROP POLICY IF EXISTS "Anyone can read public playlists" ON public.video_playlists;
DROP POLICY IF EXISTS "Anyone can read playlists" ON public.video_playlists;
DROP POLICY IF EXISTS "Users can view own playlists" ON public.video_playlists;
DROP POLICY IF EXISTS "Users can create own playlists" ON public.video_playlists;
DROP POLICY IF EXISTS "Users can insert own playlists" ON public.video_playlists;
DROP POLICY IF EXISTS "Users can update own playlists" ON public.video_playlists;
DROP POLICY IF EXISTS "Users can delete own playlists" ON public.video_playlists;

-- SELECT policy: supports optional `is_public` column if present, otherwise allows public read
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'video_playlists'
      AND column_name = 'is_public'
  ) THEN
    EXECUTE '
      CREATE POLICY "Anyone can read public playlists"
        ON public.video_playlists FOR SELECT
        TO anon, authenticated
        USING (COALESCE(is_public, true) = true OR auth.uid() = user_id)
    ';
  ELSE
    EXECUTE '
      CREATE POLICY "Anyone can read playlists"
        ON public.video_playlists FOR SELECT
        TO anon, authenticated
        USING (true)
    ';
  END IF;
END $$;

-- Owner-only write policies (authenticated users can manage only their own playlists)
CREATE POLICY "Users can create own playlists"
  ON public.video_playlists FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can update own playlists"
  ON public.video_playlists FOR UPDATE
  TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can delete own playlists"
  ON public.video_playlists FOR DELETE
  TO authenticated
  USING (auth.uid() = user_id);

-- 3) RLS policies for public.playlist_videos (if table exists)
DO $$
BEGIN
  IF to_regclass('public.playlist_videos') IS NOT NULL THEN
    EXECUTE 'ALTER TABLE public.playlist_videos ENABLE ROW LEVEL SECURITY';

    EXECUTE 'DROP POLICY IF EXISTS "Anyone can read playlist videos" ON public.playlist_videos';
    EXECUTE 'DROP POLICY IF EXISTS "Users can add videos to own playlists" ON public.playlist_videos';
    EXECUTE 'DROP POLICY IF EXISTS "Users can remove videos from own playlists" ON public.playlist_videos';

    EXECUTE '
      CREATE POLICY "Anyone can read playlist videos"
        ON public.playlist_videos FOR SELECT
        TO anon, authenticated
        USING (
          EXISTS (
            SELECT 1 FROM public.video_playlists p
            WHERE p.id = playlist_id
          )
        )
    ';

    EXECUTE '
      CREATE POLICY "Users can add videos to own playlists"
        ON public.playlist_videos FOR INSERT
        TO authenticated
        WITH CHECK (
          EXISTS (
            SELECT 1 FROM public.video_playlists p
            WHERE p.id = playlist_id AND p.user_id = auth.uid()
          )
        )
    ';

    EXECUTE '
      CREATE POLICY "Users can remove videos from own playlists"
        ON public.playlist_videos FOR DELETE
        TO authenticated
        USING (
          EXISTS (
            SELECT 1 FROM public.video_playlists p
            WHERE p.id = playlist_id AND p.user_id = auth.uid()
          )
        )
    ';
  END IF;
END $$;

-- 4) Verify grants & RLS policies (read-only)
SELECT table_name, grantee, privilege_type
FROM information_schema.role_table_grants
WHERE table_schema = 'public'
  AND table_name IN ('video_playlists', 'playlist_videos')
  AND grantee IN ('anon', 'authenticated')
ORDER BY table_name, grantee, privilege_type;

SELECT tablename, policyname, cmd, roles, qual, with_check
FROM pg_policies
WHERE schemaname = 'public'
  AND tablename IN ('video_playlists', 'playlist_videos')
ORDER BY tablename, cmd, policyname;

-- ============================================================================
-- MIVO: Complete Consolidated Database Schema (supabase/full_schema.sql)
-- ============================================================================
-- सुरक्षित और Reference Schema:
--   - इसमें कोई DROP TABLE, DELETE, TRUNCATE या data reset नहीं है।
--   - हर table `CREATE TABLE IF NOT EXISTS` और हर policy `IF NOT EXISTS`
--     check के साथ है, इसलिए पहले से बने live डेटा को नुकसान नहीं पहुँचता।
--   - इसमें कोई असली password, API key या service-role secret नहीं है।
--   - नए Supabase प्रोजेक्ट में एक बार रन करने या पूरा schema समझने के लिए उपयोगी।
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ----------------------------------------------------------------------------
-- 1) public.profiles — यूज़र का पब्लिक नाम, यूज़रनेम, bio, फ़ोटो, बैनर, links
--    (email कभी public.profiles में नहीं रखी जाती)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  full_name text,
  username text UNIQUE,
  about text,
  avatar_url text,
  banner_url text,
  website_url text,
  social_links jsonb DEFAULT '{}'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS full_name text,
  ADD COLUMN IF NOT EXISTS about text,
  ADD COLUMN IF NOT EXISTS banner_url text,
  ADD COLUMN IF NOT EXISTS website_url text,
  ADD COLUMN IF NOT EXISTS social_links jsonb DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS updated_at timestamptz DEFAULT now();

GRANT SELECT ON public.profiles TO anon, authenticated;
GRANT INSERT, UPDATE ON public.profiles TO authenticated;
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'profiles' AND policyname = 'Public profiles are viewable') THEN
    CREATE POLICY "Public profiles are viewable" ON public.profiles FOR SELECT USING (true);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'profiles' AND policyname = 'Users insert own profile') THEN
    CREATE POLICY "Users insert own profile" ON public.profiles FOR INSERT TO authenticated WITH CHECK (auth.uid() = id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'profiles' AND policyname = 'Users update own profile') THEN
    CREATE POLICY "Users update own profile" ON public.profiles FOR UPDATE TO authenticated USING (auth.uid() = id) WITH CHECK (auth.uid() = id);
  END IF;
END $$;

-- ----------------------------------------------------------------------------
-- 2) public.videos — सभी Long Videos, Shorts और Audio Tracks
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.videos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  title text NOT NULL,
  description text,
  category text,
  channel_name text,
  is_short boolean NOT NULL DEFAULT false,
  video_url text NOT NULL,
  thumbnail_url text,
  views bigint NOT NULL DEFAULT 0,
  duration integer,
  is_premium boolean DEFAULT false,
  price_inr integer DEFAULT 0,
  allow_download boolean DEFAULT false,
  visibility text DEFAULT 'public',
  scheduled_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.videos
  ADD COLUMN IF NOT EXISTS duration integer,
  ADD COLUMN IF NOT EXISTS visibility text DEFAULT 'public',
  ADD COLUMN IF NOT EXISTS scheduled_at timestamptz,
  ADD COLUMN IF NOT EXISTS allow_download boolean DEFAULT false;

GRANT SELECT ON public.videos TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON public.videos TO authenticated;
ALTER TABLE public.videos ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'videos' AND policyname = 'Public or own videos are viewable') THEN
    CREATE POLICY "Public or own videos are viewable"
      ON public.videos FOR SELECT
      USING (visibility IS NULL OR visibility = 'public' OR user_id = auth.uid());
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'videos' AND policyname = 'Users insert own videos') THEN
    CREATE POLICY "Users insert own videos"
      ON public.videos FOR INSERT TO authenticated
      WITH CHECK (auth.uid() = user_id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'videos' AND policyname = 'Users update own videos') THEN
    CREATE POLICY "Users update own videos"
      ON public.videos FOR UPDATE TO authenticated
      USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'videos' AND policyname = 'Users delete own videos') THEN
    CREATE POLICY "Users delete own videos"
      ON public.videos FOR DELETE TO authenticated
      USING (auth.uid() = user_id);
  END IF;
END $$;

-- ----------------------------------------------------------------------------
-- 3) public.likes — Video Likes (value = 1) / Dislikes (value = -1)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.likes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  video_id uuid NOT NULL REFERENCES public.videos(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  value smallint NOT NULL CHECK (value IN (1, -1)),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_likes_video_user_unique
  ON public.likes (video_id, user_id);

GRANT SELECT ON public.likes TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON public.likes TO authenticated;
ALTER TABLE public.likes ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'likes' AND policyname = 'Likes are viewable') THEN
    CREATE POLICY "Likes are viewable" ON public.likes FOR SELECT USING (true);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'likes' AND policyname = 'Users insert own likes') THEN
    CREATE POLICY "Users insert own likes" ON public.likes FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'likes' AND policyname = 'Users update own likes') THEN
    CREATE POLICY "Users update own likes" ON public.likes FOR UPDATE TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'likes' AND policyname = 'Users delete own likes') THEN
    CREATE POLICY "Users delete own likes" ON public.likes FOR DELETE TO authenticated USING (auth.uid() = user_id);
  END IF;
END $$;

-- ----------------------------------------------------------------------------
-- 4) public.comments — Video Comments
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.comments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  video_id uuid NOT NULL REFERENCES public.videos(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  content text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT ON public.comments TO anon, authenticated;
GRANT INSERT, DELETE ON public.comments TO authenticated;
ALTER TABLE public.comments ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'comments' AND policyname = 'Comments are viewable') THEN
    CREATE POLICY "Comments are viewable" ON public.comments FOR SELECT USING (true);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'comments' AND policyname = 'Users insert own comments') THEN
    CREATE POLICY "Users insert own comments" ON public.comments FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'comments' AND policyname = 'Users delete own comments') THEN
    CREATE POLICY "Users delete own comments" ON public.comments FOR DELETE TO authenticated USING (auth.uid() = user_id);
  END IF;
END $$;

-- ----------------------------------------------------------------------------
-- 5) public.subscriptions — चैनल Subscriptions और Bell notification mode
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.subscriptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  channel_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  notify_mode text NOT NULL DEFAULT 'personalized' CHECK (notify_mode IN ('all', 'personalized', 'none')),
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.subscriptions
  ADD COLUMN IF NOT EXISTS notify_mode text NOT NULL DEFAULT 'personalized';

CREATE UNIQUE INDEX IF NOT EXISTS idx_subscriptions_user_channel_unique
  ON public.subscriptions (user_id, channel_id);

GRANT SELECT ON public.subscriptions TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON public.subscriptions TO authenticated;
ALTER TABLE public.subscriptions ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'subscriptions' AND policyname = 'Subscriptions are viewable') THEN
    CREATE POLICY "Subscriptions are viewable" ON public.subscriptions FOR SELECT USING (true);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'subscriptions' AND policyname = 'Users insert own subscriptions') THEN
    CREATE POLICY "Users insert own subscriptions" ON public.subscriptions FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'subscriptions' AND policyname = 'Users update own subscriptions') THEN
    CREATE POLICY "Users update own subscriptions" ON public.subscriptions FOR UPDATE TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'subscriptions' AND policyname = 'Users delete own subscriptions') THEN
    CREATE POLICY "Users delete own subscriptions" ON public.subscriptions FOR DELETE TO authenticated USING (auth.uid() = user_id);
  END IF;
END $$;

-- ----------------------------------------------------------------------------
-- 6) public.video_playlists & public.playlist_videos — यूज़र Playlists
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.video_playlists (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name text NOT NULL,
  is_public boolean DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.playlist_videos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  playlist_id uuid NOT NULL REFERENCES public.video_playlists(id) ON DELETE CASCADE,
  video_id uuid NOT NULL REFERENCES public.videos(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (playlist_id, video_id)
);

GRANT SELECT ON public.video_playlists, public.playlist_videos TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON public.video_playlists, public.playlist_videos TO authenticated;
ALTER TABLE public.video_playlists ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.playlist_videos ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'video_playlists' AND policyname = 'Anyone can read public playlists') THEN
    CREATE POLICY "Anyone can read public playlists" ON public.video_playlists FOR SELECT TO anon, authenticated USING (COALESCE(is_public, true) = true OR auth.uid() = user_id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'video_playlists' AND policyname = 'Users can create own playlists') THEN
    CREATE POLICY "Users can create own playlists" ON public.video_playlists FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'video_playlists' AND policyname = 'Users can update own playlists') THEN
    CREATE POLICY "Users can update own playlists" ON public.video_playlists FOR UPDATE TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'video_playlists' AND policyname = 'Users can delete own playlists') THEN
    CREATE POLICY "Users can delete own playlists" ON public.video_playlists FOR DELETE TO authenticated USING (auth.uid() = user_id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'playlist_videos' AND policyname = 'Anyone can read playlist videos') THEN
    CREATE POLICY "Anyone can read playlist videos" ON public.playlist_videos FOR SELECT TO anon, authenticated USING (EXISTS (SELECT 1 FROM public.video_playlists p WHERE p.id = playlist_id));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'playlist_videos' AND policyname = 'Users can add videos to own playlists') THEN
    CREATE POLICY "Users can add videos to own playlists" ON public.playlist_videos FOR INSERT TO authenticated WITH CHECK (EXISTS (SELECT 1 FROM public.video_playlists p WHERE p.id = playlist_id AND p.user_id = auth.uid()));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'playlist_videos' AND policyname = 'Users can remove videos from own playlists') THEN
    CREATE POLICY "Users can remove videos from own playlists" ON public.playlist_videos FOR DELETE TO authenticated USING (EXISTS (SELECT 1 FROM public.video_playlists p WHERE p.id = playlist_id AND p.user_id = auth.uid()));
  END IF;
END $$;

-- ----------------------------------------------------------------------------
-- 7) public.community_posts & public.community_post_likes — Community Posts
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.community_posts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  content text NOT NULL DEFAULT '',
  image_url text,
  likes_count integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.community_post_likes (
  post_id uuid NOT NULL REFERENCES public.community_posts(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (post_id, user_id)
);

GRANT SELECT ON public.community_posts TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON public.community_posts TO authenticated;
GRANT SELECT, INSERT, DELETE ON public.community_post_likes TO authenticated;
ALTER TABLE public.community_posts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.community_post_likes ENABLE ROW LEVEL SECURITY;

-- ----------------------------------------------------------------------------
-- 8) public.notifications & public.push_subscriptions — In-app / Push Alerts
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  recipient_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  actor_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  type text NOT NULL CHECK (type IN ('subscribe', 'new_video', 'comment', 'system')),
  title text NOT NULL,
  body text NOT NULL DEFAULT '',
  video_id uuid REFERENCES public.videos(id) ON DELETE CASCADE,
  channel_id uuid REFERENCES auth.users(id) ON DELETE CASCADE,
  is_read boolean NOT NULL DEFAULT false,
  read_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_notifications_recipient_created
  ON public.notifications (recipient_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.push_subscriptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  endpoint text NOT NULL UNIQUE,
  p256dh text NOT NULL,
  auth text NOT NULL,
  user_agent text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.push_subscriptions ENABLE ROW LEVEL SECURITY;

-- ----------------------------------------------------------------------------
-- 9) public.video_view_dedup — 30-minute duplicate view guard (internal only)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.video_view_dedup (
  video_id uuid NOT NULL REFERENCES public.videos(id) ON DELETE CASCADE,
  viewer_hash text NOT NULL,
  last_viewed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (video_id, viewer_hash)
);

ALTER TABLE public.video_view_dedup ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.video_view_dedup FROM PUBLIC, anon, authenticated;

-- ----------------------------------------------------------------------------
-- 10) public.video_analytics_events — Creator Analytics (Creator-Only READ)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.video_analytics_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  video_id uuid NOT NULL REFERENCES public.videos(id) ON DELETE CASCADE,
  event_type text NOT NULL CHECK (event_type IN (
    'impression', 'view', 'watch_time', 'retention',
    'dropoff', 'seek_forward', 'seek_back', 'share', 'subscribe'
  )),
  anon_session text,
  traffic_source text CHECK (traffic_source IN ('home', 'search', 'shorts', 'related', 'share', 'external')),
  device_type text CHECK (device_type IN ('mobile', 'desktop')),
  approx_country text,
  approx_state text,
  bucket smallint CHECK (bucket BETWEEN 0 AND 9),
  watch_seconds integer CHECK (watch_seconds >= 0 AND watch_seconds <= 3600),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_vae_video_created
  ON public.video_analytics_events (video_id, created_at DESC);

ALTER TABLE public.video_analytics_events ENABLE ROW LEVEL SECURITY;

-- ----------------------------------------------------------------------------
-- 11) public.reports — Video Reports (insert-only from app; admin reads in Dashboard)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reporter_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  video_id uuid NOT NULL REFERENCES public.videos(id) ON DELETE CASCADE,
  reason text NOT NULL CHECK (reason IN ('spam', 'inappropriate', 'harassment', 'copyright', 'other')),
  note text CHECK (note IS NULL OR char_length(note) <= 1000),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'reviewing', 'resolved', 'dismissed')),
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.reports ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.reports FROM PUBLIC, anon, authenticated;
GRANT INSERT ON TABLE public.reports TO authenticated;

-- ----------------------------------------------------------------------------
-- 12) public.app_visits — Owner Analytics unique daily visits (IST)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.app_visits (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  visitor_key text NOT NULL CHECK (char_length(visitor_key) BETWEEN 8 AND 128),
  visit_date date NOT NULL DEFAULT (timezone('Asia/Kolkata', now()))::date,
  page_path text DEFAULT '/',
  user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (visitor_key, visit_date)
);

ALTER TABLE public.app_visits ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.app_visits FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.app_visits TO authenticated;

-- ----------------------------------------------------------------------------
-- 13) Storage Buckets (`avatars` for profile photos/banners, `videos` for thumbnails/audio)
-- ----------------------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public)
VALUES ('avatars', 'avatars', true)
ON CONFLICT (id) DO NOTHING;

INSERT INTO storage.buckets (id, name, public)
VALUES ('videos', 'videos', true)
ON CONFLICT (id) DO NOTHING;

-- ----------------------------------------------------------------------------
-- 14) Helper RPCs & Triggers (full bodies live in dedicated files)
--     - supabase/fix_profiles_and_duration.sql  -> handle_new_user() + on_auth_user_created trigger
--     - supabase/notifications_offline_counts.sql -> get_unread_notification_count, mark_all_notifications_read,
--                                                    notify_on_subscribe, notify_on_new_video,
--                                                    record_video_view, get_channel_sub_counts, get_video_exact_counts
--     - supabase/owner_analytics_dashboard.sql  -> record_app_visit, get_owner_dashboard_stats
--     - supabase/phase1_rls_and_privacy.sql     -> increment_views, get_channel_sub_count, sync_community_post_likes_count
--     - supabase/fix_service_role_grants.sql    -> service_role grants for /api/analytics and /api/delete-account
-- ----------------------------------------------------------------------------

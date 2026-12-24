-- ============================================================================
-- MIVO Phase 1: RLS Hardening, Privacy & View Dedup SQL (v2 — DRAFT FOR REVIEW)
-- ============================================================================
-- ⚠️ अभी कुछ भी अपने आप नहीं चलाया गया है। इसे पढ़कर मंज़ूरी मिलने पर ही
--    Supabase Dashboard -> SQL Editor में चलाएँ।
-- ✅ यह SQL किसी existing table को DROP नहीं करता और कोई पुराना डेटा नहीं मिटाता।
-- ✅ पूरी तरह idempotent है: इसे दोबारा चलाने पर भी कोई error नहीं आएगा।
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 0) increment_views: server-side दोहराव सीमा (30 मिनट) + search_path + visibility
--    raw IP कभी store नहीं होता (केवल md5 hash); existing (vid uuid) signature वही रहता है।
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.video_view_dedup (
  video_id uuid NOT NULL REFERENCES public.videos(id) ON DELETE CASCADE,
  viewer_hash text NOT NULL,
  last_viewed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (video_id, viewer_hash)
);

CREATE INDEX IF NOT EXISTS idx_video_view_dedup_last_viewed
  ON public.video_view_dedup (last_viewed_at);

ALTER TABLE public.video_view_dedup ENABLE ROW LEVEL SECURITY;

-- कोई client सीधे इस dedup table को पढ़ या लिख नहीं सकता (केवल RPC function उपयोग करेगा)
DROP POLICY IF EXISTS "No direct access to view dedup" ON public.video_view_dedup;
CREATE POLICY "No direct access to view dedup"
  ON public.video_view_dedup
  FOR ALL TO anon, authenticated
  USING (false)
  WITH CHECK (false);

REVOKE ALL ON TABLE public.video_view_dedup FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.increment_views(vid uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_headers jsonb;
  v_ip text;
  v_ua text;
  v_viewer_key text;
  v_viewer_hash text;
  v_can_view boolean;
  v_counted integer := 0;
BEGIN
  -- 1) केवल public (या NULL visibility) या मालिक के वीडियो पर ही view गिना जाए
  SELECT EXISTS (
    SELECT 1
    FROM public.videos v
    WHERE v.id = vid
      AND (
        v.visibility IS NULL
        OR v.visibility = 'public'
        OR v.user_id = auth.uid()
      )
  ) INTO v_can_view;

  IF NOT v_can_view THEN
    RETURN;
  END IF;

  -- 2) Server-side viewer fingerprint (raw IP कभी DB में सेव नहीं होता)
  IF auth.uid() IS NOT NULL THEN
    v_viewer_key := 'u:' || auth.uid()::text;
  ELSE
    BEGIN
      v_headers := NULLIF(current_setting('request.headers', true), '')::jsonb;
    EXCEPTION WHEN OTHERS THEN
      v_headers := '{}'::jsonb;
    END;
    v_ip := COALESCE(split_part(v_headers->>'x-forwarded-for', ',', 1), '');
    v_ua := COALESCE(v_headers->>'user-agent', '');
    v_viewer_key := 'a:' || trim(v_ip) || '|' || left(v_ua, 120);
  END IF;

  v_viewer_hash := md5(v_viewer_key);

  -- 3) 30 मिनट के भीतर एक ही दर्शक का दोबारा view न बढ़े
  INSERT INTO public.video_view_dedup (video_id, viewer_hash, last_viewed_at)
  VALUES (vid, v_viewer_hash, now())
  ON CONFLICT (video_id, viewer_hash) DO UPDATE
    SET last_viewed_at = now()
    WHERE public.video_view_dedup.last_viewed_at < now() - interval '30 minutes';

  GET DIAGNOSTICS v_counted = ROW_COUNT;

  IF v_counted > 0 THEN
    UPDATE public.videos
    SET views = COALESCE(views, 0) + 1
    WHERE id = vid;
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.increment_views(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.increment_views(uuid) TO anon, authenticated;

-- ----------------------------------------------------------------------------
-- 1) subscriptions: पूरी प्राइवेसी (केवल अपनी subscriptions पढ़ें/बदलें)
--    चैनल पर कुल गिनती केवल सुरक्षित get_channel_sub_count RPC से मिलेगी।
-- ----------------------------------------------------------------------------
ALTER TABLE public.subscriptions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Subscriptions are viewable" ON public.subscriptions;
DROP POLICY IF EXISTS "own subs" ON public.subscriptions;
DROP POLICY IF EXISTS "Users read own subscriptions" ON public.subscriptions;
DROP POLICY IF EXISTS "Users can insert own subscriptions" ON public.subscriptions;
DROP POLICY IF EXISTS "Users insert own subscriptions" ON public.subscriptions;
DROP POLICY IF EXISTS "Users can update own subscriptions" ON public.subscriptions;
DROP POLICY IF EXISTS "Users update own subscriptions" ON public.subscriptions;
DROP POLICY IF EXISTS "Users can delete own subscriptions" ON public.subscriptions;
DROP POLICY IF EXISTS "Users delete own subscriptions" ON public.subscriptions;

CREATE POLICY "Users read own subscriptions"
  ON public.subscriptions FOR SELECT TO authenticated
  USING (auth.uid() = user_id);

CREATE POLICY "Users insert own subscriptions"
  ON public.subscriptions FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users update own subscriptions"
  ON public.subscriptions FOR UPDATE TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users delete own subscriptions"
  ON public.subscriptions FOR DELETE TO authenticated
  USING (auth.uid() = user_id);

REVOKE SELECT ON public.subscriptions FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.subscriptions TO authenticated;

CREATE OR REPLACE FUNCTION public.get_channel_sub_count(target_channel_id uuid)
RETURNS bigint
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COUNT(*)::bigint
  FROM public.subscriptions
  WHERE channel_id = target_channel_id;
$$;

REVOKE ALL ON FUNCTION public.get_channel_sub_count(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_channel_sub_count(uuid) TO anon, authenticated;

-- ----------------------------------------------------------------------------
-- 2) subscribes: पुरानी table पर भी प्राइवेसी (पुराना डेटा सुरक्षित रहेगा)
-- ----------------------------------------------------------------------------
ALTER TABLE public.subscribes ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Subscribes are public" ON public.subscribes;
DROP POLICY IF EXISTS "Users read own subscribes" ON public.subscribes;
DROP POLICY IF EXISTS "Users subscribe as themselves" ON public.subscribes;
DROP POLICY IF EXISTS "Users insert own subscribes" ON public.subscribes;
DROP POLICY IF EXISTS "Users unsubscribe themselves" ON public.subscribes;
DROP POLICY IF EXISTS "Users delete own subscribes" ON public.subscribes;

CREATE POLICY "Users read own subscribes"
  ON public.subscribes FOR SELECT TO authenticated
  USING (auth.uid() = subscriber_id);

CREATE POLICY "Users insert own subscribes"
  ON public.subscribes FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = subscriber_id);

CREATE POLICY "Users delete own subscribes"
  ON public.subscribes FOR DELETE TO authenticated
  USING (auth.uid() = subscriber_id);

REVOKE SELECT ON public.subscribes FROM anon;

-- ----------------------------------------------------------------------------
-- 3) community_posts + अलग community_post_likes table (हर user का 1 like)
-- ----------------------------------------------------------------------------
ALTER TABLE public.community_posts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Authenticated users can update post likes" ON public.community_posts;
DROP POLICY IF EXISTS "Community posts are viewable by everyone" ON public.community_posts;
DROP POLICY IF EXISTS "Public can view community posts" ON public.community_posts;
DROP POLICY IF EXISTS "Users can create own community posts" ON public.community_posts;
DROP POLICY IF EXISTS "Authenticated users can create own posts" ON public.community_posts;
DROP POLICY IF EXISTS "Owners create own community posts" ON public.community_posts;
DROP POLICY IF EXISTS "Owners can update own posts" ON public.community_posts;
DROP POLICY IF EXISTS "Owners update own community posts" ON public.community_posts;
DROP POLICY IF EXISTS "Users can delete own community posts" ON public.community_posts;
DROP POLICY IF EXISTS "Owners can delete own posts" ON public.community_posts;
DROP POLICY IF EXISTS "Owners delete own community posts" ON public.community_posts;

CREATE POLICY "Public can view community posts"
  ON public.community_posts FOR SELECT
  USING (true);

CREATE POLICY "Owners create own community posts"
  ON public.community_posts FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Owners update own community posts"
  ON public.community_posts FOR UPDATE TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Owners delete own community posts"
  ON public.community_posts FOR DELETE TO authenticated
  USING (auth.uid() = user_id);

-- हर user का प्रति post केवल 1 like (composite PRIMARY KEY)
CREATE TABLE IF NOT EXISTS public.community_post_likes (
  post_id uuid NOT NULL REFERENCES public.community_posts(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (post_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_cpl_user_id
  ON public.community_post_likes (user_id);

ALTER TABLE public.community_post_likes ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users read own community post likes" ON public.community_post_likes;
DROP POLICY IF EXISTS "Users insert own community post likes" ON public.community_post_likes;
DROP POLICY IF EXISTS "Users delete own community post likes" ON public.community_post_likes;

CREATE POLICY "Users read own community post likes"
  ON public.community_post_likes FOR SELECT TO authenticated
  USING (auth.uid() = user_id);

CREATE POLICY "Users insert own community post likes"
  ON public.community_post_likes FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users delete own community post likes"
  ON public.community_post_likes FOR DELETE TO authenticated
  USING (auth.uid() = user_id);

GRANT SELECT, INSERT, DELETE ON public.community_post_likes TO authenticated;

-- Trigger: community_post_likes बदलते ही community_posts.likes_count सुरक्षित रूप से update होगा
-- (ताकि किसी user को community_posts पर UPDATE की ज़रूरत न पड़े)
CREATE OR REPLACE FUNCTION public.sync_community_post_likes_count()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    UPDATE public.community_posts
    SET likes_count = COALESCE(likes_count, 0) + 1
    WHERE id = NEW.post_id;
    RETURN NEW;
  ELSIF TG_OP = 'DELETE' THEN
    UPDATE public.community_posts
    SET likes_count = GREATEST(0, COALESCE(likes_count, 0) - 1)
    WHERE id = OLD.post_id;
    RETURN OLD;
  END IF;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_community_post_likes_count ON public.community_post_likes;
CREATE TRIGGER trg_sync_community_post_likes_count
  AFTER INSERT OR DELETE ON public.community_post_likes
  FOR EACH ROW
  EXECUTE FUNCTION public.sync_community_post_likes_count();

-- ----------------------------------------------------------------------------
-- 4) videos: visibility लागू करना (private वीडियो बाहर न दिखें; NULL = public)
-- ----------------------------------------------------------------------------
ALTER TABLE public.videos ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Videos are public" ON public.videos;
DROP POLICY IF EXISTS "read videos" ON public.videos;
DROP POLICY IF EXISTS "Public or own videos are viewable" ON public.videos;
DROP POLICY IF EXISTS "Users upload own videos" ON public.videos;
DROP POLICY IF EXISTS "Users insert own videos" ON public.videos;
DROP POLICY IF EXISTS "Users edit own videos" ON public.videos;
DROP POLICY IF EXISTS "Users update own videos" ON public.videos;
DROP POLICY IF EXISTS "Users delete own videos" ON public.videos;

CREATE POLICY "Public or own videos are viewable"
  ON public.videos FOR SELECT
  USING (
    visibility IS NULL
    OR visibility = 'public'
    OR auth.uid() = user_id
  );

CREATE POLICY "Users insert own videos"
  ON public.videos FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users update own videos"
  ON public.videos FOR UPDATE TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users delete own videos"
  ON public.videos FOR DELETE TO authenticated
  USING (auth.uid() = user_id);

-- ----------------------------------------------------------------------------
-- 5) profiles, likes, comments: duplicate policies हटाकर सख़्त WITH CHECK लगाना
-- ----------------------------------------------------------------------------
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Profiles are public" ON public.profiles;
DROP POLICY IF EXISTS "Public profiles are viewable" ON public.profiles;
DROP POLICY IF EXISTS "Users insert own profile" ON public.profiles;
DROP POLICY IF EXISTS "Users can insert own profile" ON public.profiles;
DROP POLICY IF EXISTS "Users update own profile" ON public.profiles;
DROP POLICY IF EXISTS "Users can update own profile" ON public.profiles;

CREATE POLICY "Public profiles are viewable"
  ON public.profiles FOR SELECT
  USING (true);

CREATE POLICY "Users insert own profile"
  ON public.profiles FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = id);

CREATE POLICY "Users update own profile"
  ON public.profiles FOR UPDATE TO authenticated
  USING (auth.uid() = id)
  WITH CHECK (auth.uid() = id);

ALTER TABLE public.likes ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Likes are public" ON public.likes;
DROP POLICY IF EXISTS "read likes" ON public.likes;
DROP POLICY IF EXISTS "Likes are viewable" ON public.likes;
DROP POLICY IF EXISTS "Users like as themselves" ON public.likes;
DROP POLICY IF EXISTS "insert own likes" ON public.likes;
DROP POLICY IF EXISTS "Users insert own likes" ON public.likes;
DROP POLICY IF EXISTS "update own likes" ON public.likes;
DROP POLICY IF EXISTS "Users update own likes" ON public.likes;
DROP POLICY IF EXISTS "Users remove own like" ON public.likes;
DROP POLICY IF EXISTS "delete own likes" ON public.likes;
DROP POLICY IF EXISTS "Users delete own likes" ON public.likes;

CREATE POLICY "Likes are viewable"
  ON public.likes FOR SELECT
  USING (true);

CREATE POLICY "Users insert own likes"
  ON public.likes FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users update own likes"
  ON public.likes FOR UPDATE TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users delete own likes"
  ON public.likes FOR DELETE TO authenticated
  USING (auth.uid() = user_id);

ALTER TABLE public.comments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Comments are public" ON public.comments;
DROP POLICY IF EXISTS "read comments" ON public.comments;
DROP POLICY IF EXISTS "Comments are viewable" ON public.comments;
DROP POLICY IF EXISTS "Users comment as themselves" ON public.comments;
DROP POLICY IF EXISTS "add comment" ON public.comments;
DROP POLICY IF EXISTS "Users insert own comments" ON public.comments;
DROP POLICY IF EXISTS "Users delete own comment" ON public.comments;
DROP POLICY IF EXISTS "Users delete own comments" ON public.comments;

CREATE POLICY "Comments are viewable"
  ON public.comments FOR SELECT
  USING (true);

CREATE POLICY "Users insert own comments"
  ON public.comments FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users delete own comments"
  ON public.comments FOR DELETE TO authenticated
  USING (auth.uid() = user_id);

-- ----------------------------------------------------------------------------
-- 6) storage.objects: कोई किसी दूसरे की files LIST न कर सके!
--    नोट: public buckets (videos, thumbnails, avatars) के direct public URLs
--    (/storage/v1/object/public/...) बिना broad SELECT policy के भी चलते रहते हैं।
--    इसलिए SELECT/INSERT/UPDATE/DELETE केवल मालिक के अपने folder (${uid}/...) तक सीमित हैं।
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "Anyone can view videos" ON storage.objects;
DROP POLICY IF EXISTS "Public can view videos and thumbnails" ON storage.objects;
DROP POLICY IF EXISTS "Logged in users upload" ON storage.objects;
DROP POLICY IF EXISTS "Users select own videos and thumbnails" ON storage.objects;
DROP POLICY IF EXISTS "Users upload own videos and thumbnails" ON storage.objects;
DROP POLICY IF EXISTS "Users update own videos and thumbnails" ON storage.objects;
DROP POLICY IF EXISTS "Users delete own videos and thumbnails" ON storage.objects;

DROP POLICY IF EXISTS "Avatar images are publicly viewable" ON storage.objects;
DROP POLICY IF EXISTS "Users select own avatar" ON storage.objects;
DROP POLICY IF EXISTS "Users can upload own avatar" ON storage.objects;
DROP POLICY IF EXISTS "Users can update own avatar" ON storage.objects;
DROP POLICY IF EXISTS "Users can delete own avatar" ON storage.objects;

-- videos & thumbnails: केवल अपने folder की files list/upload/update/delete करें
CREATE POLICY "Users select own videos and thumbnails"
  ON storage.objects FOR SELECT TO authenticated
  USING (
    bucket_id IN ('videos', 'thumbnails')
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

CREATE POLICY "Users upload own videos and thumbnails"
  ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id IN ('videos', 'thumbnails')
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

CREATE POLICY "Users update own videos and thumbnails"
  ON storage.objects FOR UPDATE TO authenticated
  USING (
    bucket_id IN ('videos', 'thumbnails')
    AND (storage.foldername(name))[1] = auth.uid()::text
  )
  WITH CHECK (
    bucket_id IN ('videos', 'thumbnails')
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

CREATE POLICY "Users delete own videos and thumbnails"
  ON storage.objects FOR DELETE TO authenticated
  USING (
    bucket_id IN ('videos', 'thumbnails')
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

-- avatars: केवल अपने folder की files list/upload/update/delete करें
CREATE POLICY "Users select own avatar"
  ON storage.objects FOR SELECT TO authenticated
  USING (
    bucket_id = 'avatars'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

CREATE POLICY "Users can upload own avatar"
  ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'avatars'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

CREATE POLICY "Users can update own avatar"
  ON storage.objects FOR UPDATE TO authenticated
  USING (
    bucket_id = 'avatars'
    AND (storage.foldername(name))[1] = auth.uid()::text
  )
  WITH CHECK (
    bucket_id = 'avatars'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

CREATE POLICY "Users can delete own avatar"
  ON storage.objects FOR DELETE TO authenticated
  USING (
    bucket_id = 'avatars'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

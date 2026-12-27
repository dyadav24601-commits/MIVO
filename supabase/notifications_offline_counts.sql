-- ============================================================================
-- MIVO: Subscription Notifications, Push Subscriptions & Accurate Atomic Counts
-- ============================================================================
-- Safe & additive:
--   - Deletes NO existing tables, videos, users, comments, likes, or subscriptions.
--   - Fully idempotent: safe to run more than once in Supabase SQL Editor.
--   - Zero fake counts or dummy notifications.
--   - Strict RLS: users can only read/update/delete their own notifications and
--     push endpoints; notifications are inserted ONLY by SECURITY DEFINER triggers.
-- Run once in Supabase Dashboard -> SQL Editor -> Run.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1) Ensure `subscriptions.notify_mode` column exists (matches Bell UI)
-- ----------------------------------------------------------------------------
ALTER TABLE public.subscriptions
  ADD COLUMN IF NOT EXISTS notify_mode text NOT NULL DEFAULT 'personalized';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.subscriptions'::regclass
      AND conname = 'subscriptions_notify_mode_check'
  ) THEN
    ALTER TABLE public.subscriptions
      ADD CONSTRAINT subscriptions_notify_mode_check
      CHECK (notify_mode IN ('all', 'personalized', 'none'));
  END IF;
END $$;

-- Ensure composite uniqueness prevents duplicate subscriptions atomically
CREATE UNIQUE INDEX IF NOT EXISTS idx_subscriptions_user_channel_unique
  ON public.subscriptions (user_id, channel_id);

-- Ensure composite uniqueness prevents duplicate likes/dislikes atomically
CREATE UNIQUE INDEX IF NOT EXISTS idx_likes_video_user_unique
  ON public.likes (video_id, user_id);

-- ----------------------------------------------------------------------------
-- 2) `public.notifications` — real persistent in-app notification storage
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

CREATE INDEX IF NOT EXISTS idx_notifications_recipient_unread
  ON public.notifications (recipient_id, is_read)
  WHERE is_read = false;

-- Prevent duplicate subscribe alerts if a user unsubscribes & re-subscribes repeatedly in 24h
CREATE UNIQUE INDEX IF NOT EXISTS idx_notifications_subscribe_dedup
  ON public.notifications (recipient_id, actor_id, type)
  WHERE type = 'subscribe' AND is_read = false;

-- Prevent duplicate new-video alerts per recipient + video
CREATE UNIQUE INDEX IF NOT EXISTS idx_notifications_new_video_dedup
  ON public.notifications (recipient_id, video_id, type)
  WHERE type = 'new_video' AND video_id IS NOT NULL;

ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users read own notifications" ON public.notifications;
DROP POLICY IF EXISTS "Users update own notifications" ON public.notifications;
DROP POLICY IF EXISTS "Users delete own notifications" ON public.notifications;

CREATE POLICY "Users read own notifications"
  ON public.notifications FOR SELECT TO authenticated
  USING (auth.uid() = recipient_id);

CREATE POLICY "Users update own notifications"
  ON public.notifications FOR UPDATE TO authenticated
  USING (auth.uid() = recipient_id)
  WITH CHECK (auth.uid() = recipient_id);

CREATE POLICY "Users delete own notifications"
  ON public.notifications FOR DELETE TO authenticated
  USING (auth.uid() = recipient_id);

REVOKE ALL ON TABLE public.notifications FROM PUBLIC, anon, authenticated;
GRANT SELECT, DELETE ON TABLE public.notifications TO authenticated;
-- Clients can only mark notifications read/unread (cannot spoof title/body/recipient/type)
GRANT UPDATE (is_read, read_at) ON TABLE public.notifications TO authenticated;

-- Helper RPCs for clean read/unread & exact unread count
CREATE OR REPLACE FUNCTION public.get_unread_notification_count()
RETURNS bigint
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT CASE
    WHEN auth.uid() IS NULL THEN 0::bigint
    ELSE (
      SELECT COUNT(*)::bigint
      FROM public.notifications
      WHERE recipient_id = auth.uid()
        AND is_read = false
    )
  END;
$$;

REVOKE ALL ON FUNCTION public.get_unread_notification_count() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_unread_notification_count() TO authenticated;

CREATE OR REPLACE FUNCTION public.mark_all_notifications_read()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_updated integer := 0;
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN 0;
  END IF;

  UPDATE public.notifications
  SET is_read = true, read_at = COALESCE(read_at, now())
  WHERE recipient_id = auth.uid()
    AND is_read = false;

  GET DIAGNOSTICS v_updated = ROW_COUNT;
  RETURN v_updated;
END;
$$;

REVOKE ALL ON FUNCTION public.mark_all_notifications_read() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mark_all_notifications_read() TO authenticated;

-- Enable Realtime on notifications, videos, likes, and comments (idempotent)
DO $$
DECLARE
  tbl text;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    FOREACH tbl IN ARRAY ARRAY['notifications', 'videos', 'likes', 'comments']
    LOOP
      IF EXISTS (
        SELECT 1 FROM information_schema.tables
        WHERE table_schema = 'public' AND table_name = tbl
      ) AND NOT EXISTS (
        SELECT 1 FROM pg_publication_tables
        WHERE pubname = 'supabase_realtime'
          AND schemaname = 'public'
          AND tablename = tbl
      ) THEN
        EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', tbl);
      END IF;
    END LOOP;
  END IF;
END $$;

-- ----------------------------------------------------------------------------
-- 3) Automatic Database Triggers for Real Notifications
-- ----------------------------------------------------------------------------

-- 3a) When User A subscribes to Channel B -> notify Channel B owner
CREATE OR REPLACE FUNCTION public.notify_on_subscribe()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor_name text;
BEGIN
  IF NEW.user_id IS NULL OR NEW.channel_id IS NULL OR NEW.user_id = NEW.channel_id THEN
    RETURN NEW;
  END IF;

  SELECT COALESCE(NULLIF(trim(p.full_name), ''), NULLIF(trim(p.username), ''), 'Someone')
  INTO v_actor_name
  FROM public.profiles p
  WHERE p.id = NEW.user_id;

  IF v_actor_name IS NULL OR v_actor_name = '' THEN
    v_actor_name := 'Someone';
  END IF;

  INSERT INTO public.notifications (
    recipient_id, actor_id, type, title, body, channel_id, is_read
  )
  VALUES (
    NEW.channel_id,
    NEW.user_id,
    'subscribe',
    v_actor_name || ' subscribed to your channel',
    'You have a new subscriber on MIVO.',
    NEW.user_id,
    false
  )
  ON CONFLICT (recipient_id, actor_id, type)
  WHERE type = 'subscribe' AND is_read = false
  DO NOTHING;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_notify_on_subscribe ON public.subscriptions;
CREATE TRIGGER trg_notify_on_subscribe
  AFTER INSERT ON public.subscriptions
  FOR EACH ROW
  EXECUTE FUNCTION public.notify_on_subscribe();

-- 3b) When Creator uploads a new public video/Short -> notify subscribers
--     Respects subscribers' bell mode (`notify_mode <> 'none'`).
CREATE OR REPLACE FUNCTION public.notify_on_new_video()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_creator_name text;
  v_kind text;
  v_safe_title text;
  v_is_future boolean;
BEGIN
  IF NEW.user_id IS NULL THEN
    RETURN NEW;
  END IF;

  -- Do not notify subscribers for private/unlisted videos
  IF NEW.visibility IS NOT NULL AND NEW.visibility <> 'public' THEN
    RETURN NEW;
  END IF;

  -- Do not notify immediately for future scheduled videos
  v_is_future := (NEW.scheduled_at IS NOT NULL AND NEW.scheduled_at > now());
  IF v_is_future THEN
    RETURN NEW;
  END IF;

  SELECT COALESCE(NULLIF(trim(p.full_name), ''), NULLIF(trim(p.username), ''), 'A creator')
  INTO v_creator_name
  FROM public.profiles p
  WHERE p.id = NEW.user_id;

  IF v_creator_name IS NULL OR v_creator_name = '' THEN
    v_creator_name := 'A creator';
  END IF;

  v_kind := CASE WHEN COALESCE(NEW.is_short, false) THEN 'Short' ELSE 'video' END;
  v_safe_title := left(COALESCE(NULLIF(trim(NEW.title), ''), 'Untitled ' || v_kind), 120);

  INSERT INTO public.notifications (
    recipient_id, actor_id, type, title, body, video_id, channel_id, is_read
  )
  SELECT
    s.user_id,
    NEW.user_id,
    'new_video',
    v_creator_name || ' uploaded a new ' || v_kind,
    v_safe_title,
    NEW.id,
    NEW.user_id,
    false
  FROM public.subscriptions s
  WHERE s.channel_id = NEW.user_id
    AND s.user_id <> NEW.user_id
    AND COALESCE(s.notify_mode, 'personalized') <> 'none'
  ON CONFLICT (recipient_id, video_id, type)
  WHERE type = 'new_video' AND video_id IS NOT NULL
  DO NOTHING;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_notify_on_new_video ON public.videos;
CREATE TRIGGER trg_notify_on_new_video
  AFTER INSERT ON public.videos
  FOR EACH ROW
  EXECUTE FUNCTION public.notify_on_new_video();

-- ----------------------------------------------------------------------------
-- 4) `public.push_subscriptions` — Web Push endpoints (used only when VAPID is configured)
-- ----------------------------------------------------------------------------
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

CREATE INDEX IF NOT EXISTS idx_push_subscriptions_user_id
  ON public.push_subscriptions (user_id);

ALTER TABLE public.push_subscriptions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users manage own push subscriptions" ON public.push_subscriptions;
CREATE POLICY "Users manage own push subscriptions"
  ON public.push_subscriptions FOR ALL TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

REVOKE ALL ON TABLE public.push_subscriptions FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.push_subscriptions TO authenticated;

-- ----------------------------------------------------------------------------
-- 5) Accurate Atomic View Count RPC (`record_video_view`) + keeping `increment_views`
--    Returns exact JSON `{ views, counted }` so the frontend NEVER inflates counts
--    when the 30-minute server-side deduplication window skips an increment.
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

DROP POLICY IF EXISTS "No direct access to view dedup" ON public.video_view_dedup;
CREATE POLICY "No direct access to view dedup"
  ON public.video_view_dedup FOR ALL TO anon, authenticated
  USING (false)
  WITH CHECK (false);

REVOKE ALL ON TABLE public.video_view_dedup FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.record_video_view(
  vid uuid,
  client_viewer_key text DEFAULT NULL
)
RETURNS jsonb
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
  v_views bigint := 0;
BEGIN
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
    RETURN jsonb_build_object('views', 0, 'counted', false);
  END IF;

  IF auth.uid() IS NOT NULL THEN
    v_viewer_key := 'u:' || auth.uid()::text;
  ELSIF client_viewer_key IS NOT NULL AND char_length(trim(client_viewer_key)) >= 8 THEN
    v_viewer_key := 'c:' || left(trim(client_viewer_key), 128);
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

  INSERT INTO public.video_view_dedup (video_id, viewer_hash, last_viewed_at)
  VALUES (vid, v_viewer_hash, now())
  ON CONFLICT (video_id, viewer_hash) DO UPDATE
    SET last_viewed_at = now()
    WHERE public.video_view_dedup.last_viewed_at < now() - interval '30 minutes';

  GET DIAGNOSTICS v_counted = ROW_COUNT;

  IF v_counted > 0 THEN
    UPDATE public.videos
    SET views = GREATEST(0, COALESCE(views, 0) + 1)
    WHERE id = vid
    RETURNING GREATEST(0, COALESCE(views, 0))::bigint INTO v_views;
  ELSE
    SELECT GREATEST(0, COALESCE(views, 0))::bigint
    INTO v_views
    FROM public.videos
    WHERE id = vid;
  END IF;

  RETURN jsonb_build_object(
    'views', COALESCE(v_views, 0),
    'counted', (v_counted > 0)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.record_video_view(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.record_video_view(uuid, text) TO anon, authenticated;

-- Exact batch subscriber counts RPC for Subscriptions list & cards (privacy-safe: counts only)
CREATE OR REPLACE FUNCTION public.get_channel_sub_counts(channel_ids uuid[])
RETURNS TABLE(channel_id uuid, sub_count bigint)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT u.cid AS channel_id, COALESCE(COUNT(s.user_id), 0)::bigint AS sub_count
  FROM unnest(COALESCE(channel_ids, ARRAY[]::uuid[])) AS u(cid)
  LEFT JOIN public.subscriptions s ON s.channel_id = u.cid
  GROUP BY u.cid;
$$;

REVOKE ALL ON FUNCTION public.get_channel_sub_counts(uuid[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_channel_sub_counts(uuid[]) TO anon, authenticated;

-- Accurate atomic video stats RPC (exact likes, dislikes, comments, views, sub count)
CREATE OR REPLACE FUNCTION public.get_video_exact_counts(vid uuid)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT CASE
    WHEN EXISTS (
      SELECT 1 FROM public.videos v
      WHERE v.id = vid
        AND (v.visibility IS NULL OR v.visibility = 'public' OR v.user_id = auth.uid())
    ) THEN jsonb_build_object(
      'views', COALESCE((SELECT v.views::bigint FROM public.videos v WHERE v.id = vid), 0),
      'likes', COALESCE((SELECT COUNT(*)::bigint FROM public.likes l WHERE l.video_id = vid AND l.value = 1), 0),
      'dislikes', COALESCE((SELECT COUNT(*)::bigint FROM public.likes l WHERE l.video_id = vid AND l.value = -1), 0),
      'comments', COALESCE((SELECT COUNT(*)::bigint FROM public.comments c WHERE c.video_id = vid), 0),
      'subscribers', COALESCE((
        SELECT COUNT(*)::bigint
        FROM public.subscriptions s
        WHERE s.channel_id = (SELECT v.user_id FROM public.videos v WHERE v.id = vid)
      ), 0)
    )
    ELSE jsonb_build_object('views', 0, 'likes', 0, 'dislikes', 0, 'comments', 0, 'subscribers', 0)
  END;
$$;

REVOKE ALL ON FUNCTION public.get_video_exact_counts(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_video_exact_counts(uuid) TO anon, authenticated;

-- ----------------------------------------------------------------------------
-- 6) Read-only Schema & Security Verification Queries
-- ----------------------------------------------------------------------------
SELECT table_name, column_name, data_type
FROM information_schema.columns
WHERE table_schema = 'public'
  AND table_name IN ('notifications', 'push_subscriptions', 'subscriptions', 'videos', 'likes', 'comments')
ORDER BY table_name, ordinal_position;

SELECT tablename, policyname, cmd, roles
FROM pg_policies
WHERE schemaname = 'public'
  AND tablename IN ('notifications', 'push_subscriptions', 'subscriptions', 'videos', 'likes', 'comments', 'video_view_dedup')
ORDER BY tablename, cmd, policyname;

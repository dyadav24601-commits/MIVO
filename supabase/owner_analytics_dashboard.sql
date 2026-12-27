-- =====================================================================
-- MIVO: Private Owner Analytics Dashboard (Strict Owner-Only Security)
-- =====================================================================
-- Run once in Supabase Dashboard -> SQL Editor -> Run.
-- Safe & additive: deletes NO existing rows or tables.
-- Only `dyadav24601@gmail.com` can read visit logs or call dashboard stats.
-- Guests & signed-in users can record 1 unique anonymous visit per day (IST).
-- =====================================================================

-- 1) Anonymous daily unique app visits table
CREATE TABLE IF NOT EXISTS public.app_visits (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  visitor_key text NOT NULL CHECK (char_length(visitor_key) BETWEEN 8 AND 128),
  visit_date date NOT NULL DEFAULT (timezone('Asia/Kolkata', now()))::date,
  page_path text DEFAULT '/',
  user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (visitor_key, visit_date)
);

CREATE INDEX IF NOT EXISTS app_visits_visit_date_idx ON public.app_visits (visit_date DESC);

-- 2) Strict RLS: NO public reads or direct writes by regular users
ALTER TABLE public.app_visits ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Owner can read app visits" ON public.app_visits;
CREATE POLICY "Owner can read app visits"
  ON public.app_visits FOR SELECT TO authenticated
  USING (
    auth.uid() IS NOT NULL
    AND lower(coalesce(auth.jwt() ->> 'email', '')) = 'dyadav24601@gmail.com'
  );

REVOKE ALL ON TABLE public.app_visits FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.app_visits TO authenticated;

-- 3) Public-callable write-only RPC to record 1 unique visit per visitor per IST day
--    Never exposes any data; duplicate visits for the same visitor_key + date are ignored.
CREATE OR REPLACE FUNCTION public.record_app_visit(
  p_visitor_key text,
  p_page_path text DEFAULT '/'
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_clean_key text := left(trim(coalesce(p_visitor_key, '')), 128);
  v_clean_path text := left(coalesce(nullif(trim(p_page_path), ''), '/'), 200);
  v_today date := (timezone('Asia/Kolkata', now()))::date;
BEGIN
  IF char_length(v_clean_key) < 8 THEN
    RETURN;
  END IF;

  INSERT INTO public.app_visits (visitor_key, visit_date, page_path, user_id)
  VALUES (v_clean_key, v_today, v_clean_path, auth.uid())
  ON CONFLICT (visitor_key, visit_date) DO NOTHING;
END;
$$;

REVOKE ALL ON FUNCTION public.record_app_visit(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.record_app_visit(text, text) TO anon, authenticated;

-- 4) Strict Owner-Only Analytics RPC (reads exact stats from app_visits, auth.users,
--    public.videos, public.profiles, public.likes, and public.comments)
CREATE OR REPLACE FUNCTION public.get_owner_dashboard_stats()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_email text := lower(coalesce(auth.jwt() ->> 'email', ''));
  v_today date := (timezone('Asia/Kolkata', now()))::date;
  v_result jsonb;
BEGIN
  IF auth.uid() IS NULL OR v_email <> 'dyadav24601@gmail.com' THEN
    RAISE EXCEPTION 'Forbidden: owner access only' USING ERRCODE = '42501';
  END IF;

  SELECT jsonb_build_object(
    'generated_at', now(),
    'today_date', v_today,
    'visits', (
      SELECT jsonb_build_object(
        'total_visitors', coalesce(count(*), 0),
        'today_visitors', coalesce(count(*) FILTER (WHERE visit_date = v_today), 0),
        'last_7_days', coalesce(count(*) FILTER (WHERE visit_date >= v_today - 6), 0),
        'daily_series', coalesce((
          SELECT jsonb_agg(
            jsonb_build_object(
              'date', d::date,
              'count', coalesce(v.cnt, 0)
            )
            ORDER BY d::date ASC
          )
          FROM generate_series(v_today - 6, v_today, interval '1 day') AS d
          LEFT JOIN (
            SELECT visit_date, count(*)::int AS cnt
            FROM public.app_visits
            WHERE visit_date >= v_today - 6
            GROUP BY visit_date
          ) v ON v.visit_date = d::date
        ), '[]'::jsonb)
      )
      FROM public.app_visits
    ),
    'users', (
      SELECT jsonb_build_object(
        'total_registered', coalesce(count(*), 0)
      )
      FROM auth.users
    ),
    'content', (
      SELECT jsonb_build_object(
        'total_videos', coalesce(count(*), 0),
        'long_videos', coalesce(count(*) FILTER (WHERE NOT coalesce(is_short, false)), 0),
        'shorts_count', coalesce(count(*) FILTER (WHERE coalesce(is_short, false)), 0)
      )
      FROM public.videos
    ),
    'engagement', jsonb_build_object(
      'total_views', coalesce((SELECT sum(coalesce(views, 0)) FROM public.videos), 0),
      'total_likes', coalesce((SELECT count(*) FROM public.likes), 0),
      'total_comments', coalesce((SELECT count(*) FROM public.comments), 0)
    ),
    'creators', jsonb_build_object(
      'total_creators', coalesce((SELECT count(DISTINCT user_id) FROM public.videos WHERE user_id IS NOT NULL), 0),
      'list', coalesce((
        SELECT jsonb_agg(creator_row ORDER BY (creator_row ->> 'total_views')::bigint DESC, (creator_row ->> 'total_uploads')::int DESC)
        FROM (
          SELECT jsonb_build_object(
            'user_id', c.user_id,
            'name', coalesce(nullif(trim(p.full_name), ''), nullif(trim(p.username), ''), 'MIVO Creator'),
            'handle', CASE
              WHEN nullif(trim(p.username), '') IS NOT NULL THEN '@' || ltrim(trim(p.username), '@')
              ELSE '@' || left(replace(c.user_id::text, '-', ''), 10)
            END,
            'avatar_url', nullif(trim(p.avatar_url), ''),
            'total_uploads', c.total_uploads,
            'long_count', c.long_count,
            'shorts_count', c.shorts_count,
            'total_views', c.total_views,
            'last_upload_at', c.last_upload_at
          ) AS creator_row
          FROM (
            SELECT
              user_id,
              count(*)::int AS total_uploads,
              count(*) FILTER (WHERE NOT coalesce(is_short, false))::int AS long_count,
              count(*) FILTER (WHERE coalesce(is_short, false))::int AS shorts_count,
              coalesce(sum(coalesce(views, 0)), 0)::bigint AS total_views,
              max(created_at) AS last_upload_at
            FROM public.videos
            WHERE user_id IS NOT NULL
            GROUP BY user_id
          ) c
          LEFT JOIN public.profiles p ON p.id = c.user_id
        ) sub
      ), '[]'::jsonb)
    )
  )
  INTO v_result;

  RETURN v_result;
END;
$$;

REVOKE ALL ON FUNCTION public.get_owner_dashboard_stats() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_owner_dashboard_stats() TO authenticated;

-- 5) Quick read-only verification
SELECT tablename, policyname, cmd, roles
FROM pg_policies
WHERE schemaname = 'public' AND tablename = 'app_visits';

-- =====================================================================
-- MIVO: Video Reports Table + Strict RLS (Safe & Additive)
-- =====================================================================
-- - Deletes NO existing data.
-- - Logged-in users can ONLY insert reports as themselves (auth.uid() = reporter_id).
-- - NO user (anon or authenticated) can read, edit, or delete reports from the app.
-- - You (admin) view and manage all reports privately in:
--   Supabase Dashboard -> Table Editor -> reports
--   (or SQL Editor: SELECT * FROM public.reports ORDER BY created_at DESC;)
-- Run this once in Supabase Dashboard -> SQL Editor -> Run.
-- =====================================================================

CREATE TABLE IF NOT EXISTS public.reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reporter_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  video_id uuid NOT NULL REFERENCES public.videos(id) ON DELETE CASCADE,
  reason text NOT NULL CHECK (reason IN ('spam', 'inappropriate', 'harassment', 'copyright', 'other')),
  note text CHECK (note IS NULL OR char_length(note) <= 1000),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'reviewing', 'resolved', 'dismissed')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_reports_status_created
  ON public.reports (status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_reports_video_id
  ON public.reports (video_id);

-- Strict RLS: insert-only for logged-in users as themselves; zero public/user read
ALTER TABLE public.reports ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.reports FROM PUBLIC, anon, authenticated;
GRANT INSERT ON TABLE public.reports TO authenticated;

DROP POLICY IF EXISTS "Users can submit own reports" ON public.reports;
CREATE POLICY "Users can submit own reports"
  ON public.reports FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = reporter_id);

-- Refresh PostgREST schema cache so the Report button works immediately
NOTIFY pgrst, 'reload schema';

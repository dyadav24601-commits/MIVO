-- =====================================================================
-- MIVO: Safe Owner-Only Video & Storage DELETE RLS Fix (No Data Deleted)
-- =====================================================================
-- Run once in Supabase Dashboard -> SQL Editor -> Run.
-- Ensures ONLY the owner of a video (auth.uid() = user_id) can delete
-- their own row in `public.videos` and their own files inside
-- `${auth.uid()}/...` in `videos` and `thumbnails` Storage buckets.
-- =====================================================================

-- 1) Ensure authenticated users have DELETE grant and strict owner policy on public.videos
GRANT DELETE ON TABLE public.videos TO authenticated;
ALTER TABLE public.videos ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users delete own videos" ON public.videos;
DROP POLICY IF EXISTS "Delete own videos" ON public.videos;
CREATE POLICY "Users delete own videos"
  ON public.videos FOR DELETE TO authenticated
  USING (auth.uid() = user_id);

-- 2) Ensure owners can delete their own files in `videos` & `thumbnails` storage buckets
DROP POLICY IF EXISTS "Users delete own videos and thumbnails" ON storage.objects;
CREATE POLICY "Users delete own videos and thumbnails"
  ON storage.objects FOR DELETE TO authenticated
  USING (
    bucket_id IN ('videos', 'thumbnails')
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

-- 3) Verify policies (read-only)
SELECT tablename, policyname, cmd, roles, qual
FROM pg_policies
WHERE (schemaname = 'public' AND tablename = 'videos' AND cmd = 'DELETE')
   OR (schemaname = 'storage' AND tablename = 'objects' AND cmd = 'DELETE');

-- 4) Verify foreign keys referencing public.videos (check ON DELETE action: 'c' = CASCADE, 'a' = NO ACTION)
SELECT
  conrelid::regclass AS referencing_table,
  conname AS constraint_name,
  confdeltype AS on_delete_action
FROM pg_constraint
WHERE contype = 'f'
  AND confrelid = 'public.videos'::regclass
ORDER BY conrelid::regclass::text;

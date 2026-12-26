-- =====================================================================
-- MIVO: Safe Server-Side Storage Bucket Limits (No Files Deleted!)
-- =====================================================================
-- - Deletes NO existing files or videos.
-- - Existing .mp4 files in `videos` continue to play normally.
--   (Supabase `file_size_limit` and `allowed_mime_types` apply to NEW uploads only.)
-- - Blocks oversized or non-image uploads even if someone bypasses the UI.
-- Run this once in Supabase Dashboard -> SQL Editor -> Run.
-- =====================================================================

-- 1) `videos` bucket: allow only images (thumbnails, post images, feedback screenshots) up to 5 MB
--    New videos are YouTube-link only, so blocking new video/* uploads protects free-tier quota.
UPDATE storage.buckets
SET
  file_size_limit = 5242880, -- 5 MB
  allowed_mime_types = ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/gif']
WHERE id = 'videos';

-- 2) `avatars` bucket: allow only images (avatars up to 5 MB, banners up to 6 MB)
UPDATE storage.buckets
SET
  file_size_limit = 6291456, -- 6 MB
  allowed_mime_types = ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/gif']
WHERE id = 'avatars';

-- 3) `thumbnails` bucket (only updated if it exists): images up to 5 MB
UPDATE storage.buckets
SET
  file_size_limit = 5242880, -- 5 MB
  allowed_mime_types = ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/gif']
WHERE id = 'thumbnails';

-- Verify updated limits
SELECT id, public, file_size_limit, allowed_mime_types
FROM storage.buckets
ORDER BY id;

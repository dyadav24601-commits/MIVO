-- =====================================================================
-- MIVO: Allow MP3 / Audio Uploads in `videos` Storage Bucket
-- =====================================================================
-- Safe & additive:
-- - Deletes NO existing files or videos.
-- - Keeps existing image types (thumbnails, avatars, post images).
-- - Adds audio MIME types (MP3, M4A, AAC, WAV, OGG, WebM, FLAC) so
--   creators can upload background-playable audio tracks up to 20 MB.
-- Run this once in Supabase Dashboard -> SQL Editor -> Run.
-- =====================================================================

UPDATE storage.buckets
SET
  file_size_limit = 20971520, -- 20 MB
  allowed_mime_types = ARRAY[
    'image/jpeg',
    'image/png',
    'image/webp',
    'image/gif',
    'audio/mpeg',
    'audio/mp3',
    'audio/mp4',
    'audio/x-m4a',
    'audio/m4a',
    'audio/aac',
    'audio/wav',
    'audio/x-wav',
    'audio/ogg',
    'audio/opus',
    'audio/webm',
    'audio/flac'
  ]
WHERE id = 'videos';

-- Verify updated bucket settings
SELECT id, public, file_size_limit, allowed_mime_types
FROM storage.buckets
WHERE id = 'videos';

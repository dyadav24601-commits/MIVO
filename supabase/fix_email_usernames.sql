-- =====================================================================
-- MIVO: Replace 3 Legacy Email-Derived Usernames with user_<uuid>
-- =====================================================================
-- - Deletes NO data, NO videos, NO accounts.
-- - Keeps `full_name`, `avatar_url`, `banner_url`, `bio`, and `about` 100% UNCHANGED.
-- - Updates ONLY `username` for these exact 3 existing accounts to:
--     'user_' || replace(id::text, '-', '')
-- - Review the preview SELECT first, then run in Supabase Dashboard -> SQL Editor.
-- =====================================================================

-- 1) Preview BEFORE change
SELECT
  id,
  username AS old_username,
  'user_' || replace(id::text, '-', '') AS new_username,
  full_name
FROM public.profiles
WHERE id IN (
  '5748824c-2d05-405d-b0ca-203783188585',
  '42a1036a-6f99-4d36-b8cf-f38512bc1345',
  'e51076e3-df8d-4773-bba1-bba8a8222c79'
)
ORDER BY created_at ASC;

-- 2) Apply safe update (only touches username + updated_at on those 3 exact IDs)
UPDATE public.profiles
SET
  username = 'user_' || replace(id::text, '-', ''),
  updated_at = now()
WHERE id IN (
  '5748824c-2d05-405d-b0ca-203783188585',
  '42a1036a-6f99-4d36-b8cf-f38512bc1345',
  'e51076e3-df8d-4773-bba1-bba8a8222c79'
)
AND username IS DISTINCT FROM ('user_' || replace(id::text, '-', ''));

-- 3) Verify AFTER change
SELECT
  id,
  username,
  full_name,
  updated_at
FROM public.profiles
WHERE id IN (
  '5748824c-2d05-405d-b0ca-203783188585',
  '42a1036a-6f99-4d36-b8cf-f38512bc1345',
  'e51076e3-df8d-4773-bba1-bba8a8222c79'
)
ORDER BY created_at ASC;

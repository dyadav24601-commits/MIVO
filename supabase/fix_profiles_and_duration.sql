-- =====================================================================
-- MIVO Database Fix: Video Durations + Public Profiles (Safe & Additive)
-- =====================================================================
-- - Deletes NO data.
-- - Does NOT copy or expose any user's email address in public tables.
-- - Does NOT overwrite any existing non-empty username, full_name, or avatar_url.
-- - Uses 'user_' || replace(id::text, '-', '') (37 chars, lowercase [a-z0-9_])
--   for new or empty usernames (never derived from email).
-- - Check your live username constraints in Supabase first if you added any
--   custom CHECK constraint (e.g. length <= 30).
-- Run this once in Supabase Dashboard -> SQL Editor -> Run.
-- =====================================================================

-- 0) (Read-only) Inspect existing constraints & nullability on profiles.username
SELECT
  c.column_name,
  c.data_type,
  c.is_nullable,
  c.character_maximum_length
FROM information_schema.columns c
WHERE c.table_schema = 'public'
  AND c.table_name = 'profiles'
  AND c.column_name = 'username';

SELECT
  con.conname AS constraint_name,
  pg_get_constraintdef(con.oid) AS constraint_definition
FROM pg_constraint con
JOIN pg_class rel ON rel.oid = con.conrelid
JOIN pg_namespace nsp ON nsp.oid = rel.relnamespace
WHERE nsp.nspname = 'public'
  AND rel.relname = 'profiles';

-- 1) Add duration column (seconds) to public.videos
ALTER TABLE public.videos
  ADD COLUMN IF NOT EXISTS duration integer;

-- 2) Ensure public.profiles has full_name, about, updated_at
--    (keeps existing username, bio, avatar_url, banner_url, website_url, social_links untouched)
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS full_name text,
  ADD COLUMN IF NOT EXISTS about text,
  ADD COLUMN IF NOT EXISTS updated_at timestamptz DEFAULT now();

-- 3) Backfill missing profiles & missing username / Google name / photo for OLD accounts
--    - STRICTLY preserves any existing non-empty username, full_name, or avatar_url!
--    - NEVER derives username from email (uses 'user_' || replace(id::text, '-', ''))!
--    - NEVER copies email into public.profiles!
INSERT INTO public.profiles (id, username, full_name, avatar_url, updated_at)
SELECT
  u.id,
  'user_' || replace(u.id::text, '-', ''),
  NULLIF(TRIM(COALESCE(u.raw_user_meta_data->>'full_name', u.raw_user_meta_data->>'name', '')), ''),
  NULLIF(TRIM(COALESCE(u.raw_user_meta_data->>'avatar_url', u.raw_user_meta_data->>'picture', '')), ''),
  now()
FROM auth.users u
ON CONFLICT (id) DO UPDATE SET
  username = COALESCE(
    NULLIF(TRIM(public.profiles.username), ''),
    EXCLUDED.username
  ),
  full_name = COALESCE(
    NULLIF(TRIM(public.profiles.full_name), ''),
    EXCLUDED.full_name
  ),
  avatar_url = COALESCE(
    NULLIF(TRIM(public.profiles.avatar_url), ''),
    EXCLUDED.avatar_url
  ),
  updated_at = now()
WHERE
  NULLIF(TRIM(public.profiles.username), '') IS NULL
  OR (NULLIF(TRIM(public.profiles.full_name), '') IS NULL AND EXCLUDED.full_name IS NOT NULL)
  OR (NULLIF(TRIM(public.profiles.avatar_url), '') IS NULL AND EXCLUDED.avatar_url IS NOT NULL);

-- 4) Auto-create/backfill profile on future Google / Email signups
--    - Always sets username to 'user_' || replace(NEW.id::text, '-', '') when missing/empty
--    - Never derives username from email, never stores email publicly
--    - Never overwrites existing non-empty username, full_name, or avatar_url
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.profiles (id, username, full_name, avatar_url, updated_at)
  VALUES (
    NEW.id,
    'user_' || replace(NEW.id::text, '-', ''),
    NULLIF(TRIM(COALESCE(NEW.raw_user_meta_data->>'full_name', NEW.raw_user_meta_data->>'name', '')), ''),
    NULLIF(TRIM(COALESCE(NEW.raw_user_meta_data->>'avatar_url', NEW.raw_user_meta_data->>'picture', '')), ''),
    now()
  )
  ON CONFLICT (id) DO UPDATE SET
    username = COALESCE(NULLIF(TRIM(public.profiles.username), ''), EXCLUDED.username),
    full_name = COALESCE(NULLIF(TRIM(public.profiles.full_name), ''), EXCLUDED.full_name),
    avatar_url = COALESCE(NULLIF(TRIM(public.profiles.avatar_url), ''), EXCLUDED.avatar_url),
    updated_at = now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_new_user();

-- 5) Ensure public read & own-row write policies on public.profiles
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public profiles are viewable" ON public.profiles;
CREATE POLICY "Public profiles are viewable"
  ON public.profiles FOR SELECT
  USING (true);

DROP POLICY IF EXISTS "Users can insert own profile" ON public.profiles;
CREATE POLICY "Users can insert own profile"
  ON public.profiles FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = id);

DROP POLICY IF EXISTS "Users can update own profile" ON public.profiles;
CREATE POLICY "Users can update own profile"
  ON public.profiles FOR UPDATE TO authenticated
  USING (auth.uid() = id)
  WITH CHECK (auth.uid() = id);

-- 6) Backfill exact durations (seconds) for existing YouTube videos
--    (Only fills missing durations; never modifies existing positive values!)
UPDATE public.videos SET duration = 2554 WHERE (duration IS NULL OR duration = 0) AND video_url LIKE '%YJ6MBae2ODE%';
UPDATE public.videos SET duration = 1118 WHERE (duration IS NULL OR duration = 0) AND video_url LIKE '%4XgUxzUPInE%';
UPDATE public.videos SET duration = 75   WHERE (duration IS NULL OR duration = 0) AND video_url LIKE '%CES-KD2NRVo%';
UPDATE public.videos SET duration = 1736 WHERE (duration IS NULL OR duration = 0) AND video_url LIKE '%tVor3m595Oo%';
UPDATE public.videos SET duration = 927  WHERE (duration IS NULL OR duration = 0) AND video_url LIKE '%4mRhCIxVL3s%';
UPDATE public.videos SET duration = 21   WHERE (duration IS NULL OR duration = 0) AND video_url LIKE '%yZCcf7wG_S4%';
UPDATE public.videos SET duration = 41   WHERE (duration IS NULL OR duration = 0) AND video_url LIKE '%LtNZC4Z6HA8%';
UPDATE public.videos SET duration = 31   WHERE (duration IS NULL OR duration = 0) AND video_url LIKE '%915_5dY8ePM%';

-- 7) Refresh PostgREST schema cache so new columns work immediately
NOTIFY pgrst, 'reload schema';

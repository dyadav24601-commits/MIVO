-- Optional non-destructive migration to persist video duration (in seconds)
-- Run in Supabase SQL Editor. Does NOT modify or delete any existing data.

ALTER TABLE public.videos
  ADD COLUMN IF NOT EXISTS duration integer;

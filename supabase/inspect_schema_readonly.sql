-- MIVO Phase 1: STRICTLY READ-ONLY Database Inspection SQL
-- यह SQL सिर्फ़ पढ़ता (SELECT) है — कोई डेटा, table या policy नहीं बदलता।
-- इसे Supabase Dashboard -> SQL Editor में चलाएँ और परिणाम यहाँ पेस्ट कर दें।

-- 1) Public schema की सभी असली tables और RLS चालू है या नहीं
SELECT
  c.relname AS table_name,
  c.relrowsecurity AS rls_enabled,
  c.relforcerowsecurity AS rls_forced,
  c.reltuples::bigint AS approx_rows
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public'
  AND c.relkind = 'r'
ORDER BY c.relname;

-- 2) सभी मौजूदा RLS policies (public और storage schema)
SELECT
  schemaname,
  tablename,
  policyname,
  permissive,
  roles,
  cmd,
  qual,
  with_check
FROM pg_policies
WHERE schemaname IN ('public', 'storage')
ORDER BY schemaname, tablename, policyname;

-- 3) Storage buckets की सूची
SELECT
  id,
  name,
  public,
  file_size_limit,
  allowed_mime_types
FROM storage.buckets
ORDER BY name;

-- 4) Public tables के columns
SELECT
  table_name,
  column_name,
  data_type,
  is_nullable
FROM information_schema.columns
WHERE table_schema = 'public'
ORDER BY table_name, ordinal_position;

-- 5) Public schema के मौजूद functions / RPCs (जैसे increment_views आदि)
SELECT
  p.proname AS function_name,
  pg_get_function_identity_arguments(p.oid) AS args,
  p.prosecdef AS security_definer
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
ORDER BY p.proname;

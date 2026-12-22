-- MIVO Complete Profile, Banner, Subscriptions & Community Posts SQL Fix
-- Safe & idempotent: does NOT delete or overwrite any existing tables or user data.
-- Run this once in Supabase Dashboard -> SQL Editor.

-- 1) Extend public.profiles with banner_url, website_url, and social_links
alter table public.profiles
  add column if not exists banner_url text,
  add column if not exists website_url text,
  add column if not exists social_links jsonb default '{}'::jsonb;

grant select on public.profiles to anon, authenticated;
grant insert, update on public.profiles to authenticated;

alter table public.profiles enable row level security;

drop policy if exists "Public profiles are viewable" on public.profiles;
create policy "Public profiles are viewable"
  on public.profiles
  for select
  using (true);

drop policy if exists "Users can insert own profile" on public.profiles;
create policy "Users can insert own profile"
  on public.profiles
  for insert
  to authenticated
  with check (auth.uid() = id);

drop policy if exists "Users can update own profile" on public.profiles;
create policy "Users can update own profile"
  on public.profiles
  for update
  to authenticated
  using (auth.uid() = id)
  with check (auth.uid() = id);

-- 2) Ensure avatars storage bucket supports BOTH profile photos and banners
--    (Stored under <user_id>/avatar-... and <user_id>/banner-...)
insert into storage.buckets (id, name, public)
values ('avatars', 'avatars', true)
on conflict (id) do nothing;

drop policy if exists "Avatar images are publicly viewable" on storage.objects;
create policy "Avatar images are publicly viewable"
  on storage.objects
  for select
  using (bucket_id = 'avatars');

drop policy if exists "Users can upload own avatar" on storage.objects;
create policy "Users can upload own avatar"
  on storage.objects
  for insert
  to authenticated
  with check (
    bucket_id = 'avatars'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "Users can update own avatar" on storage.objects;
create policy "Users can update own avatar"
  on storage.objects
  for update
  to authenticated
  using (
    bucket_id = 'avatars'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "Users can delete own avatar" on storage.objects;
create policy "Users can delete own avatar"
  on storage.objects
  for delete
  to authenticated
  using (
    bucket_id = 'avatars'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

-- 3) Fix "permission denied for table community_posts" + secure RLS policies
create table if not exists public.community_posts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  content text not null default '',
  image_url text,
  likes_count integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.community_posts
  add column if not exists updated_at timestamptz not null default now();

grant select on public.community_posts to anon, authenticated;
grant insert, update, delete on public.community_posts to authenticated;

alter table public.community_posts enable row level security;

drop policy if exists "Public can view community posts" on public.community_posts;
create policy "Public can view community posts"
  on public.community_posts
  for select
  using (true);

drop policy if exists "Authenticated users can create own posts" on public.community_posts;
create policy "Authenticated users can create own posts"
  on public.community_posts
  for insert
  to authenticated
  with check (auth.uid() = user_id);

drop policy if exists "Owners can update own posts" on public.community_posts;
create policy "Owners can update own posts"
  on public.community_posts
  for update
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "Owners can delete own posts" on public.community_posts;
create policy "Owners can delete own posts"
  on public.community_posts
  for delete
  to authenticated
  using (auth.uid() = user_id);

-- 4) Ensure public.subscriptions permissions & RLS (prevents duplicate/permission issues)
grant select on public.subscriptions to anon, authenticated;
grant insert, update, delete on public.subscriptions to authenticated;

alter table public.subscriptions enable row level security;

drop policy if exists "Subscriptions are viewable" on public.subscriptions;
create policy "Subscriptions are viewable"
  on public.subscriptions
  for select
  using (true);

drop policy if exists "Users can insert own subscriptions" on public.subscriptions;
create policy "Users can insert own subscriptions"
  on public.subscriptions
  for insert
  to authenticated
  with check (auth.uid() = user_id);

drop policy if exists "Users can update own subscriptions" on public.subscriptions;
create policy "Users can update own subscriptions"
  on public.subscriptions
  for update
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "Users can delete own subscriptions" on public.subscriptions;
create policy "Users can delete own subscriptions"
  on public.subscriptions
  for delete
  to authenticated
  using (auth.uid() = user_id);

-- 5) Ensure creator analytics table has SELECT grant for authenticated role (creator-only RLS applies)
grant select on public.video_analytics_events to authenticated;

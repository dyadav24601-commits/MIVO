# Project memory

## Product intent & audience

- App name: **MIVO** — YouTube-style video sharing app (Vite + React), Hindi-speaking user; target parity with YouTube core features: browse, upload, like/comment, subscribe, playlists, reports, downloads, Shorts, Live, Series.
- Users communicate in Hindi; keep responses in Hindi.

## Brand personality & voice

- Simple, friendly Hindi explanations, short bullets, practical fix-plan style.

## Visual design & UX direction

- Existing dark & purple color theme is user-confirmed and locked — never change colors; only layout/navigation may be adjusted when asked.
- App shell layout (user-specified):
  - Top header: MIVO logo left; right side has compact search icon (opens search below) + notification bell (opens notification panel). No wide search box; no Logout in header.
  - Category pills row under header, horizontally scrollable: `＋` (upload), All, Trending, News, Entertainment, Music, Live, Comedy, Sports, Tech, Gaming. Trending sorts by views.
  - Bottom bar (mobile): exactly 4 icon-only items — Home, Shorts, `+` (create), profile avatar — no text labels to avoid clipping.
- Logout/Login live inside the "You" profile tab.
- Existing features: upload form with "Allow Download" toggle, report modal, local watch history, playlist UI; Live/Series still placeholders.

## Decisions, constraints & rationale

- Backend: Postgres-style BaaS (Supabase-like) with RLS and storage buckets; database currently empty, so app errors on missing `videos` table.
- Missing backend pieces: tables `videos`, `likes`, `comments`, `subscriptions`, `video_playlists`, `playlist_videos`, `reports`; RPC `increment_views`; storage bucket "videos"; column `allow_download`.
- Cleanup pending: duplicate `style.css` (root + `src`), unused file in `src/src/` creating a second client connection.
- Agreed fix priority: (1) tables + RLS + views RPC, (2) storage bucket, (3) allow_download, (4) reports, (5) dead files, (6) later: channel pages, upload metadata, DB-backed watch history, better search, Live/Series.
- Earlier scan-only constraint has been lifted — code edits were made and approved (typecheck + build verified).

## Open questions & assumptions

- Assumed public storage bucket named "videos".
- Watch history is localStorage-only; migration to DB for cross-device sync planned but not done.
- Authentication status/plans unclear (needed for channel identity, subscriptions, real Logout).
- Search currently title-only; final scope (descriptions, channel names) unconfirmed.
- Live and Series features requested but scope undefined.
- User has not yet confirmed starting backend step 1 (tables/RLS/storage).
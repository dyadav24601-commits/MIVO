# Project memory

## Product intent & audience

- YouTube-की-तरह video sharing app (Vite + React), Hindi-speaking user; goal is parity with core YouTube features: browse, upload, like/comment, subscribe, playlists, reports, downloads.
- Users communicate in Hindi; keep responses in Hindi.

## Brand personality & voice

- Simple, friendly Hindi explanations with short bullets; practical fix-plan style guidance.

## Visual design & UX direction

- No explicit design system confirmed yet; project has duplicate stylesheet files (root + `src`) indicating unconsolidated styling.
- Existing UI patterns observed: upload form with "Allow Download" toggle, report modal, watch history (local-only), playlist UI, placeholder messaging for unbuilt features (Live, Series).

## Decisions, constraints & rationale

- Backend appears to be a Postgres-style BaaS (Supabase-like) with RLS policies and storage buckets; database currently empty.
- Known missing backend pieces: tables `videos`, `likes`, `comments`, `subscriptions`, `video_playlists`, `playlist_videos`, `reports`; RPC `increment_views`; storage bucket "videos"; column `allow_download` on videos.
- Code cleanup identified: unused file in `src/src/` creating a separate client connection; duplicate `style.css`.
- Fix priority agreed: (1) create all tables + RLS + views RPC, (2) storage bucket, (3) allow_download, (4) reports table, (5) remove dead files, (6) later: channel pages, upload metadata (description/thumbnail/channel name), DB-backed watch history, better search, Live/Series.
- User explicitly requested no code edits yet — scan/plan only.

## Open questions & assumptions

- Assumed public video storage bucket named "videos".
- Assumed watch history is localStorage-only; needs migration to DB for cross-device sync.
- Unknown whether authentication exists or is planned (channel identity, subscriptions depend on it).
- Search scope limited to video titles currently; intended final scope (descriptions, channel names) unconfirmed.
- Live streaming and Series are requested features — scope/planning not yet defined.
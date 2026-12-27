# MIVO Background Audio Playback — Web/PWA Capabilities & Native Android Guide

## What Works Right Now in MIVO (Web / PWA / Chrome Android)
No paid API or secret key is needed:

- **MP3 / Audio File Upload & Playback** (`Audio (MP3)` tab in Upload modal; plays via native HTML5 `<audio>`).
- **Audio Mode** toggle inside the player (hides video rendering behind MIVO's disc overlay while keeping continuous audio).
- **Persistent Mini Player** across Home, Subscriptions, Playlists, History, Channel Profile, and Profile tabs (with **Previous**, **Play/Pause**, **Next**, and progress bar).
- **Queue, Playlist Play All, Repeat (`Off` / `All` / `One`), Shuffle, Next & Previous** controls (persisted in `localStorage`).
- **W3C Media Session API (`navigator.mediaSession`)**:
  - Lock-screen / notification metadata (title, channel, album art).
  - Lock-screen & Bluetooth / Headphone controls: **Play, Pause, Previous, Next, Seek Backward 10s, Seek Forward 10s, Seek To, Stop**.
- **Lifecycle & Interruption Safety**:
  - Saves playback state (`videoId`, `currentTime`, `duration`, `wasPlaying`) on minimize/visibility change/pagehide.
  - Distinguishes manual pause from external/OS pause (e.g., incoming phone call or headset disconnect).

> **Important:** Run `supabase/allow_audio_uploads.sql` once in your Supabase SQL Editor if your `videos` bucket currently allows images only (from `supabase/storage_limits.sql`).

## Honest Platform Limitations of Web / PWA (Cannot Be Bypassed in Browser JS)
1. **YouTube `<iframe>` embeds:** YouTube's embed player and mobile browsers pause YouTube iframes automatically when the screen locks or the browser tab is backgrounded. True background audio works reliably only for **MP3 / audio files and direct uploaded media** (`<audio>` / `<video>`), not third-party YouTube iframes.
2. **Incoming phone call auto-resume:** Chrome Android / iOS Safari pause HTML5 media automatically when a phone call arrives, but **automatically resuming** after the call ends is controlled by the OS — browsers may require pressing Play or tapping a headset button if the OS revoked audio focus.
3. **App swipe-killed from Recents:** On Android, a browser/PWA process stops when the user swipes it away from Recents. Keeping audio alive after swipe-close requires a **Native Android Foreground Service**.

## Drop-In Native Android Integration Files (No Separate App/Page)
This repository contains **only** the React/Vite PWA (no `android/` Gradle project). To get **100% guaranteed** screen-lock background playback, call auto-resume, and Recents-swipe survival inside your existing MIVO Android WebView/Capacitor APK:

1. Copy the ready-to-use files from `docs/android-background-audio/` into your Android project:
   - `AndroidManifest.permissions.xml` → permissions + `MediaSessionService` declaration (`foregroundServiceType="mediaPlayback"`).
   - `build.gradle.dependencies.kts` → Media3 ExoPlayer & Session dependencies.
   - `MivoAudioService.kt` → foreground `MediaSessionService` (`USAGE_MEDIA`, `AUDIO_CONTENT_TYPE_MUSIC`, `setHandleAudioBecomingNoisy(true)`, `WAKE_LOCK`, `WAKE_MODE_NETWORK`).
   - `MivoNativeAudioBridge.kt` → registers `window.MivoNativeAudio` inside the WebView:
     ```kotlin
     webView.addJavascriptInterface(MivoNativeAudioBridge(this, webView), "MivoNativeAudio")
     ```
2. MIVO's web player ([`src/components/VideoPlayer.tsx`](../src/components/VideoPlayer.tsx) + [`src/lib/audioMedia.ts`](../src/lib/audioMedia.ts)) already calls `window.MivoNativeAudio` and exposes `window.__mivoMediaBridge(action, arg)` for Lock Screen **Play / Pause / Next / Previous / Seek / Stop**.
3. **Important single-stream rule:** When ExoPlayer takes over playback in the native APK, mute the WebView's HTML5 `<audio>` element once `MediaController` connects so ExoPlayer and WebView do not play the same MP3 twice simultaneously.
4. Test on a real Android phone: screen lock, Lock Screen buttons, Bluetooth headset buttons, incoming phone call, app minimize, and Recents swipe-away.


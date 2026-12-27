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

## If You Want Guaranteed Native Android Background Playback (APK)
This repository currently contains **only** the React/Vite web app (no `android/` project). To add guaranteed native Android background audio with full call-focus handling and persistent MediaStyle notification:

1. Wrap MIVO with **Capacitor** (`@capacitor/core`, `@capacitor/android`) or a Kotlin Android shell loading `https://mivo-nu.vercel.app`.
2. Add a native **Media3 / ExoPlayer Foreground Service** (`MediaSessionService`) with:
   - `android.permission.INTERNET`
   - `android.permission.FOREGROUND_SERVICE`
   - `android.permission.FOREGROUND_SERVICE_MEDIA_PLAYBACK`
   - `android.permission.WAKE_LOCK`
   - `android.permission.POST_NOTIFICATIONS` (Android 13+)
   - `android.permission.MODIFY_AUDIO_SETTINGS`
   - `android.permission.READ_PHONE_STATE` *(optional if relying solely on `AudioManager.OnAudioFocusChangeListener`, which is preferred and needs no runtime phone permission!)*
3. Configure `AudioAttributes` (`USAGE_MEDIA`, `CONTENT_TYPE_MUSIC`) and `setHandleAudioBecomingNoisy(true)` so:
   - Incoming calls pause playback immediately via `AUDIOFOCUS_LOSS_TRANSIENT` and resume cleanly on `AUDIOFOCUS_GAIN`.
   - Unplugging headphones/Bluetooth pauses safely instead of playing on the speaker.
4. Test on a real Android phone (screen lock, Bluetooth headset buttons, incoming call, switching apps, and swipe-away behavior).

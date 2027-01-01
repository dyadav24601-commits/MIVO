# MIVO हैंडओवर गाइड (आसान हिंदी में)

यह गाइड नए owner के लिए बनाई गई है ताकि बिना किसी मदद के भी आप **MIVO** ऐप को आसानी से चला सकें, बदल सकें, टेस्ट कर सकें, deploy कर सकें और खराबी आने पर ठीक कर सकें।

> **सुरक्षा नियम:** किसी भी असली API key, password, या `SUPABASE_SERVICE_ROLE_KEY` को कभी भी `HANDOVER.md`, `.env.example`, GitHub या किसी chat में paste न करें।

---

## 1. कौन सी फ़ाइल क्या करती है?

### मुख्य फ़ाइलें
| फ़ाइल / फ़ोल्डर | क्या काम करती है |
|---|---|
| `index.html` | ऐप का मुख्य HTML पेज, मोबाइल viewport, ऐप का title, और पुराना Service Worker/cache साफ़ करने की छोटी स्क्रिप्ट। |
| `package.json` | ऐप के commands (`dev`, `build`, `preview`, `typecheck`) और installed packages की सूची। |
| `vercel.json` | Vercel के cache headers और routing rules (`/api/*` को API पर और बाकी सब को `index.html` पर भेजता है)। |
| `.env.example` | सभी ज़रूरी Environment Variable नामों का template (बिना असली keys के)। |
| `public/manifest.json` | Android/iOS पर ऐप Install (PWA) करने की सेटिंग (नाम, रंग, आइकन)। |
| `public/sw.js` | Service Worker — cache वर्ज़न (`CACHE_NAME = "mivo-static-v91"`) और push notifications हैंडल करता है। |
| `public/icon-192.png`, `icon-512.png`, `apple-touch-icon.png`, `favicon.svg` | ऐप का Logo और होम-स्क्रीन आइकन। |

### `src/` (Frontend कोड — जो स्क्रीन पर दिखता है)
| फ़ाइल | क्या काम करती है |
|---|---|
| `src/main.tsx` | ऐप को शुरू करता है, `ErrorBoundary` (क्रैश होने पर Reload स्क्रीन), Google OAuth popup (`mivo-google-auth`) और Service Worker रजिस्ट्रेशन। |
| `src/style.css` | ग्लोबल स्टाइल और बेसिक रंग/लेआउट। |
| `src/App.tsx` | मुख्य ऐप — Home feed, Shorts, Search, Upload फ़्लो, Comments, Likes, Playlists, Notifications, Login/Signup/Google OAuth, और Navigation। |

### `src/components/` (अलग-अलग स्क्रीन और बॉक्स)
| फ़ाइल | क्या काम करती है |
|---|---|
| `VideoPlayer.tsx` | लंबा वीडियो, MP4/HLS, Audio Mode और Mini Player। |
| `YouProfileTab.tsx` | नीचे `Profile` टैब दबाने पर खुलने वाला मुख्य Profile Dashboard। |
| `ChannelProfile.tsx` | Public Channel पेज (Banner, Edit Banner, Edit Profile, Videos/Shorts/Posts/History tabs)। |
| `EditProfileModal.tsx` | नाम, यूज़रनेम, Bio, Website, Social Links, फ़ोटो और बैनर बदलने का फ़ॉर्म (DB read-back पुष्टि के साथ)। |
| `ImageCropEditor.tsx` | Banner और Profile Photo को drag/zoom/crop करने का एडिटर। |
| `SettingsPage.tsx` | Settings, Account Recovery, Logout, और Delete Account। |
| `AccountSwitcherSheet.tsx` | एक से ज़्यादा saved Google अकाउंट के बीच स्विच करने की शीट। |
| `ShortTrimStep.tsx` | Short अपलोड करने से पहले वीडियो काटने (trim) की स्क्रीन। |
| `VideoRecorderModal.tsx` | MIVO Shorts कैमरा स्टूडियो और फ़िल्टर। |
| `CommunityPostModal.tsx` | Community post बनाने की स्क्रीन। |
| `MonetizationDashboard.tsx` / `MonetizationRulesModal.tsx` | MIVO Studio • Earn और "Learn more" जानकारी। |
| `OwnerDashboard.tsx` | सिर्फ़ owner email (`dyadav24601@gmail.com`) के लिए प्राइवेट analytics डैशबोर्ड (`/owner-dashboard`)। |
| `SubscriptionBellButton.tsx` | Subscribe और Bell notification मोड बटन। |
| `VideoAnalyticsModal.tsx` | किसी एक वीडियो के creator analytics। |
| `VoiceSearchModal.tsx` | बोलकर वीडियो खोजने की सुविधा। |
| `OfflinePage.tsx` | इंटरनेट न होने पर दिखने वाला पर्पल/सफ़ेद पेज। |
| `InfoPages.tsx` | About, Contact, Privacy Policy और Terms पेज। |
| `AIStudioPanel.tsx` | वीडियो के AI Key Moments और सुझाव। |
| `VideoThumbFallback.tsx` | थंबनेल न मिलने पर सुरक्षित fallback बॉक्स। |

### `src/lib/` (अंदरूनी लॉजिक और helpers)
| फ़ाइल | क्या काम करती है |
|---|---|
| `supabase.ts` | Supabase से कनेक्शन, स्थायी login session (`localStorage` key `mivo-auth-token`), timeout और retry। |
| `profilePersistence.ts` | प्रोफ़ाइल को सुरक्षित सेव करना — पहले पढ़ता है, missing column पर साफ़ error देता है, read-back confirm होने पर ही पुरानी फ़ोटो हटाता है। |
| `youtube.ts` | YouTube ID निकालना, thumbnail और embed URL बनाना, oEmbed metadata लाना। |
| `hlsPlayer.ts` | HLS (`.m3u8`) adaptive streaming और quality control। |
| `s3Upload.ts` / `mediaUrls.ts` | IDrive e2 पर वीडियो/थंबनेल upload और signed URLs लाना। |
| `thumbnails.ts` / `imageCrop.ts` / `mp4Faststart.ts` | थंबनेल बनाना, image crop export (max 1280px banner / 640px avatar), MP4 faststart। |
| `notifications.ts` | In-app और optional Web Push notifications। |
| `ownerAnalytics.ts` | रोज़ के unique visitor गिनना और owner email check। |
| `settingsStore.ts` | Local settings और saved accounts का token store। |
| `videoDelete.ts` | वीडियो और उसकी storage फ़ाइलों को सुरक्षित delete करना। |
| `audioMedia.ts` | Audio Mode और lock-screen Media Session। |
| `durations.ts` / `aiAssist.ts` / `shortsFilters.ts` / `analytics.ts` / `usePwaInstall.ts` | वीडियो लंबाई, हिंदी-safe hashtag/AI assist, Shorts फ़िल्टर, analytics और PWA install helper। |

### `api/` (Vercel Server-Side APIs)
- `api/s3-upload.ts` — IDrive e2 पर upload के लिए presigned / multipart URLs बनाता है।
- `api/s3-sign.ts` — IDrive e2 मीडिया और `.m3u8` प्लेबैक के लिए signed URL देता है।
- `api/analytics.ts` — `video_analytics_events` सुरक्षित रूप से रिकॉर्ड/पढ़ता है।
- `api/delete-account.ts` — यूज़र का पूरा अकाउंट और उसकी फ़ाइलें हटाता है।
- `api/ai.ts` — Gemini AI features (server key से)।
- `api/video-duration.ts` — YouTube Data API से वीडियो duration (optional)।
- `api/video-analysis.ts` — वीडियो विश्लेषण endpoint।

### `supabase/` (Database SQL फ़ाइलें)
- `supabase/full_schema.sql` — पूरा consolidated schema (सिर्फ़ reference / सुरक्षित `IF NOT EXISTS`)।
- बाकी छोटी `.sql` फ़ाइलें अलग-अलग फ़ीचर के लिए हैं (जैसे `profiles_and_avatars.sql`, `profiles_banner_and_posts_fix.sql`, `fix_video_playlists_rls.sql`, `notifications_offline_counts.sql`, `owner_analytics_dashboard.sql`, `fix_service_role_grants.sql`)।

---

## 2. Text, रंग, Logo और Button कहाँ से बदलें?

| क्या बदलना है | किस फ़ाइल में बदलें |
|---|---|
| ऐप का नाम / शीर्षक | `index.html` (`<title>`) और `public/manifest.json` (`"name"`, `"short_name"`) |
| Logo और App Icon | `public/icon-192.png`, `public/icon-512.png`, `public/apple-touch-icon.png`, `public/favicon.svg` (नया icon डालें और `manifest.json` में `?v=` संख्या बढ़ाएँ जैसे `?v=4`) |
| मुख्य पर्पल रंग (`#7C3AED`, `#8b5cf6`, `#4C1D95`) | `src/style.css` और `src/App.tsx` के अंदर `<style>` ब्लॉक में रंग सर्च करें (`Ctrl + F` → `#7C3AED` या `#8b5cf6`) |
| About / Contact / Privacy / Terms टेक्स्ट | `src/components/InfoPages.tsx` |
| Edit Profile के लेबल और error संदेश | `src/components/EditProfileModal.tsx` और `src/lib/profilePersistence.ts` |
| Profile Dashboard के बटन और लेबल | `src/components/YouProfileTab.tsx` |
| Public Channel के बटन (`Edit Banner`, `Edit profile`) | `src/components/ChannelProfile.tsx` |
| Settings और Logout / Delete Account टेक्स्ट | `src/components/SettingsPage.tsx` |
| Upload स्क्रीन / `+` Create मेन्यू के टेक्स्ट | `src/App.tsx` (`showCreateSheet` / `showUpload` सर्च करें) |
| Owner Email बदलना हो तो | `src/lib/ownerAnalytics.ts` (`OWNER_EMAIL`) और Supabase SQL में `owner_analytics_dashboard.sql` की दो जगह |
| Cache वर्ज़न बढ़ाना (जब फ़ोन पर पुराना UI अटके) | `public/sw.js` (`CACHE_NAME`), `index.html` (`PURGE_KEY` व `v=`), `src/main.tsx` (`CURRENT_SW_CACHE` व `/sw.js?v=`) — तीनों में एक ही नई संख्या रखें |

---

## 3. ऐप कैसे चलाएँ, टेस्ट करें और Deploy करें?

### A. अपने कंप्यूटर पर चलाना
1. Node.js (v20 या v22) install करें।
2. टर्मिनल में प्रोजेक्ट फ़ोल्डर खोलें और चलाएँ:
   ```bash
   npm install
   ```
3. `.env.example` की एक copy बनाकर उसका नाम `.env` रखें और उसमें अपनी values भरें (`.env` कभी GitHub पर push न करें)।
4. ऐप लोकली चलाने के लिए:
   ```bash
   npm run dev
   ```
   अब ब्राउज़र में स्क्रीन पर दिखाया गया local link खोलें।

### B. बदलाव के बाद जाँच (हमेशा deploy से पहले चलाएँ)
```bash
npm run typecheck
npm run build
```
दोनों बिना red error के पास होने चाहिए।

### C. Deploy करने का सुरक्षित तरीका (Branch → Preview → Main)
1. सीधे `main` पर कभी बदलाव न करें — पहले एक नई branch बनाएँ:
   ```bash
   git checkout -b fix/my-change
   ```
2. बदलाव सेव (commit) करके GitHub पर भेजें:
   ```bash
   git add .
   git commit -m "Describe your change"
   git push -u origin fix/my-change
   ```
3. GitHub पर push होते ही **Vercel अपने-आप एक Preview link** बना देगा — पहले उसे फ़ोन पर टेस्ट करें।
4. सब ठीक लगे तभी `main` में merge करें:
   ```bash
   git checkout main
   git merge --ff-only fix/my-change
   git push origin main
   ```
   `main` पर push होते ही `https://mivo-nu.vercel.app/` अपने-आप update हो जाएगा।

---

## 4. Supabase और Vercel में कौन सी Setting कहाँ है?

### Supabase Dashboard
1. **API URL और Keys:** `Settings` → `API`
   - `Project URL` → `VITE_SUPABASE_URL` और `SUPABASE_URL`
   - `anon` / `publishable` key → `VITE_SUPABASE_ANON_KEY` और `SUPABASE_ANON_KEY`
   - `service_role` / `secret` key → सिर्फ़ Vercel में `SUPABASE_SERVICE_ROLE_KEY` (कभी `VITE_` के साथ नहीं!)
2. **Google Login Redirect URLs:** `Authentication` → `URL Configuration`
   - `Redirect URLs` में ये ज़रूर रहें:
     - `https://mivo-nu.vercel.app/**`
     - `https://mivo-titan5.vercel.app/**`
   - `Site URL`: `https://mivo-nu.vercel.app`
3. **Database Tables और डेटा देखना:** `Table Editor` (`profiles`, `videos`, `comments`, `likes`, `subscriptions`, `notifications`, `video_playlists`, `reports` आदि)
4. **SQL चलाना:** `SQL Editor` → नई query paste करके `Run` (पहले read-only `SELECT` से जाँचें; कोई भी `DROP`/`DELETE` बिना backup के न चलाएँ)
5. **फ़ोटो और Audio फ़ाइलें:** `Storage` → `avatars` (प्रोफ़ाइल फ़ोटो/बैनर) और `videos` (थंबनेल/ऑडियो)

### Vercel Dashboard (`project-titan5` → `mivo`)
1. **Environment Variables:** `Settings` → `Environment Variables`
   - `.env.example` में दिए सभी ज़रूरी नाम यहाँ सेव रहते हैं।
   - ध्यान दें: कोई variable बदलने के बाद **Redeploy** ज़रूर करें।
2. **Deployments & Preview Links:** `Deployments` टैब में हर branch और `main` का status (`Ready` / `Error`) दिखता है।
3. **Server API Errors देखना:** `Logs` टैब (अगर `/api/s3-upload`, `/api/s3-sign`, `/api/analytics` या `/api/delete-account` fail हो)।
4. **Preview Protection (SSO):** `Settings` → `Deployment Protection` (इसी की वजह से Preview links पर Vercel login माँगा जाता है — यह सुरक्षा के लिए अच्छा है)।

---

## 5. खराबी आने पर पिछले Version पर Rollback कैसे करें?

### तरीका 1 — सबसे आसान (1 क्लिक, बिना coding के)
1. Vercel Dashboard → **`mivo`** → **`Deployments`** खोलें।
2. जो पिछला deployment सही चल रहा था (`Ready`), उसके सामने `...` (three dots) दबाएँ।
3. **`Promote to Production`** / **`Instant Rollback`** पर क्लिक करें। कुछ सेकंड में पुरानी सही साइट वापस live हो जाएगी।

### तरीका 2 — Git से Rollback (सुरक्षित, इतिहास नहीं मिटता)
- पिछला सुरक्षित commit देखने के लिए:
  ```bash
  git log -n 10 --oneline
  ```
- किसी खराब commit को उलटने के लिए (उदाहरण के लिए `9a0b248` को वापस `cce98d4` जैसा करने के लिए):
  ```bash
  git revert --no-edit 9a0b248
  git push origin main
  ```
- **कभी भी `git push --force` न करें।**

---

## 6. आम Errors और उनका आसान हल

| Error / समस्या | कारण | आसान हल |
|---|---|---|
| प्रोफ़ाइल save करते समय लाल बॉक्स: **`Database में "..." column नहीं मिला`** | लाइव `public.profiles` में वह column नहीं है (जैसे `banner_url`, `website_url`, `social_links`)। | पुराना डेटा सुरक्षित रहता है। `supabase/profiles_banner_and_posts_fix.sql` की `ALTER TABLE ... ADD COLUMN IF NOT EXISTS` लाइनें Supabase SQL Editor में जाँचकर चलाएँ। |
| **`यह Username पहले से किसी और के पास है (23505)`** | `username` unique होता है। | कोई अलग username डालकर फिर Save करें। |
| **`Database permission नहीं मिली (42501 / RLS)`** | Table पर `GRANT` या RLS policy की कमी है या login session expire हो गया है। | पहले एक बार logout करके दोबारा login करें। फिर भी आए तो Supabase में उस table की `GRANT` और `RLS` policy जाँचें। |
| **`permission denied for table video_playlists`** | `video_playlists` पर `SELECT/INSERT/UPDATE/DELETE` grant या policy नहीं है। | `supabase/fix_video_playlists_rls.sql` Supabase SQL Editor में चलाएँ। |
| **IDrive e2 upload error `403 InvalidAccessKeyId` / `SignatureDoesNotMatch`** | Vercel के 5 `IDRIVE_*` variables में space/गलत key/गलत endpoint है। | Vercel → `Environment Variables` में पाँचों नाम (`IDRIVE_ACCESS_KEY_ID`, `IDRIVE_SECRET_ACCESS_KEY`, `IDRIVE_ENDPOINT`, `IDRIVE_REGION`, `IDRIVE_BUCKET_NAME`) बिना extra space के दोबारा save करके Redeploy करें। |
| **YouTube वीडियो पर `Video unavailable` / `code=150`** | वीडियो मालिक ने दूसरे ऐप में embed बंद किया हो सकता है, या नेटवर्क/IP रोक हो। | उसे YouTube ऐप में खोलकर देखें या अपनी original वीडियो फ़ाइल सीधे IDrive e2 पर अपलोड करें। |
| **बदलाव deploy होने के बाद भी फ़ोन पर पुराना ऐप दिखता है** | ब्राउज़र या Service Worker की पुरानी cache। | `public/sw.js`, `index.html`, और `src/main.tsx` में `v91` को बढ़ाकर `v92` करें, push करें, और फ़ोन पर पेज एक बार रिफ़्रेश करें। |
| **Google login के बाद वापस आने पर अलग पेज खुलना या popup न खुलना** | मोबाइल PWA / WebView में popup block होता है। | Redirect से लौटते समय `AuthReturnState` (`sessionStorage`) वही स्क्रीन वापस लाता है। चेक करें कि Supabase `Redirect URLs` में आपका domain जुड़ा है। |
| **बड़ा फ़ोटो crop करते समय Android ऐप बंद/रीस्टार्ट हो जाना** | कम RAM वाले फ़ोन पर बहुत बड़ी image से memory भरना। | पहले से ही export size `1280px` banner / `640px` avatar रखा गया है। बहुत भारी फ़ाइल (12–15 MB) की जगह सामान्य JPG/WebP फ़ोटो चुनें। |
| **Preview link पर Vercel login स्क्रीन आती है** | Vercel Deployment Protection (SSO) चालू है। | अपने `project-titan5` Vercel अकाउंट से login रहते हुए वह link खोलें। |
| **`/api/analytics` या `/api/delete-account` फेल होता है** | Server पर `SUPABASE_SERVICE_ROLE_KEY` या `service_role` grant गायब है। | Vercel Environment Variables में `SUPABASE_SERVICE_ROLE_KEY` और Supabase में `supabase/fix_service_role_grants.sql` जाँचें। |

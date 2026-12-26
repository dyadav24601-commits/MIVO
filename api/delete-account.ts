// Vercel Serverless Function: POST /api/delete-account
// Permanently deletes the currently authenticated user's own account, videos,
// uploaded storage files, and related data using SUPABASE_SERVICE_ROLE_KEY
// strictly on the server. Never accepts a target userId from the client.

type VercelReq = {
  method?: string;
  headers?: Record<string, string | string[] | undefined>;
  body?: { confirm?: string } | string;
};

type VercelRes = {
  status: (code: number) => VercelRes;
  json: (data: unknown) => void;
  setHeader: (name: string, value: string) => void;
};

const STORAGE_BUCKETS = ["videos", "thumbnails", "avatars"] as const;

function getHeader(req: VercelReq, name: string): string {
  const raw = req.headers?.[name] ?? req.headers?.[name.toLowerCase()];
  if (Array.isArray(raw)) return raw[0] || "";
  return raw || "";
}

function isAllowedOrigin(origin: string, host: string): boolean {
  if (!origin || !host) return true;
  try {
    const originHost = new URL(origin).host.toLowerCase();
    const reqHost = host.toLowerCase();
    if (originHost === reqHost) return true;
    if (
      (originHost.startsWith("localhost:") || originHost.startsWith("127.0.0.1:")) &&
      (reqHost.startsWith("localhost:") || reqHost.startsWith("127.0.0.1:"))
    ) {
      return true;
    }
    const extra = (process.env.ALLOWED_ORIGINS || "")
      .split(",")
      .map((s: string) => s.trim().toLowerCase())
      .filter(Boolean);
    return extra.includes(originHost) || extra.includes(origin.toLowerCase());
  } catch {
    return false;
  }
}

async function listFolderPathsRecursive(
  baseUrl: string,
  headers: Record<string, string>,
  bucket: string,
  prefix: string,
  depth = 0
): Promise<string[]> {
  if (depth > 4) return [];
  const collected: string[] = [];
  let offset = 0;
  const limit = 100;

  while (offset < 2000) {
    const r = await fetch(`${baseUrl}/storage/v1/object/list/${encodeURIComponent(bucket)}`, {
      method: "POST",
      headers,
      body: JSON.stringify({ prefix, limit, offset })
    });
    if (!r.ok) break;
    const items = (await r.json().catch(() => null)) as Array<{
      name?: string;
      id?: string | null;
    }> | null;
    if (!Array.isArray(items) || items.length === 0) break;

    for (const item of items) {
      const name = typeof item?.name === "string" ? item.name : "";
      if (!name || name === ".emptyFolderPlaceholder") continue;
      const fullPath = prefix ? `${prefix}/${name}` : name;
      // Supabase returns id: null for virtual subfolders
      if (item.id === null) {
        const nested = await listFolderPathsRecursive(baseUrl, headers, bucket, fullPath, depth + 1);
        collected.push(...nested);
      } else {
        collected.push(fullPath);
      }
    }

    if (items.length < limit) break;
    offset += limit;
  }

  return collected;
}

function extractOwnedBucketPath(url: unknown, bucket: string, userId: string): string | null {
  if (typeof url !== "string" || !url) return null;
  const marker = `/storage/v1/object/public/${bucket}/`;
  const idx = url.indexOf(marker);
  if (idx === -1) return null;
  const raw = decodeURIComponent(url.slice(idx + marker.length).split("?")[0] || "");
  return raw.startsWith(`${userId}/`) ? raw : null;
}

async function removeStoragePaths(
  baseUrl: string,
  headers: Record<string, string>,
  bucket: string,
  paths: string[]
) {
  const unique = Array.from(new Set(paths)).filter(Boolean);
  for (let i = 0; i < unique.length; i += 100) {
    const chunk = unique.slice(i, i + 100);
    await fetch(`${baseUrl}/storage/v1/object/${encodeURIComponent(bucket)}`, {
      method: "DELETE",
      headers,
      body: JSON.stringify({ prefixes: chunk })
    }).catch(() => {});
  }
}

async function bestEffortDelete(
  baseUrl: string,
  headers: Record<string, string>,
  pathAndQuery: string
) {
  try {
    await fetch(`${baseUrl}/rest/v1/${pathAndQuery}`, {
      method: "DELETE",
      headers: {
        ...headers,
        Prefer: "return=minimal"
      }
    });
  } catch {
    // Table may not exist in older deployments; continue deleting remaining data and auth user
  }
}

export default async function handler(req: VercelReq, res: VercelRes) {
  res.setHeader("Content-Type", "application/json");
  res.setHeader("Cache-Control", "no-store");

  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed. Use POST." });
  }

  const origin = getHeader(req, "origin");
  const host = getHeader(req, "host");
  if (!isAllowedOrigin(origin, host)) {
    return res.status(403).json({ error: "Forbidden origin." });
  }

  const rawUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || "";
  const rawKey = process.env.SUPABASE_SERVICE_ROLE_KEY || "";
  const supabaseUrl = rawUrl.trim().replace(/^["']|["']$/g, "").trim();
  const serviceKey = rawKey.trim().replace(/^["']|["']$/g, "").trim();
  if (!supabaseUrl || !serviceKey) {
    return res.status(503).json({
      error: "Account delete service is not configured on the server (missing SUPABASE_SERVICE_ROLE_KEY)."
    });
  }

  let body: { confirm?: string } = {};
  try {
    body = typeof req.body === "string" ? JSON.parse(req.body) : req.body || {};
  } catch {
    return res.status(400).json({ error: "Invalid request body." });
  }

  if (body.confirm !== "DELETE") {
    return res.status(400).json({ error: "Please confirm deletion by typing DELETE." });
  }

  const authHeader = getHeader(req, "authorization");
  const bearerToken = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
  if (!bearerToken) {
    return res.status(401).json({ error: "Please sign in first to delete your account." });
  }

  const baseUrl = supabaseUrl.replace(/\/rest\/v1\/?$/i, "").replace(/\/+$/, "");
  const isLegacyJwt = serviceKey.startsWith("eyJ");
  const serviceHeaders: Record<string, string> = {
    apikey: serviceKey,
    "Content-Type": "application/json",
    "User-Agent": "mivo-vercel-api/1.0",
    ...(isLegacyJwt ? { Authorization: `Bearer ${serviceKey}` } : {})
  };

  // 1) Verify caller JWT with Supabase Auth so a user can ONLY delete themselves
  let verifiedUserId = "";
  try {
    const userRes = await fetch(`${baseUrl}/auth/v1/user`, {
      headers: {
        apikey: serviceKey,
        Authorization: `Bearer ${bearerToken}`,
        "User-Agent": "mivo-vercel-api/1.0"
      }
    });
    if (!userRes.ok) {
      console.error("[delete-account] auth verify failed", {
        status: userRes.status,
        keyKind: serviceKey.startsWith("sb_secret_")
          ? "sb_secret"
          : serviceKey.startsWith("sb_publishable_")
            ? "sb_publishable"
            : isLegacyJwt
              ? "legacy_jwt"
              : "other"
      });
      return res.status(401).json({ error: "Session expired. Please sign in again." });
    }
    const userData = (await userRes.json().catch(() => null)) as { id?: string } | null;
    verifiedUserId = typeof userData?.id === "string" ? userData.id.trim() : "";
    if (!verifiedUserId) {
      return res.status(401).json({ error: "Could not verify your account. Please sign in again." });
    }
  } catch {
    return res.status(502).json({ error: "Could not verify login session. Please try again." });
  }

  const uidEnc = encodeURIComponent(verifiedUserId);

  try {
    // 2) Gather any owned storage paths referenced in DB rows (strictly scoped to `${verifiedUserId}/`)
    const explicitPaths: Record<string, string[]> = {
      videos: [],
      thumbnails: [],
      avatars: []
    };

    const vidsRes = await fetch(
      `${baseUrl}/rest/v1/videos?select=id,video_url,thumbnail_url&user_id=eq.${uidEnc}`,
      { headers: serviceHeaders }
    ).catch(() => null);
    if (vidsRes?.ok) {
      const vids = (await vidsRes.json().catch(() => [])) as Array<{
        video_url?: string | null;
        thumbnail_url?: string | null;
      }>;
      if (Array.isArray(vids)) {
        for (const v of vids) {
          for (const bucket of STORAGE_BUCKETS) {
            const p1 = extractOwnedBucketPath(v.video_url, bucket, verifiedUserId);
            const p2 = extractOwnedBucketPath(v.thumbnail_url, bucket, verifiedUserId);
            if (p1) explicitPaths[bucket].push(p1);
            if (p2) explicitPaths[bucket].push(p2);
          }
        }
      }
    }

    const postsRes = await fetch(
      `${baseUrl}/rest/v1/community_posts?select=image_url&user_id=eq.${uidEnc}`,
      { headers: serviceHeaders }
    ).catch(() => null);
    if (postsRes?.ok) {
      const posts = (await postsRes.json().catch(() => [])) as Array<{ image_url?: string | null }>;
      if (Array.isArray(posts)) {
        for (const p of posts) {
          for (const bucket of STORAGE_BUCKETS) {
            const path = extractOwnedBucketPath(p.image_url, bucket, verifiedUserId);
            if (path) explicitPaths[bucket].push(path);
          }
        }
      }
    }

    const profRes = await fetch(
      `${baseUrl}/rest/v1/profiles?select=avatar_url,banner_url&id=eq.${uidEnc}`,
      { headers: serviceHeaders }
    ).catch(() => null);
    if (profRes?.ok) {
      const profs = (await profRes.json().catch(() => [])) as Array<{
        avatar_url?: string | null;
        banner_url?: string | null;
      }>;
      if (Array.isArray(profs)) {
        for (const pr of profs) {
          const av = extractOwnedBucketPath(pr.avatar_url, "avatars", verifiedUserId);
          const bn = extractOwnedBucketPath(pr.banner_url, "avatars", verifiedUserId);
          if (av) explicitPaths.avatars.push(av);
          if (bn) explicitPaths.avatars.push(bn);
        }
      }
    }

    // 3) List & remove all files inside `${verifiedUserId}/` across every storage bucket
    for (const bucket of STORAGE_BUCKETS) {
      const listed = await listFolderPathsRecursive(
        baseUrl,
        serviceHeaders,
        bucket,
        verifiedUserId
      ).catch(() => []);
      const combined = [...listed, ...explicitPaths[bucket]].filter(p =>
        p.startsWith(`${verifiedUserId}/`)
      );
      if (combined.length > 0) {
        await removeStoragePaths(baseUrl, serviceHeaders, bucket, combined);
      }
    }

    // 4) Delete playlist items for the user's playlists first (if no cascade)
    const plRes = await fetch(
      `${baseUrl}/rest/v1/video_playlists?select=id&user_id=eq.${uidEnc}`,
      { headers: serviceHeaders }
    ).catch(() => null);
    if (plRes?.ok) {
      const pls = (await plRes.json().catch(() => [])) as Array<{ id?: string }>;
      if (Array.isArray(pls)) {
        for (const pl of pls) {
          if (pl?.id) {
            await bestEffortDelete(
              baseUrl,
              serviceHeaders,
              `playlist_videos?playlist_id=eq.${encodeURIComponent(pl.id)}`
            );
          }
        }
      }
    }

    // 5) Delete user's rows from public tables (strictly owned by verifiedUserId)
    await bestEffortDelete(baseUrl, serviceHeaders, `video_playlists?user_id=eq.${uidEnc}`);
    await bestEffortDelete(baseUrl, serviceHeaders, `community_post_likes?user_id=eq.${uidEnc}`);
    await bestEffortDelete(baseUrl, serviceHeaders, `community_posts?user_id=eq.${uidEnc}`);
    await bestEffortDelete(baseUrl, serviceHeaders, `comments?user_id=eq.${uidEnc}`);
    await bestEffortDelete(baseUrl, serviceHeaders, `likes?user_id=eq.${uidEnc}`);
    await bestEffortDelete(baseUrl, serviceHeaders, `subscriptions?user_id=eq.${uidEnc}`);
    await bestEffortDelete(baseUrl, serviceHeaders, `subscriptions?channel_id=eq.${uidEnc}`);
    await bestEffortDelete(baseUrl, serviceHeaders, `subscribes?subscriber_id=eq.${uidEnc}`);
    await bestEffortDelete(baseUrl, serviceHeaders, `subscribes?channel_id=eq.${uidEnc}`);
    await bestEffortDelete(baseUrl, serviceHeaders, `saved_videos?user_id=eq.${uidEnc}`);
    await bestEffortDelete(baseUrl, serviceHeaders, `feedback?user_id=eq.${uidEnc}`);
    await bestEffortDelete(baseUrl, serviceHeaders, `reports?reporter_id=eq.${uidEnc}`);
    await bestEffortDelete(baseUrl, serviceHeaders, `videos?user_id=eq.${uidEnc}`);
    await bestEffortDelete(baseUrl, serviceHeaders, `profiles?id=eq.${uidEnc}`);

    // 6) Permanently delete the Supabase Auth user
    const delAuthRes = await fetch(`${baseUrl}/auth/v1/admin/users/${uidEnc}`, {
      method: "DELETE",
      headers: serviceHeaders
    });
    if (!delAuthRes.ok) {
      const errBody = await delAuthRes.text().catch(() => "");
      console.error("Auth user delete failed:", delAuthRes.status, errBody.slice(0, 200));
      return res.status(502).json({
        error: "Could not complete account deletion. Please try again later."
      });
    }

    return res.status(200).json({ ok: true });
  } catch (err) {
    console.error("Delete account error:", err);
    return res.status(500).json({
      error: "Account deletion failed due to a server error."
    });
  }
}

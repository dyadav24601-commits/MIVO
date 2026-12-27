// Safe, owner-verified video deletion helpers for MIVO (Database + Supabase Storage).

export type DeletableVideo = {
  id: string;
  user_id: string;
  title?: string | null;
  video_url?: string | null;
  thumbnail_url?: string | null;
};

export type StorageBucketName = "videos" | "thumbnails";

export type OwnedStorageObject = {
  bucket: StorageBucketName;
  path: string;
};

export type DeleteVideoResult = {
  ok: boolean;
  dbDeleted: boolean;
  removedPaths: string[];
  failedPaths: string[];
  error?: string;
  storageError?: string;
};

const STORAGE_MARKERS: Array<{ prefix: string; bucket: StorageBucketName }> = [
  { prefix: "/storage/v1/object/public/videos/", bucket: "videos" },
  { prefix: "/storage/v1/object/sign/videos/", bucket: "videos" },
  { prefix: "/storage/v1/render/image/public/videos/", bucket: "videos" },
  { prefix: "/storage/v1/object/public/thumbnails/", bucket: "thumbnails" },
  { prefix: "/storage/v1/object/sign/thumbnails/", bucket: "thumbnails" },
  { prefix: "/storage/v1/render/image/public/thumbnails/", bucket: "thumbnails" }
];

/**
 * Extracts a Supabase Storage bucket + path from a public/signed/render URL ONLY
 * when the object resides inside the given owner's own `${ownerUserId}/` folder.
 */
export function extractOwnedStorageObject(
  url: string | null | undefined,
  ownerUserId: string
): OwnedStorageObject | null {
  if (!url || !ownerUserId) return null;
  const trimmed = url.trim();
  if (!trimmed) return null;

  for (const marker of STORAGE_MARKERS) {
    const idx = trimmed.indexOf(marker.prefix);
    if (idx === -1) continue;
    const rawPart = trimmed.slice(idx + marker.prefix.length).split("?")[0].split("#")[0];
    let decoded = rawPart;
    try {
      decoded = decodeURIComponent(rawPart);
    } catch {
      decoded = rawPart;
    }
    const clean = decoded.replace(/^\/+/, "");
    if (!clean || clean.includes("..")) return null;
    if (!clean.startsWith(`${ownerUserId}/`)) return null;
    return { bucket: marker.bucket, path: clean };
  }
  return null;
}

export function collectOwnedStoragePaths(
  video: Pick<DeletableVideo, "video_url" | "thumbnail_url">,
  ownerUserId: string
): Record<StorageBucketName, string[]> {
  const grouped: Record<StorageBucketName, string[]> = {
    videos: [],
    thumbnails: []
  };
  const candidates = [video.video_url, video.thumbnail_url];
  for (const url of candidates) {
    const obj = extractOwnedStorageObject(url, ownerUserId);
    if (!obj) continue;
    if (!grouped[obj.bucket].includes(obj.path)) {
      grouped[obj.bucket].push(obj.path);
    }
  }
  return grouped;
}

export interface MinimalSupabaseDeleteClient {
  auth: {
    getSession: () => Promise<{
      data?: { session?: { user?: { id?: string } | null; access_token?: string | null } | null } | null;
      error?: { message: string } | null;
    }>;
  };
  from: (table: string) => {
    delete: () => {
      eq: (col: string, val: string) => {
        eq: (col2: string, val2: string) => {
          select: (cols: string) => PromiseLike<{
            data: Array<{ id?: string }> | null;
            error: { message: string; code?: string } | null;
          }>;
        };
      };
    };
  };
  storage: {
    from: (bucket: string) => {
      remove: (paths: string[]) => Promise<{
        data: unknown;
        error: { message: string } | null;
      }>;
    };
  };
}

function formatDbDeleteError(err: { message: string; code?: string }): string {
  const msg = (err.message || "").trim();
  const code = (err.code || "").trim();
  if (code === "23503" || /foreign key/i.test(msg)) {
    return `Database relation error: is video se linked records (comments/likes/reports/playlists) delete nahi hue (${msg}).`;
  }
  if (code === "42501" || /permission denied|row-level security|rls/i.test(msg)) {
    return `Permission error (RLS): Supabase ne delete roka (${msg}).`;
  }
  return msg || "Database se video delete nahi ho saki.";
}

/**
 * Deletes an owner's video from `public.videos` (verifying at least 1 row was actually deleted
 * so silent RLS 0-row responses are never treated as success), then deletes associated files
 * inside the owner's own folder in `videos` and `thumbnails` Storage buckets.
 */
export async function deleteVideoFromSupabase(
  client: MinimalSupabaseDeleteClient,
  video: DeletableVideo,
  expectedUserId: string
): Promise<DeleteVideoResult> {
  if (!expectedUserId || !video?.id) {
    return {
      ok: false,
      dbDeleted: false,
      removedPaths: [],
      failedPaths: [],
      error: "Valid user session ya video ID नहीं मिला।"
    };
  }

  if (video.user_id !== expectedUserId) {
    return {
      ok: false,
      dbDeleted: false,
      removedPaths: [],
      failedPaths: [],
      error: "केवल वीडियो का मालिक ही अपना वीडियो Delete कर सकता है।"
    };
  }

  // Verify live session before issuing DELETE
  let sessionUid = expectedUserId;
  try {
    const { data: sessionData, error: sessionErr } = await client.auth.getSession();
    if (sessionErr || !sessionData?.session?.access_token || !sessionData?.session?.user?.id) {
      return {
        ok: false,
        dbDeleted: false,
        removedPaths: [],
        failedPaths: [],
        error: "आपका login session expire हो गया है। कृपया दोबारा sign in करके Delete करें।"
      };
    }
    sessionUid = sessionData.session.user.id;
    if (sessionUid !== video.user_id) {
      return {
        ok: false,
        dbDeleted: false,
        removedPaths: [],
        failedPaths: [],
        error: "यह वीडियो आपके वर्तमान अकाउंट का नहीं है, इसलिए Delete नहीं किया गया।"
      };
    }
  } catch (err) {
    return {
      ok: false,
      dbDeleted: false,
      removedPaths: [],
      failedPaths: [],
      error: err instanceof Error ? `Session check error: ${err.message}` : "Session check failed."
    };
  }

  // 1) Delete DB row and explicitly SELECT deleted id to detect silent RLS 0-row deletes
  try {
    const { data: deletedRows, error: dbErr } = await client
      .from("videos")
      .delete()
      .eq("id", video.id)
      .eq("user_id", sessionUid)
      .select("id");

    if (dbErr) {
      return {
        ok: false,
        dbDeleted: false,
        removedPaths: [],
        failedPaths: [],
        error: formatDbDeleteError(dbErr)
      };
    }

    if (!Array.isArray(deletedRows) || deletedRows.length === 0) {
      return {
        ok: false,
        dbDeleted: false,
        removedPaths: [],
        failedPaths: [],
        error:
          "Database se 0 rows delete huin. Ho sakta hai videos table ki DELETE RLS policy block kar rahi ho, ya video pehle hi delete ho chuki ho. Supabase SQL Editor mein supabase/fix_video_delete_rls.sql run karein."
      };
    }
  } catch (err) {
    return {
      ok: false,
      dbDeleted: false,
      removedPaths: [],
      failedPaths: [],
      error: err instanceof Error ? `Delete error: ${err.message}` : "Database delete failed."
    };
  }

  // 2) Delete associated files from owner's own folder in Storage buckets
  const grouped = collectOwnedStoragePaths(video, sessionUid);
  const removedPaths: string[] = [];
  const failedPaths: string[] = [];
  const storageErrors: string[] = [];

  for (const bucket of ["videos", "thumbnails"] as const) {
    const paths = grouped[bucket];
    if (paths.length === 0) continue;
    try {
      const { error: rmErr } = await client.storage.from(bucket).remove(paths);
      if (rmErr) {
        for (const p of paths) failedPaths.push(`${bucket}/${p}`);
        storageErrors.push(`${bucket}: ${rmErr.message}`);
      } else {
        for (const p of paths) removedPaths.push(`${bucket}/${p}`);
      }
    } catch (err) {
      for (const p of paths) failedPaths.push(`${bucket}/${p}`);
      storageErrors.push(
        `${bucket}: ${err instanceof Error ? err.message : "Storage remove failed"}`
      );
    }
  }

  if (storageErrors.length > 0) {
    return {
      ok: true,
      dbDeleted: true,
      removedPaths,
      failedPaths,
      storageError: storageErrors.join(" | ")
    };
  }

  return {
    ok: true,
    dbDeleted: true,
    removedPaths,
    failedPaths
  };
}

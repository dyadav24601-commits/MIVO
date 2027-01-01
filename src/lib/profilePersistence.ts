// Pure, testable profile persistence helper with strict DB read-back verification.
// - Never silently drops missing database columns.
// - Never overwrites existing DB fields with empty/null values unless explicitly cleared.
// - Never calls onSaved or deletes old photos/banners until DB read-back confirms the new row.

export type ProfileSocialLinks = {
  instagram?: string;
  youtube?: string;
  twitter?: string;
};

export type EditableProfileData = {
  fullName: string;
  username: string;
  about: string;
  avatarUrl: string;
  bannerUrl?: string;
  websiteUrl?: string;
  socialLinks?: ProfileSocialLinks;
};

export type ProfileSaveErrorInfo = {
  message?: string;
  code?: string;
  details?: string;
} | null;

export type ProfileTableClient = {
  readProfile: (
    userId: string
  ) => Promise<{ data: Record<string, unknown> | null; error: ProfileSaveErrorInfo }>;
  upsertProfile: (
    row: Record<string, unknown>
  ) => Promise<{ error: ProfileSaveErrorInfo }>;
  updateAuthMetadata: (
    data: Record<string, unknown>
  ) => Promise<{ error: ProfileSaveErrorInfo }>;
  removeStorageFiles: (paths: string[]) => Promise<void>;
};

export type SaveProfileInput = {
  userId: string;
  initial: EditableProfileData;
  next: EditableProfileData;
  removedAvatar: boolean;
  removedBanner: boolean;
  newlyUploadedPaths: string[];
  hasNewAvatarUpload: boolean;
  hasNewBannerUpload: boolean;
  extractBucketPath: (url: string | null | undefined, userId: string) => string | null;
};

export type SaveProfileResult =
  | {
      ok: true;
      confirmed: EditableProfileData;
      authWarning?: string;
      deletedOldPaths: string[];
    }
  | {
      ok: false;
      errorMessage: string;
      missingColumn?: string;
      errorCode?: string;
      cleanedNewUploads: boolean;
    };

export function extractMissingColumnName(err: ProfileSaveErrorInfo): string | null {
  const msg = err?.message || "";
  if (!msg) return null;
  // PostgREST schema cache error: "Could not find the 'banner_url' column of 'profiles' in the schema cache"
  const pgrstMatch = msg.match(/could not find the ['"]?([a-zA-Z0-9_]+)['"]? column/i);
  if (pgrstMatch?.[1]) return pgrstMatch[1];
  // Postgres error: 'column "banner_url" of relation "profiles" does not exist'
  const pgMatch = msg.match(/column ['"]?([a-zA-Z0-9_]+)['"]?(?: of relation ['"]?[^'"]+['"]?)? does not exist/i);
  if (pgMatch?.[1]) return pgMatch[1];
  return null;
}

export function formatProfileSaveError(err: ProfileSaveErrorInfo): {
  message: string;
  missingColumn?: string;
  errorCode?: string;
} {
  const rawMsg = (err?.message || "").trim();
  const code = (err?.code || "").trim();
  const missingCol = extractMissingColumnName(err);

  if (missingCol) {
    return {
      message: `Database में "${missingCol}" column नहीं मिला। आपका पुराना डेटा सुरक्षित है — कृपया पहले database schema update करें। (${rawMsg})`,
      missingColumn: missingCol,
      errorCode: code || "MISSING_COLUMN"
    };
  }
  if (code === "23505" || /duplicate key|unique constraint/i.test(rawMsg)) {
    return {
      message: "यह Username पहले से किसी और के पास है। कोई दूसरा Username चुनें। आपका पुराना डेटा सुरक्षित है।",
      errorCode: code || "23505"
    };
  }
  if (code === "42501" || /row-level security|permission denied|not authorized|jwt/i.test(rawMsg)) {
    return {
      message: `Database permission नहीं मिली (${code || "RLS/Auth"})। आपका पुराना डेटा सुरक्षित है। कृपया दोबारा लॉगिन करके कोशिश करें या permissions जाँचें।`,
      errorCode: code || "42501"
    };
  }
  if (/failed to fetch|networkerror|timed?\s*out|load failed/i.test(rawMsg)) {
    return {
      message: "इंटरनेट या नेटवर्क दिक्कत की वजह से प्रोफ़ाइल सेव नहीं हुई। आपका पुराना डेटा सुरक्षित है — कृपया दोबारा कोशिश करें।",
      errorCode: code || "NETWORK"
    };
  }
  return {
    message: rawMsg
      ? `प्रोफ़ाइल सेव नहीं हुई: ${rawMsg}। आपका पुराना डेटा सुरक्षित है।`
      : "प्रोफ़ाइल सेव नहीं हुई। आपका पुराना डेटा सुरक्षित है।",
    errorCode: code || undefined
  };
}

function asTrimmedString(val: unknown): string {
  return typeof val === "string" ? val.trim() : "";
}

function asSocialLinks(val: unknown): ProfileSocialLinks {
  if (!val || typeof val !== "object" || Array.isArray(val)) return {};
  const obj = val as Record<string, unknown>;
  const out: ProfileSocialLinks = {};
  if (typeof obj.instagram === "string" && obj.instagram.trim()) out.instagram = obj.instagram.trim();
  if (typeof obj.youtube === "string" && obj.youtube.trim()) out.youtube = obj.youtube.trim();
  if (typeof obj.twitter === "string" && obj.twitter.trim()) out.twitter = obj.twitter.trim();
  return out;
}

function hasAnySocial(links?: ProfileSocialLinks): boolean {
  return Boolean(links?.instagram || links?.youtube || links?.twitter);
}

/**
 * Builds an explicit upsert payload that:
 * - Preserves existing DB values when the user left an optional field untouched/blank from an incomplete form.
 * - Clears a field ONLY when the user genuinely edited it from a non-empty initial value (or explicitly clicked Remove).
 */
export function buildSafeProfilePayload(
  userId: string,
  existingDb: Record<string, unknown> | null,
  initial: EditableProfileData,
  next: EditableProfileData,
  opts: {
    removedAvatar: boolean;
    removedBanner: boolean;
    hasNewAvatarUpload: boolean;
    hasNewBannerUpload: boolean;
  }
): Record<string, unknown> {
  const existingName = asTrimmedString(existingDb?.full_name);
  const existingUsername = asTrimmedString(existingDb?.username);
  const existingAbout =
    typeof existingDb?.about === "string"
      ? existingDb.about.trim()
      : typeof existingDb?.bio === "string"
        ? existingDb.bio.trim()
        : "";
  const existingAvatar = asTrimmedString(existingDb?.avatar_url);
  const existingBanner = asTrimmedString(existingDb?.banner_url);
  const existingWebsite = asTrimmedString(existingDb?.website_url);
  const existingSocial = asSocialLinks(existingDb?.social_links);

  const payload: Record<string, unknown> = {
    id: userId,
    full_name: next.fullName.trim() || existingName,
    updated_at: new Date().toISOString()
  };

  // Username: preserve existing DB username if both initial and next are empty
  const cleanUser = next.username.trim();
  const initUser = initial.username.trim();
  if (cleanUser) {
    payload.username = cleanUser;
  } else if (initUser && initUser !== cleanUser) {
    // User explicitly cleared an existing username
    payload.username = null;
  } else if (existingUsername) {
    payload.username = existingUsername;
  } else {
    payload.username = null;
  }

  // About / Bio
  const cleanAbout = next.about.trim();
  const initAbout = initial.about.trim();
  if (cleanAbout) {
    payload.about = cleanAbout;
  } else if (initAbout && initAbout !== cleanAbout) {
    payload.about = null;
  } else if (existingAbout) {
    payload.about = existingAbout;
  } else {
    payload.about = null;
  }

  // Avatar URL
  const cleanAvatar = next.avatarUrl.trim();
  if (opts.hasNewAvatarUpload && cleanAvatar) {
    payload.avatar_url = cleanAvatar;
  } else if (opts.removedAvatar) {
    payload.avatar_url = null;
  } else if (cleanAvatar) {
    payload.avatar_url = cleanAvatar;
  } else if (existingAvatar) {
    payload.avatar_url = existingAvatar;
  }

  // Banner URL
  const cleanBanner = (next.bannerUrl || "").trim();
  if (opts.hasNewBannerUpload && cleanBanner) {
    payload.banner_url = cleanBanner;
  } else if (opts.removedBanner) {
    payload.banner_url = null;
  } else if (cleanBanner) {
    payload.banner_url = cleanBanner;
  } else if (existingBanner) {
    payload.banner_url = existingBanner;
  }

  // Website URL
  const cleanWebsite = (next.websiteUrl || "").trim();
  const initWebsite = (initial.websiteUrl || "").trim();
  if (cleanWebsite) {
    payload.website_url = cleanWebsite;
  } else if (initWebsite && initWebsite !== cleanWebsite) {
    payload.website_url = null;
  } else if (existingWebsite) {
    payload.website_url = existingWebsite;
  }

  // Social links
  const cleanSocial = asSocialLinks(next.socialLinks);
  const initSocial = asSocialLinks(initial.socialLinks);
  if (hasAnySocial(cleanSocial)) {
    payload.social_links = cleanSocial;
  } else if (hasAnySocial(initSocial)) {
    payload.social_links = {};
  } else if (hasAnySocial(existingSocial)) {
    payload.social_links = existingSocial;
  } else {
    payload.social_links = {};
  }

  return payload;
}

export function rowToEditableProfile(
  row: Record<string, unknown>,
  fallback: EditableProfileData
): EditableProfileData {
  const fullName = asTrimmedString(row.full_name) || fallback.fullName.trim();
  const username = asTrimmedString(row.username);
  const about =
    typeof row.about === "string"
      ? row.about
      : typeof row.bio === "string"
        ? row.bio
        : "";
  const avatarUrl = asTrimmedString(row.avatar_url);
  const bannerUrl = asTrimmedString(row.banner_url);
  const websiteUrl = asTrimmedString(row.website_url);
  const socialLinks = asSocialLinks(row.social_links);
  return { fullName, username, about, avatarUrl, bannerUrl, websiteUrl, socialLinks };
}

/**
 * Full transactional-style profile save:
 * 1) Read existing DB row first (fail cleanly if read errors, never blindly overwrite).
 * 2) Write explicit safe payload to public.profiles (never silently drop missing columns).
 * 3) Read row back from public.profiles and confirm expected avatar_url / banner_url match.
 * 4) Only AFTER read-back succeeds: sync Auth metadata and remove replaced old storage files.
 */
export async function saveProfileSafely(
  client: ProfileTableClient,
  input: SaveProfileInput
): Promise<SaveProfileResult> {
  const cleanupNew = async (): Promise<boolean> => {
    if (input.newlyUploadedPaths.length === 0) return false;
    try {
      await client.removeStorageFiles(input.newlyUploadedPaths);
      return true;
    } catch {
      return false;
    }
  };

  // 1) Read existing row first so incomplete form state never wipes existing DB columns
  const pre = await client.readProfile(input.userId);
  if (pre.error) {
    const cleaned = await cleanupNew();
    const formatted = formatProfileSaveError(pre.error);
    return {
      ok: false,
      errorMessage: formatted.message,
      missingColumn: formatted.missingColumn,
      errorCode: formatted.errorCode,
      cleanedNewUploads: cleaned
    };
  }

  const existingRow = pre.data;
  const payload = buildSafeProfilePayload(
    input.userId,
    existingRow,
    input.initial,
    input.next,
    {
      removedAvatar: input.removedAvatar,
      removedBanner: input.removedBanner,
      hasNewAvatarUpload: input.hasNewAvatarUpload,
      hasNewBannerUpload: input.hasNewBannerUpload
    }
  );

  // 2) Write to public.profiles — NEVER silently drop columns on error
  const writeRes = await client.upsertProfile(payload);
  if (writeRes.error) {
    const cleaned = await cleanupNew();
    const formatted = formatProfileSaveError(writeRes.error);
    return {
      ok: false,
      errorMessage: formatted.message,
      missingColumn: formatted.missingColumn,
      errorCode: formatted.errorCode,
      cleanedNewUploads: cleaned
    };
  }

  // 3) Read the saved row BACK from public.profiles to prove persistence
  const verify = await client.readProfile(input.userId);
  if (verify.error || !verify.data) {
    const cleaned = await cleanupNew();
    const formatted = verify.error
      ? formatProfileSaveError(verify.error)
      : { message: "Database में प्रोफ़ाइल save की पुष्टि नहीं हुई। पुरानी फ़ोटो सुरक्षित रखी गई है।", errorCode: "READBACK_MISSING" };
    return {
      ok: false,
      errorMessage: formatted.message,
      missingColumn: formatted.missingColumn,
      errorCode: formatted.errorCode,
      cleanedNewUploads: cleaned
    };
  }

  const verifiedRow = verify.data;
  const verifiedAvatar = asTrimmedString(verifiedRow.avatar_url);
  const verifiedBanner = asTrimmedString(verifiedRow.banner_url);

  // Confirm newly uploaded URLs actually landed in the DB row before deleting old files
  if (input.hasNewAvatarUpload && input.next.avatarUrl.trim() && verifiedAvatar !== input.next.avatarUrl.trim()) {
    return {
      ok: false,
      errorMessage: "नई प्रोफ़ाइल फ़ोटो Database में confirm नहीं हुई। पुरानी फ़ोटो सुरक्षित रखी गई है।",
      errorCode: "AVATAR_VERIFY_MISMATCH",
      cleanedNewUploads: false
    };
  }
  if (input.hasNewBannerUpload && (input.next.bannerUrl || "").trim() && verifiedBanner !== (input.next.bannerUrl || "").trim()) {
    return {
      ok: false,
      errorMessage: "नया बैनर Database में confirm नहीं हुआ। पुराना बैनर सुरक्षित रखा गया है।",
      errorCode: "BANNER_VERIFY_MISMATCH",
      cleanedNewUploads: false
    };
  }

  const confirmed = rowToEditableProfile(verifiedRow, input.next);

  // 4) Sync Auth user_metadata ONLY after DB row is confirmed
  let authWarning: string | undefined;
  const authRes = await client.updateAuthMetadata({
    full_name: confirmed.fullName,
    username: confirmed.username || null,
    about: confirmed.about || null,
    avatar_url: confirmed.avatarUrl || null,
    banner_url: confirmed.bannerUrl || null,
    website_url: confirmed.websiteUrl || null,
    social_links: confirmed.socialLinks || {}
  });
  if (authRes.error) {
    authWarning = `प्रोफ़ाइल Database में सेव हो गई, लेकिन account metadata sync में समस्या आई: ${authRes.error.message || "unknown error"}`;
  }

  // 5) Delete replaced/removed old Storage files ONLY AFTER DB read-back confirmed the new state
  const oldAvatarUrl = asTrimmedString(existingRow?.avatar_url) || input.initial.avatarUrl.trim();
  const oldBannerUrl = asTrimmedString(existingRow?.banner_url) || (input.initial.bannerUrl || "").trim();
  const toDelete: string[] = [];

  if (oldAvatarUrl && oldAvatarUrl !== confirmed.avatarUrl) {
    const oldPath = input.extractBucketPath(oldAvatarUrl, input.userId);
    if (oldPath && !input.newlyUploadedPaths.includes(oldPath)) {
      toDelete.push(oldPath);
    }
  }
  if (oldBannerUrl && oldBannerUrl !== (confirmed.bannerUrl || "")) {
    const oldBannerPath = input.extractBucketPath(oldBannerUrl, input.userId);
    if (oldBannerPath && !input.newlyUploadedPaths.includes(oldBannerPath)) {
      toDelete.push(oldBannerPath);
    }
  }

  const deletedOldPaths: string[] = [];
  if (toDelete.length > 0) {
    try {
      await client.removeStorageFiles(toDelete);
      deletedOldPaths.push(...toDelete);
    } catch {
      // Non-fatal: DB already has the confirmed new profile
    }
  }

  return {
    ok: true,
    confirmed,
    authWarning,
    deletedOldPaths
  };
}

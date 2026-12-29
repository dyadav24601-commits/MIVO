// Browser-side helper for uploading videos, Shorts, audio, and thumbnails directly
// to IDrive e2 (S3-compatible) via authenticated presigned PUT URLs from /api/s3-upload.
// Server credentials are never exposed to the browser.

import { supabase } from "./supabase";

export type S3UploadFolder = "long" | "shorts" | "audio" | "thumbnails";

export type S3UploadResult = {
  publicUrl: string | null;
  key: string | null;
  error: { message: string } | null;
};

type PresignResponse = {
  uploadUrl?: string;
  publicUrl?: string;
  key?: string;
  contentType?: string;
  cacheControl?: string;
  acl?: string;
  signedHeaders?: string[];
  error?: string;
};

const EXT_TO_MIME: Record<string, string> = {
  mp4: "video/mp4",
  m4v: "video/mp4",
  webm: "video/webm",
  mov: "video/quicktime",
  "3gp": "video/3gpp",
  "3gpp": "video/3gpp",
  ogv: "video/ogg",
  mp3: "audio/mpeg",
  mpeg: "audio/mpeg",
  m4a: "audio/mp4",
  aac: "audio/aac",
  wav: "audio/wav",
  ogg: "audio/ogg",
  opus: "audio/opus",
  flac: "audio/flac",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  gif: "image/gif"
};

function inferContentType(file: Blob, fileName: string, folder: S3UploadFolder): string {
  const rawType = (file.type || "").split(";")[0].trim().toLowerCase();
  if (rawType && rawType !== "application/octet-stream") {
    if (rawType === "audio/mp3") return "audio/mpeg";
    if (rawType === "audio/x-m4a" || rawType === "audio/m4a") return "audio/mp4";
    if (rawType === "audio/x-wav") return "audio/wav";
    if (rawType === "image/jpg") return "image/jpeg";
    if (rawType === "video/x-m4v") return "video/mp4";
    if (folder === "audio" && rawType === "video/webm") return "audio/webm";
    return rawType;
  }

  const lower = fileName.toLowerCase();
  const dot = lower.lastIndexOf(".");
  if (dot !== -1) {
    const ext = lower.slice(dot + 1).replace(/[^a-z0-9]/g, "");
    if (folder === "audio" && ext === "webm") return "audio/webm";
    if (EXT_TO_MIME[ext]) return EXT_TO_MIME[ext];
  }

  if (folder === "audio") return "audio/mpeg";
  if (folder === "thumbnails") return "image/jpeg";
  return "video/mp4";
}

export async function uploadToIdriveS3(params: {
  folder: S3UploadFolder;
  file: Blob;
  fileName?: string;
  contentType?: string;
  onProgress?: (pct: number) => void;
}): Promise<S3UploadResult> {
  const { folder, file, onProgress } = params;
  const sb = supabase;
  if (!sb) {
    return { publicUrl: null, key: null, error: { message: "Supabase Auth configured नहीं है।" } };
  }

  const { data: sessionData, error: sessionErr } = await sb.auth.getSession();
  const token = sessionData?.session?.access_token;
  if (sessionErr || !token) {
    return {
      publicUrl: null,
      key: null,
      error: { message: "आपका login session expire हो गया है। कृपया दोबारा sign in करें।" }
    };
  }

  const rawName = (params.fileName || (file as File).name || `${folder}-${Date.now()}`).trim();
  const resolvedType = (params.contentType || inferContentType(file, rawName, folder))
    .split(";")[0]
    .trim()
    .toLowerCase();

  let presign: PresignResponse | null = null;
  try {
    const res = await fetch("/api/s3-upload", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`
      },
      body: JSON.stringify({
        folder,
        filename: rawName,
        contentType: resolvedType,
        size: file.size
      })
    });

    const data = (await res.json().catch(() => null)) as PresignResponse | null;
    if (!res.ok || !data?.uploadUrl || !data?.publicUrl || !data?.key) {
      return {
        publicUrl: null,
        key: null,
        error: {
          message:
            data?.error ||
            `S3 upload URL नहीं मिल सका (${res.status})। Vercel में IDRIVE_* environment variables चेक करें।`
        }
      };
    }
    presign = data;
  } catch (err) {
    return {
      publicUrl: null,
      key: null,
      error: {
        message:
          err instanceof Error
            ? `S3 upload API error: ${err.message}`
            : "S3 upload API से संपर्क नहीं हो सका।"
      }
    };
  }

  const signed = new Set((presign.signedHeaders || []).map(h => h.toLowerCase()));
  const finalContentType = presign.contentType || resolvedType;
  const isMedia = folder === "long" || folder === "shorts" || folder === "audio";

  const putResult = await new Promise<{ ok: boolean; status: number; message: string }>(resolve => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", presign!.uploadUrl!, true);

    if (signed.size === 0 || signed.has("content-type")) {
      xhr.setRequestHeader("Content-Type", finalContentType);
    }
    if (signed.has("cache-control") && presign?.cacheControl) {
      xhr.setRequestHeader("Cache-Control", presign.cacheControl);
    }
    if (signed.has("x-amz-acl") && presign?.acl) {
      xhr.setRequestHeader("x-amz-acl", presign.acl);
    }

    xhr.upload.onprogress = evt => {
      if (onProgress && evt.lengthComputable && evt.total > 0) {
        onProgress(Math.min(100, Math.round((evt.loaded / evt.total) * 100)));
      }
    };

    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        onProgress?.(100);
        resolve({ ok: true, status: xhr.status, message: "" });
      } else {
        let detail = `IDrive e2 upload failed (${xhr.status})`;
        const msgMatch = (xhr.responseText || "").match(/<Message>([^<]+)<\/Message>/i);
        if (msgMatch?.[1]) {
          detail = `IDrive e2 upload failed (${xhr.status}): ${msgMatch[1]}`;
        }
        resolve({ ok: false, status: xhr.status, message: detail });
      }
    };

    xhr.timeout = isMedia ? 300000 : 60000;
    xhr.onerror = () =>
      resolve({
        ok: false,
        status: 0,
        message: "IDrive e2 से नेटवर्क/CORS एरर आया। कृपया बकेट CORS सेटिंग और इंटरनेट चेक करें।"
      });
    xhr.ontimeout = () =>
      resolve({
        ok: false,
        status: 0,
        message: "Upload timed out. Please check your internet connection and try again."
      });
    xhr.onabort = () =>
      resolve({
        ok: false,
        status: 0,
        message: "Upload was cancelled or interrupted. Please try again."
      });

    xhr.send(file);
  });

  if (!putResult.ok) {
    return { publicUrl: null, key: null, error: { message: putResult.message } };
  }

  return { publicUrl: presign.publicUrl!, key: presign.key!, error: null };
}

// Browser-side helper for uploading videos, Shorts, audio, and thumbnails of any size
// directly to IDrive e2 (S3-compatible) via authenticated presigned URLs from /api/s3-upload.
// Uses fast single PUT for files under 100 MB and chunked S3 Multipart Upload (with
// per-chunk retry and real-time byte-level progress) for files 100 MB and larger.

import { supabase } from "./supabase";
import { optimizeMp4Faststart } from "./mp4Faststart";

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

type MultipartInitResponse = {
  uploadId?: string;
  key?: string;
  publicUrl?: string;
  contentType?: string;
  cacheControl?: string;
  acl?: string;
  partSize?: number;
  error?: string;
};

type MultipartPartResponse = {
  uploadUrl?: string;
  signedHeaders?: string[];
  error?: string;
};

type MultipartCompleteResponse = {
  publicUrl?: string;
  key?: string;
  error?: string;
};

const MULTIPART_THRESHOLD_BYTES = 100 * 1024 * 1024; // 100 MB (files under 100 MB use fast single presigned PUT)
const DEFAULT_PART_SIZE_BYTES = 10 * 1024 * 1024; // 10 MB
const SINGLE_PUT_MAX_S3_BYTES = 5 * 1024 * 1024 * 1024; // 5 GB S3 single-PUT ceiling
const MAX_CHUNK_RETRIES = 3;

const EXT_TO_MIME: Record<string, string> = {
  mp4: "video/mp4",
  m4v: "video/mp4",
  webm: "video/webm",
  mov: "video/quicktime",
  "3gp": "video/3gpp",
  "3gpp": "video/3gpp",
  ogv: "video/ogg",
  mkv: "video/x-matroska",
  m3u8: "application/vnd.apple.mpegurl",
  m4s: "video/iso.segment",
  ts: "video/mp2t",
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

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 KB";
  const kb = 1024;
  const mb = kb * 1024;
  const gb = mb * 1024;
  if (bytes >= gb) return `${(bytes / gb).toFixed(2)} GB`;
  if (bytes >= mb) return `${(bytes / mb).toFixed(bytes >= 100 * mb ? 0 : 1)} MB`;
  return `${Math.max(1, Math.round(bytes / kb))} KB`;
}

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

function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

async function callS3Api<T>(
  token: string,
  payload: Record<string, unknown>
): Promise<{ ok: boolean; status: number; data: T | null; errorMsg: string }> {
  try {
    const res = await fetch("/api/s3-upload", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`
      },
      body: JSON.stringify(payload)
    });
    const data = (await res.json().catch(() => null)) as (T & { error?: string }) | null;
    if (!res.ok) {
      return {
        ok: false,
        status: res.status,
        data,
        errorMsg: data?.error || `Upload could not start (${res.status}). Please try again.`
      };
    }
    return { ok: true, status: res.status, data, errorMsg: "" };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      data: null,
      errorMsg:
        err instanceof Error
          ? `Upload error: ${err.message}`
          : "Could not reach the upload server. Please check your internet connection."
    };
  }
}

function xhrPutBlob(params: {
  url: string;
  body: Blob;
  headers: Array<[string, string]>;
  onLoaded?: (loaded: number) => void;
}): Promise<{ ok: boolean; status: number; etag: string; message: string }> {
  return new Promise(resolve => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", params.url, true);
    for (const [k, v] of params.headers) {
      xhr.setRequestHeader(k, v);
    }

    xhr.upload.onprogress = evt => {
      if (params.onLoaded && evt.lengthComputable) {
        params.onLoaded(evt.loaded);
      }
    };

    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        const etag = (xhr.getResponseHeader("ETag") || xhr.getResponseHeader("etag") || "").trim();
        params.onLoaded?.(params.body.size);
        resolve({ ok: true, status: xhr.status, etag, message: "" });
      } else {
        let detail = `Upload failed (${xhr.status}). Please try again.`;
        const msgMatch = (xhr.responseText || "").match(/<Message>([^<]+)<\/Message>/i);
        if (msgMatch?.[1]) {
          detail = `Upload failed (${xhr.status}): ${msgMatch[1]}`;
        }
        resolve({ ok: false, status: xhr.status, etag: "", message: detail });
      }
    };

    // No timeout so large videos never fail mid-upload on slower mobile networks
    xhr.timeout = 0;
    xhr.onerror = () =>
      resolve({
        ok: false,
        status: 0,
        etag: "",
        message: "Network error during upload. Please check your internet connection and try again."
      });
    xhr.onabort = () =>
      resolve({
        ok: false,
        status: 0,
        etag: "",
        message: "Upload was cancelled or interrupted. Please try again."
      });

    xhr.send(params.body);
  });
}

async function uploadSinglePut(params: {
  token: string;
  folder: S3UploadFolder;
  file: Blob;
  rawName: string;
  resolvedType: string;
  onProgress?: (pct: number) => void;
}): Promise<S3UploadResult> {
  const { token, folder, file, rawName, resolvedType, onProgress } = params;
  const apiRes = await callS3Api<PresignResponse>(token, {
    action: "presign",
    folder,
    filename: rawName,
    contentType: resolvedType,
    size: file.size
  });

  const presign = apiRes.data;
  if (!apiRes.ok || !presign?.uploadUrl || !presign?.publicUrl || !presign?.key) {
    return { publicUrl: null, key: null, error: { message: apiRes.errorMsg || "Upload URL missing." } };
  }

  const signed = new Set((presign.signedHeaders || []).map(h => h.toLowerCase()));
  const headers: Array<[string, string]> = [
    ["Content-Type", presign.contentType || resolvedType]
  ];
  if (presign.cacheControl) {
    headers.push(["Cache-Control", presign.cacheControl]);
  }
  // Only send x-amz-acl as a header if it was signed as a header (otherwise it is already hoisted in query params)
  if (signed.has("x-amz-acl") && presign.acl) {
    headers.push(["x-amz-acl", presign.acl]);
  }

  const totalSize = file.size || 1;
  const putRes = await xhrPutBlob({
    url: presign.uploadUrl,
    body: file,
    headers,
    onLoaded: loaded => {
      if (onProgress) {
        onProgress(Math.min(100, Math.round((loaded / totalSize) * 100)));
      }
    }
  });

  if (!putRes.ok) {
    return { publicUrl: null, key: null, error: { message: putRes.message } };
  }
  onProgress?.(100);
  return { publicUrl: presign.publicUrl, key: presign.key, error: null };
}

async function uploadMultipartChunked(params: {
  token: string;
  folder: S3UploadFolder;
  file: Blob;
  rawName: string;
  resolvedType: string;
  onProgress?: (pct: number) => void;
  onStatus?: (msg: string) => void;
}): Promise<S3UploadResult & { missingEtagCors?: boolean }> {
  const { token, folder, file, rawName, resolvedType, onProgress, onStatus } = params;
  const initRes = await callS3Api<MultipartInitResponse>(token, {
    action: "multipart-init",
    folder,
    filename: rawName,
    contentType: resolvedType,
    size: file.size
  });

  const init = initRes.data;
  if (!initRes.ok || !init?.uploadId || !init?.key || !init?.publicUrl) {
    return {
      publicUrl: null,
      key: null,
      error: { message: initRes.errorMsg || "Failed to start large file upload." }
    };
  }

  const uploadId = init.uploadId;
  const key = init.key;
  const partSize = init.partSize && init.partSize > 0 ? init.partSize : DEFAULT_PART_SIZE_BYTES;
  const totalBytes = file.size;
  const totalParts = Math.max(1, Math.ceil(totalBytes / partSize));
  const completedParts: Array<{ PartNumber: number; ETag: string }> = [];

  const abortUpload = async () => {
    await callS3Api(token, { action: "multipart-abort", key, uploadId }).catch(() => {});
  };

  let uploadedBefore = 0;

  for (let partNumber = 1; partNumber <= totalParts; partNumber++) {
    const start = (partNumber - 1) * partSize;
    const end = Math.min(totalBytes, start + partSize);
    const chunk = file.slice(start, end);

    onStatus?.(`Uploading part ${partNumber}/${totalParts} (${formatFileSize(totalBytes)})...`);

    let partUploaded = false;
    let partEtag = "";
    let lastError = "Chunk upload failed.";

    for (let attempt = 1; attempt <= MAX_CHUNK_RETRIES; attempt++) {
      const partUrlRes = await callS3Api<MultipartPartResponse>(token, {
        action: "multipart-part",
        key,
        uploadId,
        partNumber
      });
      const partUrl = partUrlRes.data?.uploadUrl;
      if (!partUrlRes.ok || !partUrl) {
        lastError = partUrlRes.errorMsg || "Failed to prepare upload chunk.";
        if (attempt < MAX_CHUNK_RETRIES) await sleep(800 * attempt);
        continue;
      }

      const res = await xhrPutBlob({
        url: partUrl,
        body: chunk,
        headers: [],
        onLoaded: loaded => {
          if (onProgress && totalBytes > 0) {
            const overall = Math.min(99, Math.round(((uploadedBefore + loaded) / totalBytes) * 100));
            onProgress(overall);
          }
        }
      });

      if (res.ok) {
        if (!res.etag) {
          await abortUpload();
          return {
            publicUrl: null,
            key: null,
            missingEtagCors: true,
            error: { message: "Switching to direct upload..." }
          };
        }
        partEtag = res.etag;
        partUploaded = true;
        break;
      }

      lastError = res.message;
      // Do not waste retries on auth/permission failures (403)
      if (res.status === 403) {
        break;
      }
      if (attempt < MAX_CHUNK_RETRIES) {
        onStatus?.(`Retrying part ${partNumber}/${totalParts} (${attempt}/${MAX_CHUNK_RETRIES})...`);
        await sleep(1000 * attempt);
      }
    }

    if (!partUploaded || !partEtag) {
      await abortUpload();
      return {
        publicUrl: null,
        key: null,
        error: { message: `${lastError} (part ${partNumber}/${totalParts})` }
      };
    }

    uploadedBefore += chunk.size;
    completedParts.push({ PartNumber: partNumber, ETag: partEtag });
  }

  onStatus?.("Finalizing upload...");
  const completeRes = await callS3Api<MultipartCompleteResponse>(token, {
    action: "multipart-complete",
    key,
    uploadId,
    parts: completedParts
  });

  if (!completeRes.ok || !completeRes.data?.publicUrl) {
    await abortUpload();
    return {
      publicUrl: null,
      key: null,
      error: { message: completeRes.errorMsg || "Could not finalize upload." }
    };
  }

  onProgress?.(100);
  return {
    publicUrl: completeRes.data.publicUrl,
    key: completeRes.data.key || key,
    error: null
  };
}

export async function uploadToIdriveS3(params: {
  folder: S3UploadFolder;
  file: Blob;
  fileName?: string;
  contentType?: string;
  onProgress?: (pct: number) => void;
  onStatus?: (msg: string) => void;
}): Promise<S3UploadResult> {
  const { folder, file, onProgress, onStatus } = params;
  const sb = supabase;
  if (!sb) {
    return { publicUrl: null, key: null, error: { message: "Authentication is not configured." } };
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

  // Automatically move MP4 `moov` metadata atom to the front (+faststart) before uploading
  // so mobile players start streaming in <0.5s without seeking to the end of the file first.
  let uploadFile: Blob = file;
  if (folder === "long" || folder === "shorts") {
    onStatus?.("Optimizing video for instant startup...");
    const fast = await optimizeMp4Faststart(file, resolvedType, rawName);
    uploadFile = fast.file;
  }

  // Large files (>= 100 MB) use chunked S3 Multipart Upload with per-chunk retry
  if (uploadFile.size >= MULTIPART_THRESHOLD_BYTES) {
    const multiRes = await uploadMultipartChunked({
      token,
      folder,
      file: uploadFile,
      rawName,
      resolvedType,
      onProgress,
      onStatus
    });
    if (!multiRes.error || !multiRes.missingEtagCors) {
      return { publicUrl: multiRes.publicUrl, key: multiRes.key, error: multiRes.error };
    }
    // Seamless fallback if bucket CORS doesn't expose ETag yet (supports up to 5 GB single PUT)
    if (uploadFile.size <= SINGLE_PUT_MAX_S3_BYTES) {
      onStatus?.(`Uploading ${formatFileSize(uploadFile.size)}...`);
      return uploadSinglePut({ token, folder, file: uploadFile, rawName, resolvedType, onProgress });
    }
    return { publicUrl: null, key: null, error: multiRes.error };
  }

  return uploadSinglePut({ token, folder, file: uploadFile, rawName, resolvedType, onProgress });
}

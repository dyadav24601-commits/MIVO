// Temporary lightweight diagnostic logger for YouTube long video playback.
// Read-only telemetry: never modifies playback, network requests, or YouTube controls.

export type YtDiagEntry = {
  ts: string; // HH:MM:SS.mmm
  epochMs: number;
  event: string;
  videoId?: string;
  data?: Record<string, string | number | boolean | null | undefined>;
};

const STORAGE_KEY = "mivo_yt_diag_v1";
const MAX_ENTRIES = 200;

let entries: YtDiagEntry[] = loadStored();
let persistTimer: number | null = null;
const listeners = new Set<() => void>();

function loadStored(): YtDiagEntry[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.slice(-MAX_ENTRIES) : [];
  } catch {
    return [];
  }
}

function schedulePersist() {
  if (typeof window === "undefined") return;
  if (persistTimer !== null) return;
  persistTimer = window.setTimeout(() => {
    persistTimer = null;
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(entries.slice(-MAX_ENTRIES)));
    } catch {
      // Ignore quota/storage errors
    }
  }, 400);
}

function formatClock(d: Date): string {
  const pad = (n: number, len = 2) => String(n).padStart(len, "0");
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}.${pad(d.getMilliseconds(), 3)}`;
}

export function ytDiagStateName(code: number | null | undefined): string {
  if (code === -1) return "UNSTARTED(-1)";
  if (code === 0) return "ENDED(0)";
  if (code === 1) return "PLAYING(1)";
  if (code === 2) return "PAUSED(2)";
  if (code === 3) return "BUFFERING(3)";
  if (code === 5) return "CUED(5)";
  return `UNKNOWN(${String(code)})`;
}

export function logYtDiag(
  event: string,
  videoId?: string,
  data?: Record<string, string | number | boolean | null | undefined>,
  flushNow = false
): void {
  const now = new Date();
  const entry: YtDiagEntry = {
    ts: formatClock(now),
    epochMs: now.getTime(),
    event,
    ...(videoId ? { videoId } : {}),
    ...(data ? { data } : {})
  };
  entries.push(entry);
  if (entries.length > MAX_ENTRIES) {
    entries = entries.slice(-MAX_ENTRIES);
  }
  try {
    // eslint-disable-next-line no-console
    console.info("[MIVO-YT]", entry.ts, event, videoId || "", data || "");
  } catch {}
  if (flushNow && typeof window !== "undefined") {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(entries.slice(-MAX_ENTRIES)));
    } catch {}
  } else {
    schedulePersist();
  }
  listeners.forEach(fn => {
    try {
      fn();
    } catch {}
  });
}

export function getYtDiagEntries(): YtDiagEntry[] {
  return entries.slice();
}

export function clearYtDiag(): void {
  entries = [];
  if (typeof window !== "undefined") {
    try {
      window.localStorage.removeItem(STORAGE_KEY);
    } catch {}
  }
  listeners.forEach(fn => {
    try {
      fn();
    } catch {}
  });
}

export function subscribeYtDiag(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export function formatYtDiagReport(snapshot: Record<string, string | number | boolean | null | undefined>): string {
  const lines: string[] = [];
  lines.push("=== MIVO YouTube Diagnostic Log ===");
  lines.push(`Time: ${new Date().toISOString()}`);
  lines.push(`UA: ${typeof navigator !== "undefined" ? navigator.userAgent : "n/a"}`);
  lines.push(
    `Standalone: ${
      typeof window !== "undefined"
        ? Boolean(
            window.matchMedia?.("(display-mode: standalone)").matches ||
              (navigator as Navigator & { standalone?: boolean }).standalone
          )
        : false
    }`
  );
  lines.push("Snapshot:");
  Object.entries(snapshot).forEach(([k, v]) => {
    lines.push(`  ${k}: ${v ?? "null"}`);
  });
  lines.push(`Events (${entries.length}, newest first):`);
  for (let i = entries.length - 1; i >= 0; i--) {
    const e = entries[i];
    const dataStr = e.data
      ? " " +
        Object.entries(e.data)
          .filter(([, v]) => v !== undefined)
          .map(([k, v]) => `${k}=${String(v)}`)
          .join(" ")
      : "";
    lines.push(`[${e.ts}] ${e.event}${e.videoId ? ` (${e.videoId})` : ""}${dataStr}`);
  }
  return lines.join("\n");
}

if (typeof window !== "undefined") {
  (window as unknown as { __mivoYtDiag?: unknown }).__mivoYtDiag = {
    getEntries: getYtDiagEntries,
    clear: clearYtDiag,
    format: formatYtDiagReport
  };
}

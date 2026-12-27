export type AppLanguage = "en" | "hi";
export type QualityPref = "auto" | "higher" | "data_saver";
export type CaptionSize = "small" | "medium" | "large";

export type SavedAccount = {
  id: string;
  email: string;
  name: string;
  avatarUrl?: string;
  provider?: string;
  lastUsedAt: number;
};

export type StoredAccountSession = {
  access_token: string;
  refresh_token: string;
  expires_at?: number;
  updatedAt: number;
};

export type MivoSettings = {
  language: AppLanguage;
  restrictedMode: boolean;
  incognitoMode: boolean;
  remindBreakMin: number; // 0 = off, 15/30/60/90
  notifySubs: boolean;
  notifyComments: boolean;
  privacyLikedPrivate: boolean;
  privacySubsPrivate: boolean;
  experimentalFeatures: boolean;
  qualityPref: QualityPref;
  autoplayNext: boolean;
  inlineMute: boolean;
  captionsEnabled: boolean;
  captionsSize: CaptionSize;
  dataSaving: boolean;
  liveChatEnabled: boolean;
  accessibilityControls: boolean;
  payoutMethod: "upi" | "bank";
  upiId: string;
  bankHint: string;
  searchHistoryPaused: boolean;
  watchHistoryPaused: boolean;
};

export const DEFAULT_SETTINGS: MivoSettings = {
  language: "en",
  restrictedMode: false,
  incognitoMode: false,
  remindBreakMin: 0,
  notifySubs: true,
  notifyComments: true,
  privacyLikedPrivate: true,
  privacySubsPrivate: false,
  experimentalFeatures: false,
  qualityPref: "auto",
  autoplayNext: true,
  inlineMute: false,
  captionsEnabled: false,
  captionsSize: "medium",
  dataSaving: false,
  liveChatEnabled: true,
  accessibilityControls: false,
  payoutMethod: "upi",
  upiId: "",
  bankHint: "",
  searchHistoryPaused: false,
  watchHistoryPaused: false
};

const SETTINGS_KEY = "mivo_settings_v1";
const ACCOUNTS_KEY = "mivo_saved_accounts_v1";
const ACCOUNT_SESSIONS_KEY = "mivo_account_sessions_v1";
const WATCH_TIME_KEY = "mivo_daily_watch_sec_v1";

function loadSessionMap(): Record<string, StoredAccountSession> {
  try {
    const raw = localStorage.getItem(ACCOUNT_SESSIONS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, StoredAccountSession>)
      : {};
  } catch {
    return {};
  }
}

function saveSessionMap(map: Record<string, StoredAccountSession>): void {
  try {
    localStorage.setItem(ACCOUNT_SESSIONS_KEY, JSON.stringify(map));
  } catch {}
}

export function saveAccountSession(
  userId: string,
  email: string,
  session: { access_token: string; refresh_token: string; expires_at?: number }
): void {
  const accessToken = session?.access_token?.trim();
  const refreshToken = session?.refresh_token?.trim();
  if (!accessToken || !refreshToken) return;
  const entry: StoredAccountSession = {
    access_token: accessToken,
    refresh_token: refreshToken,
    expires_at: typeof session.expires_at === "number" ? session.expires_at : undefined,
    updatedAt: Date.now()
  };
  const map = loadSessionMap();
  if (userId) map[userId] = entry;
  const normEmail = email.trim().toLowerCase();
  if (normEmail) map[`email:${normEmail}`] = entry;
  saveSessionMap(map);
}

export function getAccountSession(userId: string, email?: string): StoredAccountSession | null {
  const map = loadSessionMap();
  const normEmail = (email || "").trim().toLowerCase();
  const candidate =
    (userId ? map[userId] : undefined) ||
    (normEmail ? map[`email:${normEmail}`] : undefined);
  if (
    !candidate ||
    typeof candidate.access_token !== "string" ||
    !candidate.access_token.trim() ||
    typeof candidate.refresh_token !== "string" ||
    !candidate.refresh_token.trim()
  ) {
    return null;
  }
  return candidate;
}

export function removeAccountSession(userId: string, email?: string): void {
  const map = loadSessionMap();
  let changed = false;
  if (userId && userId in map) {
    delete map[userId];
    changed = true;
  }
  const normEmail = (email || "").trim().toLowerCase();
  if (normEmail && `email:${normEmail}` in map) {
    delete map[`email:${normEmail}`];
    changed = true;
  }
  if (changed) saveSessionMap(map);
}

export function loadSettings(): MivoSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    const parsed = JSON.parse(raw);
    return { ...DEFAULT_SETTINGS, ...(parsed && typeof parsed === "object" ? parsed : {}) };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(next: MivoSettings): void {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(next));
    localStorage.setItem("mivo_autoplay_next", String(next.autoplayNext));
  } catch {}
}

export function loadSavedAccounts(): SavedAccount[] {
  try {
    const raw = localStorage.getItem(ACCOUNTS_KEY);
    if (!raw) return [];
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? arr.slice(0, 6) : [];
  } catch {
    return [];
  }
}

export function upsertSavedAccount(account: SavedAccount): SavedAccount[] {
  const existing = loadSavedAccounts().filter(a => a.id !== account.id && a.email !== account.email);
  const next = [{ ...account, lastUsedAt: Date.now() }, ...existing].slice(0, 6);
  try {
    localStorage.setItem(ACCOUNTS_KEY, JSON.stringify(next));
  } catch {}
  return next;
}

export function removeSavedAccount(id: string): SavedAccount[] {
  const current = loadSavedAccounts();
  const removed = current.find(a => a.id === id);
  const next = current.filter(a => a.id !== id);
  try {
    localStorage.setItem(ACCOUNTS_KEY, JSON.stringify(next));
  } catch {}
  removeAccountSession(id, removed?.email);
  return next;
}

function todayKey(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export function getTodayWatchMinutes(): number {
  try {
    const raw = localStorage.getItem(WATCH_TIME_KEY);
    if (!raw) return 0;
    const parsed = JSON.parse(raw);
    if (parsed?.day !== todayKey()) return 0;
    return Math.round(Number(parsed.sec || 0) / 60);
  } catch {
    return 0;
  }
}

export function addTodayWatchSeconds(sec: number): void {
  if (!Number.isFinite(sec) || sec <= 0) return;
  try {
    const raw = localStorage.getItem(WATCH_TIME_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    const day = todayKey();
    const prev = parsed?.day === day ? Number(parsed.sec || 0) : 0;
    localStorage.setItem(WATCH_TIME_KEY, JSON.stringify({ day, sec: prev + sec }));
  } catch {}
}

// Persistent in-app notifications, exact unread count, and honest Web Push helpers for MIVO.

export type NotificationType = "subscribe" | "new_video" | "comment" | "system";

export type AppNotification = {
  id: string;
  recipient_id: string;
  actor_id: string | null;
  type: NotificationType;
  title: string;
  body: string;
  video_id: string | null;
  channel_id: string | null;
  is_read: boolean;
  read_at: string | null;
  created_at: string;
};

export type FetchNotificationsResult =
  | {
      ok: true;
      items: AppNotification[];
      unreadCount: number;
    }
  | {
      ok: false;
      needsSql: boolean;
      error: string;
    };

export type PushSupportStatus = {
  browserSupportsNotifications: boolean;
  browserSupportsPush: boolean;
  permission: NotificationPermission | "unsupported";
  hasVapidKey: boolean;
  canEnableBackgroundPush: boolean;
  message: string;
};

export function isMissingNotificationsSqlError(err: { code?: string; message?: string } | null | undefined): boolean {
  if (!err) return false;
  const code = (err.code || "").trim();
  const msg = (err.message || "").trim();
  return (
    code === "42P01" ||
    code === "PGRST205" ||
    code === "42883" ||
    code === "PGRST202" ||
    /notifications|push_subscriptions|does not exist|could not find the table|schema cache/i.test(msg)
  );
}

export function getVapidPublicKey(): string {
  try {
    const env = (import.meta as unknown as { env?: Record<string, string | undefined> }).env;
    return (env?.VITE_VAPID_PUBLIC_KEY || env?.NEXT_PUBLIC_VAPID_PUBLIC_KEY || "").trim();
  } catch {
    return "";
  }
}

export function getPushSupportStatus(): PushSupportStatus {
  if (typeof window === "undefined") {
    return {
      browserSupportsNotifications: false,
      browserSupportsPush: false,
      permission: "unsupported",
      hasVapidKey: false,
      canEnableBackgroundPush: false,
      message: "Push notifications are only available in supported browsers."
    };
  }
  const hasNotif = "Notification" in window;
  const hasPush = "serviceWorker" in navigator && "PushManager" in window && hasNotif;
  const permission: NotificationPermission | "unsupported" = hasNotif
    ? Notification.permission
    : "unsupported";
  const hasVapidKey = Boolean(getVapidPublicKey());

  if (!hasNotif) {
    return {
      browserSupportsNotifications: false,
      browserSupportsPush: false,
      permission,
      hasVapidKey,
      canEnableBackgroundPush: false,
      message: "This browser does not support Web Push notifications. In-app notifications still work."
    };
  }
  if (!hasVapidKey) {
    return {
      browserSupportsNotifications: true,
      browserSupportsPush: hasPush,
      permission,
      hasVapidKey: false,
      canEnableBackgroundPush: false,
      message:
        "Background push requires VAPID keys (VITE_VAPID_PUBLIC_KEY on frontend + VAPID_PRIVATE_KEY sender on server). In-app notifications work right now."
    };
  }
  if (!hasPush) {
    return {
      browserSupportsNotifications: true,
      browserSupportsPush: false,
      permission,
      hasVapidKey: true,
      canEnableBackgroundPush: false,
      message: "Background push requires Service Worker PushManager support. In-app notifications still work."
    };
  }
  if (permission === "denied") {
    return {
      browserSupportsNotifications: true,
      browserSupportsPush: true,
      permission,
      hasVapidKey: true,
      canEnableBackgroundPush: false,
      message: "Notifications are blocked in your browser settings. Enable them to receive push alerts."
    };
  }
  return {
    browserSupportsNotifications: true,
    browserSupportsPush: true,
    permission,
    hasVapidKey: true,
    canEnableBackgroundPush: true,
    message:
      permission === "granted"
        ? "Push notifications are enabled on this device."
        : "Tap Enable to receive push alerts when MIVO is in the background."
  };
}

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(base64);
  const output = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) {
    output[i] = raw.charCodeAt(i);
  }
  return output;
}

export interface MinimalNotificationClient {
  from: (table: string) => {
    select: (cols: string, opts?: { count?: "exact"; head?: boolean }) => {
      eq: (col: string, val: unknown) => {
        eq: (col2: string, val2: unknown) => PromiseLike<{
          data: unknown;
          count?: number | null;
          error: { message: string; code?: string } | null;
        }>;
        order: (col2: string, opts?: { ascending?: boolean }) => {
          limit: (n: number) => PromiseLike<{
            data: unknown;
            error: { message: string; code?: string } | null;
          }>;
        };
      };
    };
    update: (vals: Record<string, unknown>) => {
      eq: (col: string, val: unknown) => {
        eq: (col2: string, val2: unknown) => PromiseLike<{
          error: { message: string; code?: string } | null;
        }>;
      };
    };
    delete: () => {
      eq: (col: string, val: unknown) => {
        eq: (col2: string, val2: unknown) => PromiseLike<{
          error: { message: string; code?: string } | null;
        }>;
      };
    };
    upsert: (
      vals: Record<string, unknown>,
      opts?: { onConflict?: string }
    ) => PromiseLike<{ error: { message: string; code?: string } | null }>;
  };
  rpc: (
    fn: string,
    args?: Record<string, unknown>
  ) => PromiseLike<{ data: unknown; error: { message: string; code?: string } | null }>;
}

export async function fetchNotifications(
  client: MinimalNotificationClient | null,
  userId: string | null,
  limit = 30
): Promise<FetchNotificationsResult> {
  if (!client || !userId) {
    return { ok: true, items: [], unreadCount: 0 };
  }
  try {
    const [listRes, unreadRes] = await Promise.all([
      client
        .from("notifications")
        .select("id,recipient_id,actor_id,type,title,body,video_id,channel_id,is_read,read_at,created_at")
        .eq("recipient_id", userId)
        .order("created_at", { ascending: false })
        .limit(limit),
      client
        .from("notifications")
        .select("id", { count: "exact", head: true })
        .eq("recipient_id", userId)
        .eq("is_read", false)
    ]);

    if (listRes.error) {
      return {
        ok: false,
        needsSql: isMissingNotificationsSqlError(listRes.error),
        error: listRes.error.message || "Could not load notifications."
      };
    }

    const items = Array.isArray(listRes.data) ? (listRes.data as AppNotification[]) : [];
    const exactUnread =
      !unreadRes.error && typeof unreadRes.count === "number"
        ? Math.max(0, unreadRes.count)
        : items.filter(n => !n.is_read).length;

    return { ok: true, items, unreadCount: exactUnread };
  } catch (err) {
    return {
      ok: false,
      needsSql: false,
      error: err instanceof Error ? err.message : "Could not load notifications."
    };
  }
}

export async function markNotificationRead(
  client: MinimalNotificationClient | null,
  userId: string | null,
  notificationId: string
): Promise<{ ok: boolean; error?: string }> {
  if (!client || !userId || !notificationId) return { ok: false };
  try {
    const { error } = await client
      .from("notifications")
      .update({ is_read: true, read_at: new Date().toISOString() })
      .eq("id", notificationId)
      .eq("recipient_id", userId);
    return error ? { ok: false, error: error.message } : { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Update failed." };
  }
}

export async function markAllNotificationsRead(
  client: MinimalNotificationClient | null,
  userId: string | null
): Promise<{ ok: boolean; error?: string }> {
  if (!client || !userId) return { ok: false };
  try {
    const rpcRes = await client.rpc("mark_all_notifications_read");
    if (!rpcRes.error) return { ok: true };
    const { error } = await client
      .from("notifications")
      .update({ is_read: true, read_at: new Date().toISOString() })
      .eq("recipient_id", userId)
      .eq("is_read", false);
    return error ? { ok: false, error: error.message } : { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Update failed." };
  }
}

export async function deleteNotification(
  client: MinimalNotificationClient | null,
  userId: string | null,
  notificationId: string
): Promise<{ ok: boolean; error?: string }> {
  if (!client || !userId || !notificationId) return { ok: false };
  try {
    const { error } = await client
      .from("notifications")
      .delete()
      .eq("id", notificationId)
      .eq("recipient_id", userId);
    return error ? { ok: false, error: error.message } : { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Delete failed." };
  }
}

/**
 * Registers Web Push subscription ONLY when browser PushManager AND `VITE_VAPID_PUBLIC_KEY`
 * are properly configured. Never pretends background push works when unconfigured.
 */
export async function enableWebPushOnDevice(
  client: MinimalNotificationClient | null,
  userId: string | null
): Promise<{ ok: boolean; message: string }> {
  const status = getPushSupportStatus();
  if (!client || !userId) {
    return { ok: false, message: "Please sign in first to enable push notifications." };
  }
  if (!status.hasVapidKey) {
    return { ok: false, message: status.message };
  }
  if (!status.browserSupportsPush) {
    return { ok: false, message: status.message };
  }

  try {
    const perm = await Notification.requestPermission();
    if (perm !== "granted") {
      return {
        ok: false,
        message: "Notification permission was denied. Enable it in browser settings to receive push alerts."
      };
    }

    const reg = await navigator.serviceWorker.ready;
    const vapidKey = getVapidPublicKey();
    let sub = await reg.pushManager.getSubscription();
    if (!sub) {
      const appServerKey = urlBase64ToUint8Array(vapidKey);
      sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: appServerKey.buffer as ArrayBuffer
      });
    }

    const json = sub.toJSON();
    const endpoint = json.endpoint || "";
    const p256dh = json.keys?.p256dh || "";
    const auth = json.keys?.auth || "";
    if (!endpoint || !p256dh || !auth) {
      return { ok: false, message: "Browser returned an incomplete push subscription." };
    }

    const { error } = await client.from("push_subscriptions").upsert(
      {
        user_id: userId,
        endpoint,
        p256dh,
        auth,
        user_agent: (navigator.userAgent || "").slice(0, 240),
        updated_at: new Date().toISOString()
      },
      { onConflict: "endpoint" }
    );

    if (error) {
      return {
        ok: false,
        message: isMissingNotificationsSqlError(error)
          ? "Run supabase/notifications_offline_counts.sql in Supabase first to store push endpoints."
          : `Could not save push subscription: ${error.message}`
      };
    }

    return {
      ok: true,
      message: "Device registered for push notifications. Background delivery requires your server push sender with VAPID_PRIVATE_KEY."
    };
  } catch (err) {
    return {
      ok: false,
      message: err instanceof Error ? err.message : "Could not enable push notifications."
    };
  }
}

export async function showBrowserNotificationIfPermitted(notif: Pick<AppNotification, "id" | "title" | "body" | "video_id" | "channel_id">): Promise<void> {
  if (typeof window === "undefined" || !("Notification" in window)) return;
  if (Notification.permission !== "granted") return;

  const targetUrl = notif.video_id ? `/?video=${encodeURIComponent(notif.video_id)}` : "/";
  const options: NotificationOptions = {
    body: notif.body || "Open MIVO to view.",
    icon: "/icon-192.png?v=2",
    badge: "/icon-192.png?v=2",
    tag: `mivo-notif-${notif.id}`,
    data: { url: targetUrl }
  };

  try {
    if ("serviceWorker" in navigator) {
      const reg = await navigator.serviceWorker.getRegistration();
      if (reg && typeof reg.showNotification === "function") {
        await reg.showNotification(notif.title || "MIVO", options);
        return;
      }
    }
    new Notification(notif.title || "MIVO", options);
  } catch {
    // Ignore restricted WebView notification errors
  }
}

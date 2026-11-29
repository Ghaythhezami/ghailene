"use client";

import { useEffect, useRef, useState } from "react";
import { AdminRequestError, adminRequest } from "./admin-api";

export type TeacherEvent = { type: "visit" | "feedback"; id?: string; title: string; body: string; count?: number; at: string };
export type RealtimeStatus = "connecting" | "live" | "offline";

/** WebSocket endpoint on the API host (Vercel rewrites cannot proxy WebSockets). */
function realtimeUrl() {
  const base = (process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000/api").replace(/\/$/, "");
  return /^https?:\/\//.test(base) ? `${base.replace(/^http/, "ws")}/realtime` : null;
}

/**
 * Teacher-only live channel. Each connection uses a fresh single-use ticket from the
 * authenticated API, reconnects with exponential backoff + jitter, and resumes
 * immediately when the device comes back online or the app returns to the foreground.
 */
export function useTeacherRealtime(enabled: boolean, onEvent: (event: TeacherEvent) => void, onUnauthorized: () => void) {
  const [status, setStatus] = useState<RealtimeStatus>("offline");
  const handlers = useRef({ onEvent, onUnauthorized });
  handlers.current = { onEvent, onUnauthorized };

  useEffect(() => {
    const url = realtimeUrl();
    if (!enabled || !url) return;
    let socket: WebSocket | null = null;
    let connecting = false;
    let stopped = false;
    let attempt = 0;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;

    function scheduleReconnect() {
      if (stopped) return;
      clearTimeout(retryTimer);
      const delay = Math.min(30_000, 1_000 * 2 ** attempt) * (0.5 + Math.random() / 2);
      attempt += 1;
      retryTimer = setTimeout(() => void connect(), delay);
    }

    async function connect() {
      if (stopped || socket || connecting) return;
      if (!navigator.onLine) { setStatus("offline"); return; }
      connecting = true;
      setStatus("connecting");
      try {
        const { ticket } = await adminRequest<{ ticket: string }>("/admin/notifications/ticket", { method: "POST" });
        if (stopped) return;
        const next = new WebSocket(`${url}?ticket=${encodeURIComponent(ticket)}`);
        socket = next;
        next.onopen = () => { attempt = 0; setStatus("live"); };
        next.onmessage = (message) => {
          try {
            const event = JSON.parse(String(message.data)) as TeacherEvent | { type: "hello" };
            if (event.type === "visit" || event.type === "feedback") handlers.current.onEvent(event);
          } catch (error) {
            console.warn("Ignoring malformed realtime message:", error);
          }
        };
        next.onclose = () => {
          if (socket === next) socket = null;
          setStatus("offline");
          scheduleReconnect();
        };
      } catch (error) {
        if (error instanceof AdminRequestError && error.status === 401) {
          stopped = true;
          handlers.current.onUnauthorized();
          return;
        }
        setStatus("offline");
        scheduleReconnect();
      } finally {
        connecting = false;
      }
    }

    function resume() {
      if (stopped || socket || connecting) return;
      attempt = 0;
      clearTimeout(retryTimer);
      void connect();
    }
    function onVisibility() { if (document.visibilityState === "visible") resume(); }

    window.addEventListener("online", resume);
    document.addEventListener("visibilitychange", onVisibility);
    void connect();
    return () => {
      stopped = true;
      clearTimeout(retryTimer);
      window.removeEventListener("online", resume);
      document.removeEventListener("visibilitychange", onVisibility);
      socket?.close(1000, "Teacher left");
      socket = null;
    };
  }, [enabled]);

  return status;
}

export function pushSupported() {
  return typeof window !== "undefined" && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
}

function base64UrlToBytes(value: string) {
  const padded = (value + "=".repeat((4 - (value.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/");
  return Uint8Array.from(atob(padded), (char) => char.charCodeAt(0));
}

function sameKey(current: ArrayBuffer | null | undefined, expected: Uint8Array) {
  if (!current) return false;
  const bytes = new Uint8Array(current);
  return bytes.length === expected.length && bytes.every((byte, index) => byte === expected[index]);
}

/** Registers this device for Web Push. Returns false when the server has no VAPID keys. */
export async function syncPushSubscription() {
  if (!pushSupported() || Notification.permission !== "granted") return false;
  const { publicKey } = await adminRequest<{ publicKey: string | null }>("/admin/notifications/push-key");
  if (!publicKey) return false;
  const serverKey = base64UrlToBytes(publicKey);
  await navigator.serviceWorker.register("/sw.js");
  const registration = await navigator.serviceWorker.ready;
  let subscription = await registration.pushManager.getSubscription();
  if (subscription && !sameKey(subscription.options.applicationServerKey, serverKey)) {
    await subscription.unsubscribe();
    subscription = null;
  }
  subscription ??= await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: serverKey });
  const json = subscription.toJSON();
  await adminRequest("/admin/notifications/push-subscription", {
    method: "POST",
    body: JSON.stringify({ endpoint: json.endpoint, keys: json.keys }),
  });
  return true;
}

/** Asks for permission (must run from a tap) and registers the device. */
export async function enablePushNotifications(): Promise<NotificationPermission | "unsupported"> {
  if (!pushSupported()) return "unsupported";
  const permission = await Notification.requestPermission();
  if (permission === "granted") await syncPushSubscription();
  return permission;
}

/** Stops push on this device; called before signing out so only signed-in teachers get alerts. */
export async function disablePushNotifications() {
  if (!pushSupported()) return;
  try {
    const registration = await navigator.serviceWorker.getRegistration();
    const subscription = await registration?.pushManager.getSubscription();
    if (!subscription) return;
    await adminRequest("/admin/notifications/push-subscription", {
      method: "DELETE",
      body: JSON.stringify({ endpoint: subscription.endpoint }),
    }).catch((error: unknown) => console.warn("Unable to remove push subscription on the server:", error));
    await subscription.unsubscribe();
  } catch (error) {
    console.warn("Unable to disable push notifications:", error);
  }
}

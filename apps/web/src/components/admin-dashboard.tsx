"use client";

import { ChangeEvent, FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { Bell, BellOff, BellRing, ChevronLeft, Image as ImageIcon, LogOut, MessageCircle, Palette, Quote, Save, Trash2, Upload, Users, X } from "lucide-react";
import { AdminRequestError, adminRequest } from "@/lib/admin-api";
import { compressImage } from "@/lib/compress-image";
import { PinLock } from "@/components/pin-lock";
import { QUOTE_THEMES, QUOTE_THEME_IDS } from "@/components/gallery-story";
import {
  disablePushNotifications, enablePushNotifications, pushSupported, syncPushSubscription, useTeacherRealtime,
  type TeacherEvent,
} from "@/lib/teacher-notifications";

/** Remembers on this device that the teacher has a saved session (the session itself is an HttpOnly cookie). */
const SESSION_HINT = "basmat-teacher-session";
/** Cleared when the app is closed, so reopening asks for the quick-access code. */
const UNLOCKED = "basmat-teacher-unlocked";
const PROMPT_DISMISSED = "basmat-notify-later";

type Phase = "checking" | "login" | "locked" | "ready";
type Toast = TeacherEvent & { key: number };
type NotificationRow = { id: string; type: "visit" | "feedback"; title: string; body: string; count: number | null; createdAt: string };

const whenFormatter = typeof Intl !== "undefined" ? new Intl.DateTimeFormat("ar", { dateStyle: "medium", timeStyle: "medium" }) : null;
function formatWhen(iso: string) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  try { return whenFormatter ? whenFormatter.format(date) : date.toLocaleString(); } catch { return date.toLocaleString(); }
}
function withoutGreeting(body: string) {
  return body.replace(/^مرحباً أستاذ غيلان،\s*/, "");
}

function readStorage(storage: "local" | "session", key: string) {
  try { return (storage === "local" ? localStorage : sessionStorage).getItem(key); } catch { return null; }
}
function writeStorage(storage: "local" | "session", key: string, value: string | null) {
  try {
    const target = storage === "local" ? localStorage : sessionStorage;
    if (value === null) target.removeItem(key); else target.setItem(key, value);
  } catch (error) {
    console.warn("Browser storage is unavailable:", error);
  }
}

type Category = { id: string; name: string; slug: string };
type Artwork = {
  id: string;
  title: string;
  description: string | null;
  quoteTheme: string | null;
  categoryId: string;
  sortOrder: number | null;
  images: Array<{ url: string; publicId: string; alt: string | null; sortOrder: number }>;
};
type UploadResult = { url: string; publicId: string };
type Feedback = { id: string; name: string; message: string; approved: boolean };

export default function AdminDashboard() {
  const [phase, setPhase] = useState<Phase>("checking");
  const authenticated = phase === "ready";
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [visitorCount, setVisitorCount] = useState<number | null>(null);
  const [history, setHistory] = useState<NotificationRow[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState(false);
  const historyCursor = useRef<string | null>(null);
  const historyDone = useRef(false);
  const historyListRef = useRef<HTMLDivElement>(null);
  const [notifyPrompt, setNotifyPrompt] = useState(false);
  const [notifyState, setNotifyState] = useState<NotificationPermission | "unsupported">("default");
  const [notifyPanel, setNotifyPanel] = useState(false);
  const [notifyBusy, setNotifyBusy] = useState(false);
  const [notifyMessage, setNotifyMessage] = useState("");
  const [pushSubscribed, setPushSubscribed] = useState<boolean | null>(null);
  const [serverNotify, setServerNotify] = useState<{ pushConfigured: boolean; emailConfigured: boolean } | null>(null);
  const notificationsOn = notifyState === "granted" && pushSubscribed === true;

  useEffect(() => {
    if (!notifyPanel) return;
    void loadHistory(true);
    function onKey(event: KeyboardEvent) { if (event.key === "Escape") setNotifyPanel(false); }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  // Refresh the list each time the panel opens; loadHistory is stable enough for this.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [notifyPanel]);

  function onHistoryScroll() {
    const list = historyListRef.current;
    if (!list || historyLoading || historyDone.current) return;
    if (list.scrollTop + list.clientHeight >= list.scrollHeight - 48) void loadHistory(false);
  }
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [categories, setCategories] = useState<Category[]>([]);
  const [artworks, setArtworks] = useState<Artwork[]>([]);
  const [feedback, setFeedback] = useState<Feedback[]>([]);
  const [editing, setEditing] = useState<Artwork | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [photo, setPhoto] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState("");
  const [uploadedPhoto, setUploadedPhoto] = useState<UploadResult | null>(null);
  const [uploading, setUploading] = useState(false);
  // "نبض الفن" can hold a typed art quote instead of a photo.
  const [formCategoryId, setFormCategoryId] = useState("");
  const [contentKind, setContentKind] = useState<"photo" | "quote">("photo");
  const [quoteText, setQuoteText] = useState("");
  const [quoteAuthor, setQuoteAuthor] = useState("");
  const [quoteBg, setQuoteBg] = useState("violet");
  const pulseSelected = categories.find((category) => category.id === formCategoryId)?.slug === "pulse";
  const quoteMode = pulseSelected && contentKind === "quote";

  useEffect(() => {
    const isQuote = Boolean(editing && !editing.images.length && editing.description);
    setFormCategoryId(editing?.categoryId ?? "");
    setContentKind(isQuote ? "quote" : "photo");
    setQuoteText(isQuote ? editing?.description ?? "" : "");
    setQuoteAuthor(isQuote ? editing?.title ?? "" : "");
    setQuoteBg(editing?.quoteTheme && QUOTE_THEME_IDS.includes(editing.quoteTheme) ? editing.quoteTheme : "violet");
  }, [editing]);

  useEffect(() => {
    if (!photo) { setPreviewUrl(""); return; }
    const url = URL.createObjectURL(photo);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [photo]);

  function clearPhoto() {
    setPhoto(null);
    setUploadedPhoto(null);
  }

  async function uploadPhoto(file: File) {
    setUploading(true); setError(""); setNotice("");
    try {
      if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > 10 * 1024 * 1024) {
        throw new Error("اختر صورة JPEG أو PNG أو WebP بحجم لا يتجاوز 10 ميغابايت.");
      }
      const upload = new FormData();
      upload.append("file", await compressImage(file));
      setUploadedPhoto(await adminRequest<UploadResult>("/admin/media/upload", { method: "POST", body: upload }));
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "تعذر رفع الصورة.");
    } finally { setUploading(false); }
  }

  function choosePhoto(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    setUploadedPhoto(null);
    setPhoto(file);
    void uploadPhoto(file);
  }

  const requireLogin = useCallback(() => {
    writeStorage("local", SESSION_HINT, null);
    writeStorage("session", UNLOCKED, null);
    setPhase("login");
  }, []);

  const load = useCallback(async () => {
    try {
      const [nextCategories, nextArtworks, nextFeedback] = await Promise.all([
        adminRequest<Category[]>("/admin/categories"),
        adminRequest<Artwork[]>("/admin/artworks"),
        adminRequest<Feedback[]>("/admin/feedback"),
      ]);
      setCategories(nextCategories);
      setArtworks(nextArtworks);
      setFeedback(nextFeedback);
    } catch (requestError) {
      if (requestError instanceof AdminRequestError && requestError.status === 401) requireLogin();
      else setError(requestError instanceof Error ? requestError.message : "تعذر تحميل بيانات لوحة الإدارة.");
    }
  }, [requireLogin]);

  // Saved session + already unlocked in this app session → straight in.
  // Saved session only → quick-access code (shown instantly, verified by the server).
  useEffect(() => {
    const hasSession = readStorage("local", SESSION_HINT) === "1";
    if (hasSession && readStorage("session", UNLOCKED) !== "1") { setPhase("locked"); return; }
    let active = true;
    void adminRequest("/auth/session").then(() => {
      if (!active) return;
      writeStorage("local", SESSION_HINT, "1");
      setPhase(hasSession ? "ready" : "locked");
    }).catch((requestError: unknown) => {
      if (!active) return;
      if (requestError instanceof AdminRequestError && requestError.status === 401) requireLogin();
      else {
        setError(requestError instanceof Error ? requestError.message : "تعذر الاتصال بالخادم.");
        setPhase(hasSession ? "locked" : "login");
      }
    });
    return () => { active = false; };
  }, [requireLogin]);

  useEffect(() => { if (authenticated) void load(); }, [authenticated, load]);

  const unlock = useCallback(async (pin: string): Promise<"ok" | "wrong" | "error"> => {
    try {
      await adminRequest("/auth/unlock", { method: "POST", body: JSON.stringify({ pin }) });
      writeStorage("session", UNLOCKED, "1");
      setError("");
      setPhase("ready");
      return "ok";
    } catch (requestError) {
      if (requestError instanceof AdminRequestError && requestError.status === 401) { requireLogin(); return "ok"; }
      if (requestError instanceof AdminRequestError && requestError.status === 403) return "wrong";
      return "error";
    }
  }, [requireLogin]);

  // Notifications: ask once per app session, and keep this device registered when already allowed.
  useEffect(() => {
    if (!authenticated) return;
    void adminRequest<{ pushConfigured: boolean; emailConfigured: boolean }>("/admin/notifications/status")
      .then(setServerNotify)
      .catch((statusError: unknown) => console.warn("Unable to read notification status:", statusError));
    if (!pushSupported()) { setNotifyState("unsupported"); return; }
    setNotifyState(Notification.permission);
    if (Notification.permission === "granted") {
      void syncPushSubscription()
        .then(setPushSubscribed)
        .catch((pushError: unknown) => { setPushSubscribed(false); console.warn("Unable to register push notifications:", pushError); });
    } else if (Notification.permission === "default" && readStorage("session", PROMPT_DISMISSED) !== "1") {
      setNotifyPrompt(true);
    }
  }, [authenticated]);

  async function turnOnNotifications() {
    setNotifyPrompt(false);
    setNotifyBusy(true); setNotifyMessage("");
    try {
      const result = await enablePushNotifications();
      setNotifyState(result);
      if (result === "granted") {
        const subscribed = await syncPushSubscription();
        setPushSubscribed(subscribed);
        setNotifyMessage(subscribed ? "تم تفعيل الإشعارات على هذا الجهاز." : "سُمح بالإشعارات، لكن الخادم غير مهيأ لإرسالها بعد.");
        if (subscribed) setNotice("تم تفعيل الإشعارات على هذا الجهاز.");
      } else if (result === "denied") {
        setNotifyMessage("تم رفض الإشعارات في المتصفح.");
      }
    } catch (pushError) {
      setPushSubscribed(false);
      setNotifyMessage(pushError instanceof Error ? `تعذر تفعيل الإشعارات: ${pushError.message}` : "تعذر تفعيل الإشعارات.");
    } finally { setNotifyBusy(false); }
  }

  async function sendTestNotification() {
    setNotifyBusy(true); setNotifyMessage("");
    try {
      const result = await adminRequest<{ pushConfigured: boolean; delivered: number }>("/admin/notifications/test", { method: "POST" });
      setNotifyMessage(!result.pushConfigured ? "الخادم غير مهيأ لإشعارات الهاتف بعد."
        : result.delivered ? "تم إرسال إشعار تجريبي، سيظهر خلال ثوانٍ." : "لا يوجد جهاز مسجّل. فعّل الإشعارات أولاً.");
    } catch (testError) {
      setNotifyMessage(testError instanceof Error ? testError.message : "تعذر إرسال الإشعار التجريبي.");
    } finally { setNotifyBusy(false); }
  }

  async function turnOffNotifications() {
    setNotifyBusy(true); setNotifyMessage("");
    await disablePushNotifications();
    setPushSubscribed(false);
    setNotifyMessage("تم إيقاف الإشعارات على هذا الجهاز.");
    setNotifyBusy(false);
  }

  function laterNotifications() {
    writeStorage("session", PROMPT_DISMISSED, "1");
    setNotifyPrompt(false);
  }

  const loadHistory = useCallback(async (reset: boolean) => {
    if (historyLoading && !reset) return;
    if (!reset && historyDone.current) return;
    setHistoryLoading(true);
    setHistoryError(false);
    const cursor = reset ? undefined : historyCursor.current ?? undefined;
    try {
      const params = new URLSearchParams({ limit: "20" });
      if (cursor) params.set("cursor", cursor);
      const page = await adminRequest<{ items: NotificationRow[]; nextCursor: string | null }>(`/admin/notifications/history?${params}`);
      historyCursor.current = page.nextCursor;
      historyDone.current = !page.nextCursor;
      setHistory((rows) => {
        const seen = new Set(reset ? [] : rows.map((row) => row.id));
        const merged = reset ? [] : [...rows];
        for (const row of page.items) if (!seen.has(row.id)) { seen.add(row.id); merged.push(row); }
        return merged;
      });
    } catch (loadError) {
      if (loadError instanceof AdminRequestError && loadError.status === 401) requireLogin();
      else setHistoryError(true);
    } finally {
      setHistoryLoading(false);
    }
  }, [historyLoading, requireLogin]);

  const onRealtime = useCallback((event: TeacherEvent) => {
    const key = Date.now() + Math.random();
    setToasts((items) => [{ ...event, key }, ...items].slice(0, 3));
    setTimeout(() => setToasts((items) => items.filter((item) => item.key !== key)), 7000);
    if (event.type === "visit" && typeof event.count === "number") setVisitorCount(event.count);
    if (event.type === "feedback") void load();
    if (event.id) {
      const row: NotificationRow = { id: event.id, type: event.type, title: event.title, body: event.body, count: event.count ?? null, createdAt: event.at };
      setHistory((rows) => (rows.some((item) => item.id === row.id) ? rows : [row, ...rows]));
    }
  }, [load]);
  const realtime = useTeacherRealtime(authenticated, onRealtime, requireLogin);

  async function login(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true); setError("");
    try {
      await adminRequest("/auth/login", { method: "POST", body: JSON.stringify({ email, password }) });
      writeStorage("local", SESSION_HINT, "1");
      writeStorage("session", UNLOCKED, "1");
      setPassword(""); setPhase("ready");
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "تعذر تسجيل الدخول.");
    } finally { setBusy(false); }
  }

  async function logout() {
    setBusy(true); setError("");
    try {
      await disablePushNotifications();
      await adminRequest("/auth/logout", { method: "POST" });
      requireLogin(); setArtworks([]); setEditing(null); clearPhoto(); setToasts([]);
      setHistory([]); historyCursor.current = null; historyDone.current = false; setNotifyPanel(false);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "تعذر إنهاء الجلسة.");
    } finally { setBusy(false); }
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    setBusy(true); setError(""); setNotice("");
    try {
      if (quoteMode) {
        const quotePayload = {
          title: quoteAuthor.trim(),
          description: quoteText.trim(),
          quoteTheme: quoteBg,
          categoryId: formCategoryId,
          sortOrder: Number(data.get("sortOrder")),
          ...(editing ? {} : { status: "PUBLISHED" }),
          ...(editing?.images.length ? { images: [] } : {}),
        };
        await adminRequest(`/admin/artworks${editing ? `/${editing.id}` : ""}`, {
          method: editing ? "PUT" : "POST", body: JSON.stringify(quotePayload),
        });
        setNotice(editing ? "تم تحديث الاقتباس." : "تمت إضافة الاقتباس.");
        setEditing(null); clearPhoto(); setQuoteText(""); setQuoteAuthor("");
        await load();
        return;
      }
      let images: Array<UploadResult & { alt: string; sortOrder: number }> | undefined;
      if (photo) {
        if (!uploadedPhoto) throw new Error("يجب رفع الصورة بنجاح قبل حفظ العمل.");
        images = [
          { url: uploadedPhoto.url, publicId: uploadedPhoto.publicId, alt: String(data.get("title")), sortOrder: 0 },
          ...(editing?.images.slice(1).map((image) => ({
            url: image.url, publicId: image.publicId, alt: image.alt ?? "", sortOrder: image.sortOrder,
          })) ?? []),
        ];
      }
      const payload = {
        title: String(data.get("title")).trim(),
        categoryId: String(data.get("categoryId")),
        sortOrder: Number(data.get("sortOrder")),
        ...(editing ? {} : { status: "PUBLISHED" }),
        ...(images ? { images } : {}),
        ...(editing && !editing.images.length && editing.description ? { description: "" } : {}),
      };
      await adminRequest(`/admin/artworks${editing ? `/${editing.id}` : ""}`, {
        method: editing ? "PUT" : "POST", body: JSON.stringify(payload),
      });
      setNotice(editing ? "تم تحديث العمل الفني." : "تمت إضافة العمل الفني.");
      setEditing(null); clearPhoto(); form.reset();
      await load();
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "تعذر حفظ العمل الفني.");
    } finally { setBusy(false); }
  }

  async function remove(artwork: Artwork) {
    if (!window.confirm(`هل تريد حذف «${artwork.title}»؟ لا يمكن التراجع عن هذا الإجراء.`)) return;
    setBusy(true); setError(""); setNotice("");
    try {
      await adminRequest(`/admin/artworks/${artwork.id}`, { method: "DELETE" });
      if (editing?.id === artwork.id) { setEditing(null); clearPhoto(); }
      await load();
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "تعذر إكمال العملية.");
    } finally { setBusy(false); }
  }

  async function moderate(item: Feedback, removeItem: boolean) {
    if (removeItem && !window.confirm("هل تريد حذف هذا الرأي؟")) return;
    setBusy(true); setError(""); setNotice("");
    try {
      await adminRequest(`/admin/feedback/${item.id}`, removeItem
        ? { method: "DELETE" }
        : { method: "PATCH", body: JSON.stringify({ approved: !item.approved }) });
      await load();
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "تعذرت مراجعة الرأي.");
    } finally { setBusy(false); }
  }

  if (phase === "checking") return <main className="pin-screen" aria-busy="true"><p className="pin-loading" role="status">جارٍ التحميل...</p></main>;

  if (phase === "locked") return <PinLock onSubmit={unlock} onUsePassword={requireLogin} />;

  if (phase === "login") return (
    <main className="admin-login">
      <a className="admin-brand" href="/"><span className="admin-brand-icon"><Palette size={22} /></span><span><strong>بصمة فن</strong></span></a>
      <form className="login-card" onSubmit={login}>
        <h1>تسجيل الدخول</h1>
        {error && <div className="admin-error" role="alert">{error}</div>}
        <label>البريد الإلكتروني<input type="email" autoComplete="username" value={email} onChange={(event) => setEmail(event.target.value)} required /></label>
        <label>كلمة المرور<input type="password" autoComplete="current-password" minLength={12} value={password} onChange={(event) => setPassword(event.target.value)} required /></label>
        <button className="admin-submit" type="submit" disabled={busy}>{busy ? "جارٍ التحقق..." : "تسجيل الدخول"} <ChevronLeft size={17} /></button>
      </form>
    </main>
  );

  return (
    <main className="simple-admin">
      <header className="simple-admin-header">
        <a href="/" className="simple-admin-brand"><Palette size={25} /> بصمة فن</a>
        <div className="teacher-status">
          <span className={`teacher-live is-${realtime}`} role="status">
            <i aria-hidden="true" />{realtime === "live" ? "متصل مباشرة" : realtime === "connecting" ? "جارٍ الاتصال..." : "غير متصل"}
          </span>
          {visitorCount !== null && <span className="teacher-visitors"><Users size={15} aria-hidden="true" /> {visitorCount} زائر</span>}
          <div className="teacher-bell-wrap">
            <button type="button" className={`teacher-bell ${notificationsOn ? "is-on" : ""}`} onClick={() => { setNotifyMessage(""); setNotifyPanel((open) => !open); }} aria-expanded={notifyPanel} aria-controls="notify-panel" aria-label="إعدادات الإشعارات">
              {notificationsOn ? <BellRing size={19} aria-hidden="true" /> : notifyState === "denied" || notifyState === "unsupported" ? <BellOff size={19} aria-hidden="true" /> : <Bell size={19} aria-hidden="true" />}
              {!notificationsOn && <i className="teacher-bell-dot" aria-hidden="true" />}
            </button>
            {notifyPanel && <>
              <button type="button" className="teacher-panel-scrim" aria-label="إغلاق" tabIndex={-1} onClick={() => setNotifyPanel(false)} />
              <section id="notify-panel" className="teacher-notify-panel" aria-labelledby="notify-panel-title">
                <div className="teacher-notify-head"><strong id="notify-panel-title">الإشعارات</strong><button type="button" onClick={() => setNotifyPanel(false)} aria-label="إغلاق"><X size={16} /></button></div>
                <ul className="teacher-notify-status">
                  <li className={notificationsOn ? "is-ok" : "is-off"}><Bell size={15} aria-hidden="true" />إشعارات هذا الجهاز: <b>{notificationsOn ? "مفعّلة" : notifyState === "denied" ? "محظورة" : notifyState === "unsupported" ? "غير مدعومة" : "غير مفعّلة"}</b></li>
                  <li className={realtime === "live" ? "is-ok" : "is-off"}><Users size={15} aria-hidden="true" />التنبيهات داخل الصفحة: <b>{realtime === "live" ? "متصلة" : "غير متصلة"}</b></li>
                  {serverNotify && <li className={serverNotify.emailConfigured ? "is-ok" : "is-off"}><MessageCircle size={15} aria-hidden="true" />تنبيهات البريد: <b>{serverNotify.emailConfigured ? "مفعّلة" : "غير مهيأة"}</b></li>}
                </ul>
                {serverNotify && !serverNotify.pushConfigured && <p className="teacher-notify-hint">إشعارات الهاتف غير مهيأة على الخادم بعد: أضف مفاتيح VAPID في إعدادات Render.</p>}
                {notifyState === "denied" && <p className="teacher-notify-hint">الإشعارات محظورة لهذا الموقع. افتح إعدادات المتصفح ← إعدادات الموقع ← الإشعارات ← السماح، ثم أعد فتح الصفحة.</p>}
                {notifyState === "unsupported" && <p className="teacher-notify-hint">هذا المتصفح لا يدعم الإشعارات. على iPhone: افتح الموقع في Safari ← مشاركة ← «إضافة إلى الشاشة الرئيسية»، ثم افتح التطبيق من الشاشة الرئيسية.</p>}
                <div className="teacher-notify-actions">
                  {(notifyState === "default" || (notifyState === "granted" && !notificationsOn)) && <button type="button" className="is-primary" disabled={notifyBusy} onClick={() => void turnOnNotifications()}><BellRing size={16} aria-hidden="true" /> تفعيل الإشعارات</button>}
                  {notificationsOn && <button type="button" className="is-primary" disabled={notifyBusy} onClick={() => void sendTestNotification()}>إرسال إشعار تجريبي</button>}
                  {notificationsOn && <button type="button" disabled={notifyBusy} onClick={() => void turnOffNotifications()}><BellOff size={16} aria-hidden="true" /> إيقاف على هذا الجهاز</button>}
                </div>
                <p className="teacher-notify-message" role="status">{notifyBusy ? "جارٍ التنفيذ..." : notifyMessage}</p>
                <div className="teacher-history-head"><strong>سجل الإشعارات</strong>{realtime === "live" && <span className="teacher-history-live"><i aria-hidden="true" />مباشر</span>}</div>
                <div className="teacher-history" ref={historyListRef} onScroll={onHistoryScroll}>
                  {history.length === 0 && !historyLoading && !historyError && <p className="teacher-history-empty">لا توجد إشعارات بعد. ستظهر هنا كل زيارة ورأي جديد مع وقته بالضبط.</p>}
                  <ul>
                    {history.map((row) => <li key={row.id} className={`is-${row.type}`}>
                      <span className="teacher-history-icon" aria-hidden="true">{row.type === "visit" ? <Users size={15} /> : <MessageCircle size={15} />}</span>
                      <div className="teacher-history-copy">
                        <strong>{row.type === "visit" ? "زيارة جديدة للمعرض" : "رأي جديد من زائر"}</strong>
                        <small>{withoutGreeting(row.body)}</small>
                        <time dateTime={row.createdAt}>{formatWhen(row.createdAt)}</time>
                      </div>
                    </li>)}
                  </ul>
                  {historyLoading && <p className="teacher-history-more">جارٍ التحميل...</p>}
                  {historyError && <button type="button" className="teacher-history-retry" onClick={() => void loadHistory(false)}>تعذر التحميل — إعادة المحاولة</button>}
                  {historyDone.current && history.length > 0 && !historyLoading && <p className="teacher-history-more">— نهاية السجل —</p>}
                </div>
              </section>
            </>}
          </div>
        </div>
        <button type="button" onClick={logout} disabled={busy || uploading}><LogOut size={18} /> تسجيل الخروج</button>
      </header>
      <div className="teacher-toasts" aria-live="polite">
        {toasts.map((toast) => <div key={toast.key} className={`teacher-toast is-${toast.type}`}>
          <span className="teacher-toast-icon" aria-hidden="true">{toast.type === "visit" ? <Users size={18} /> : <MessageCircle size={18} />}</span>
          <span className="teacher-toast-copy"><strong>{toast.title}</strong><small>{toast.body}</small></span>
          <button type="button" onClick={() => setToasts((items) => items.filter((item) => item.key !== toast.key))} aria-label="إغلاق"><X size={16} /></button>
        </div>)}
      </div>
      {notifyPrompt && <div className="teacher-prompt-backdrop" role="presentation">
        <section className="teacher-prompt" role="dialog" aria-modal="true" aria-labelledby="notify-title">
          <span className="teacher-prompt-icon" aria-hidden="true"><BellRing size={30} /></span>
          <h2 id="notify-title">تفعيل الإشعارات</h2>
          <p>مرحباً أستاذ غيلان، فعّل الإشعارات لتصلك تنبيهات عند كل زيارة جديدة للمعرض وعند كتابة الزوار لآرائهم، حتى عندما يكون التطبيق مغلقاً.</p>
          <div className="teacher-prompt-actions">
            <button type="button" className="admin-submit" onClick={() => void turnOnNotifications()}>تفعيل الإشعارات</button>
            <button type="button" className="teacher-prompt-later" onClick={laterNotifications}>لاحقاً</button>
          </div>
        </section>
      </div>}
      <section className="simple-admin-content">
        <h1>الأعمال الفنية</h1>
        {error && <div className="admin-error" role="alert">{error}</div>}
        {notice && <div className="admin-success" role="status">{notice}</div>}
        <form key={editing?.id ?? "new"} className="admin-panel edit-form" onSubmit={save}>
          <div className="panel-title"><h2>{editing ? "تعديل العمل الفني" : "إضافة عمل فني"}</h2>{editing && <button type="button" className="icon-button" disabled={busy || uploading} onClick={() => { setEditing(null); clearPhoto(); }} aria-label="إلغاء التعديل"><X size={18} /></button>}</div>
          <div className="form-grid">
            <label>القسم<select name="categoryId" value={formCategoryId} onChange={(event) => setFormCategoryId(event.target.value)} required><option value="" disabled>اختر القسم</option>{categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}</select></label>
            {pulseSelected && <div className="admin-kind-switch" role="radiogroup" aria-label="نوع المحتوى">
              <button type="button" role="radio" aria-checked={contentKind === "quote"} className={contentKind === "quote" ? "is-active" : ""} onClick={() => setContentKind("quote")}><Quote size={17} /> اقتباس فني</button>
              <button type="button" role="radio" aria-checked={contentKind === "photo"} className={contentKind === "photo" ? "is-active" : ""} onClick={() => setContentKind("photo")}><ImageIcon size={17} /> صورة</button>
            </div>}
            {quoteMode ? <>
              <label className="admin-quote-field">نص الاقتباس<textarea name="quote" value={quoteText} onChange={(event) => setQuoteText(event.target.value)} maxLength={300} rows={4} placeholder="مثال: الفن هو الكذبة التي تجعلنا ندرك الحقيقة." required /></label>
              <label>صاحب الاقتباس<input name="title" value={quoteAuthor} onChange={(event) => setQuoteAuthor(event.target.value)} maxLength={80} placeholder="مثال: بابلو بيكاسو" required /></label>
              <div className="admin-theme-field">
                <span className="admin-theme-label">خلفية الاقتباس</span>
                <div className="admin-theme-swatches" role="radiogroup" aria-label="خلفية الاقتباس">
                  {QUOTE_THEMES.map((theme) => <button key={theme.id} type="button" role="radio" aria-checked={quoteBg === theme.id} aria-label={theme.name} title={theme.name} className={`admin-swatch theme-${theme.id} ${quoteBg === theme.id ? "is-active" : ""}`} onClick={() => setQuoteBg(theme.id)}><span aria-hidden="true">“</span><em>{theme.name}</em></button>)}
                </div>
              </div>
            </> : <label>عنوان العمل<input name="title" defaultValue={editing?.title ?? ""} required /></label>}
            <label>ترتيب العرض<input type="number" name="sortOrder" min="0" step="1" defaultValue={editing?.sortOrder ?? 0} required /></label>
            {!quoteMode && <label className="upload-field"><Upload size={19} /><span>اختر صورة</span><input type="file" name="photo" accept="image/jpeg,image/png,image/webp" onChange={choosePhoto} disabled={busy || uploading} required={!editing?.images.length} /></label>}
          </div>
          {quoteMode && <div className="admin-quote-stage" aria-label="معاينة الاقتباس">
            <figure className={`art-quote-card theme-${quoteBg}`}>
              <span className="art-quote-mark" aria-hidden="true">“</span>
              <blockquote>{quoteText.trim() || "اكتب الاقتباس ليظهر هنا كما سيراه الزوار"}</blockquote>
              <figcaption>— {quoteAuthor.trim() || "صاحب الاقتباس"}</figcaption>
            </figure>
          </div>}
          {!quoteMode && (previewUrl || editing?.images[0]) && <div className="admin-photo-preview">
            <img src={previewUrl || editing?.images[0]?.url} alt="معاينة الصورة" />
            <div>
              <strong>معاينة الصورة</strong>
              <p role="status">{uploading ? "جارٍ تجهيز الصورة ورفعها إلى Cloudinary..." : uploadedPhoto ? "تم رفع الصورة، يمكنك حفظ العمل." : photo ? "لم يتم رفع الصورة." : "الصورة الحالية"}</p>
              {photo && !uploadedPhoto && !uploading && <button type="button" disabled={busy} onClick={() => void uploadPhoto(photo)}>إعادة محاولة الرفع</button>}
            </div>
          </div>}
          <button type="submit" disabled={busy || uploading || Boolean(!quoteMode && photo && !uploadedPhoto)} className="admin-submit"><Save size={16} />{busy ? "جارٍ الحفظ..." : editing ? "حفظ التعديلات" : quoteMode ? "إضافة الاقتباس" : "إضافة العمل"}</button>
        </form>
        <div className="simple-admin-list">
          {artworks.map((artwork) => <article key={artwork.id}>
            {artwork.images[0] ? <img src={artwork.images[0].url} alt="" /> : artwork.description ? <span className="admin-quote-thumb" aria-hidden="true">“</span> : null}
            {!artwork.images[0] && artwork.description
              ? <div><strong>«{artwork.description.length > 70 ? `${artwork.description.slice(0, 70)}…` : artwork.description}»</strong><small>{artwork.title} · {categories.find((category) => category.id === artwork.categoryId)?.name}</small></div>
              : <div><strong>{artwork.title}</strong><small>{categories.find((category) => category.id === artwork.categoryId)?.name}</small></div>}
            <button type="button" onClick={() => { clearPhoto(); setEditing(artwork); window.scrollTo({ top: 0, behavior: "smooth" }); }} disabled={busy || uploading}>تعديل</button>
            <button type="button" onClick={() => void remove(artwork)} disabled={busy || uploading} aria-label={`حذف ${artwork.title}`}><Trash2 size={18} /></button>
          </article>)}
        </div>
        <section className="simple-admin-list" aria-label="مراجعة آراء الزوار">
          <h2>آراء الزوار</h2>
          {feedback.length === 0 && <p>لا توجد آراء للمراجعة.</p>}
          {feedback.map((item) => <article key={item.id}>
            <div><strong>{item.name}</strong><span>{item.message}</span><small>{item.approved ? "منشور" : "غير منشور"}</small></div>
            <button type="button" disabled={busy} onClick={() => void moderate(item, false)}>{item.approved ? "رفض" : "نشر"}</button>
            <button type="button" disabled={busy} onClick={() => void moderate(item, true)}>حذف</button>
          </article>)}
        </section>
      </section>
    </main>
  );
}

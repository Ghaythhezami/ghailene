"use client";

import { FormEvent, useCallback, useEffect, useRef, useState } from "react";
import Image from "next/image";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { Send, Sparkles, X } from "lucide-react";
import { apiBase } from "@/lib/api-base";

const SEEN_KEY = "basmat-feedback-prompt";
const AFTER_INTRO_MS = 10_000;
const AFTER_GALLERY_MS = 20_000;

/**
 * Invites the visitor to leave an opinion once per session: 10s after the intro ends,
 * or 20s after entering the gallery, whichever comes first. It waits for any open
 * artwork/tool dialog to close, and the visitor can skip it.
 */
export function VisitorFeedbackPrompt({ introDone, galleryOpen, blocked }: {
  introDone: boolean;
  galleryOpen: boolean;
  blocked: boolean;
}) {
  const reduceMotion = useReducedMotion();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);
  const shown = useRef(false);
  const pending = useRef(false);
  const blockedRef = useRef(blocked);
  blockedRef.current = blocked;

  useEffect(() => {
    try { if (sessionStorage.getItem(SEEN_KEY)) shown.current = true; } catch { /* storage optional */ }
  }, []);

  const reveal = useCallback(() => {
    if (shown.current) return;
    if (blockedRef.current) { pending.current = true; return; }
    shown.current = true;
    pending.current = false;
    setOpen(true);
  }, []);

  useEffect(() => {
    if (!introDone || shown.current) return;
    const timer = window.setTimeout(reveal, AFTER_INTRO_MS);
    return () => window.clearTimeout(timer);
  }, [introDone, reveal]);

  useEffect(() => {
    if (!galleryOpen || shown.current) return;
    const timer = window.setTimeout(reveal, AFTER_GALLERY_MS);
    return () => window.clearTimeout(timer);
  }, [galleryOpen, reveal]);

  useEffect(() => {
    if (!blocked && pending.current) reveal();
  }, [blocked, reveal]);

  const dismiss = useCallback(() => {
    try { sessionStorage.setItem(SEEN_KEY, "1"); } catch { /* storage optional */ }
    setOpen(false);
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true); setError("");
    try {
      const response = await fetch(`${apiBase}/public/feedback`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        cache: "no-store",
        body: JSON.stringify({ name: name.trim(), message: message.trim() }),
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      try { sessionStorage.setItem(SEEN_KEY, "1"); } catch { /* storage optional */ }
      setDone(true);
      window.setTimeout(() => setOpen(false), 2200);
    } catch {
      setError("تعذّر إرسال رأيك، حاول مرة أخرى.");
    } finally { setBusy(false); }
  }

  return <AnimatePresence>
    {open && <motion.div className="feedback-prompt-backdrop" role="presentation"
      initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
      onClick={() => { if (!busy) dismiss(); }}>
      <motion.section className="feedback-prompt" role="dialog" aria-modal="true" aria-labelledby="feedback-prompt-title"
        initial={reduceMotion ? { opacity: 0 } : { opacity: 0, y: 26, scale: .94 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={reduceMotion ? { opacity: 0 } : { opacity: 0, y: 16, scale: .96 }}
        transition={{ duration: .4, ease: [0.22, 1, 0.36, 1] }}
        onClick={(event) => event.stopPropagation()}>
        <button className="feedback-prompt-close" type="button" onClick={dismiss} disabled={busy} aria-label="إغلاق"><X size={19} /></button>
        <div className="feedback-prompt-art" aria-hidden="true">
          <Image src="/assets/decorations/father-son-painting.webp" alt="" width={850} height={716} />
        </div>
        {done ? <div className="feedback-prompt-thanks" role="status">
          <span className="feedback-prompt-spark" aria-hidden="true"><Sparkles size={28} /></span>
          <strong>شكراً لمشاركتك! 🎨</strong>
          <p>رأيك يجعل معرضنا أجمل.</p>
        </div> : <>
          <div className="feedback-prompt-head">
            <span className="feedback-prompt-badge" aria-hidden="true"><Sparkles size={18} /></span>
            <h2 id="feedback-prompt-title">هل أعجبك معرضنا؟</h2>
            <p>شاركنا رأيك في دقيقة واحدة، أو تابع جولتك.</p>
          </div>
          <form className="feedback-prompt-form" onSubmit={submit}>
            <label className="sr-only" htmlFor="prompt-name">الاسم</label>
            <input id="prompt-name" value={name} onChange={(event) => setName(event.target.value)} placeholder="اسمك" maxLength={60} required />
            <label className="sr-only" htmlFor="prompt-message">رأيك</label>
            <textarea id="prompt-message" value={message} onChange={(event) => setMessage(event.target.value)} placeholder="ما أكثر شيء أعجبك في المعرض؟" maxLength={500} rows={3} required />
            {error && <p className="feedback-prompt-error" role="alert">{error}</p>}
            <div className="feedback-prompt-actions">
              <button type="submit" className="feedback-prompt-send" disabled={busy || !name.trim() || !message.trim()}><Send size={17} aria-hidden="true" /> {busy ? "جارٍ الإرسال..." : "إرسال رأيي"}</button>
              <button type="button" className="feedback-prompt-skip" onClick={dismiss} disabled={busy}>تخطّي</button>
            </div>
          </form>
        </>}
      </motion.section>
    </motion.div>}
  </AnimatePresence>;
}

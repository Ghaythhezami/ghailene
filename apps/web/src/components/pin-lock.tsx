"use client";

import { Palette } from "lucide-react";
import { useEffect, useRef, useState } from "react";

const PIN_LENGTH = 4;

/**
 * Quick-access code screen. One real numeric input sits over four visual boxes, so the
 * phone keyboard stays open, each digit lands in the next box, backspace and paste work
 * natively, and the code submits as soon as the fourth digit is typed.
 */
export function PinLock({ onSubmit, onUsePassword }: {
  onSubmit: (pin: string) => Promise<"ok" | "wrong" | "error">;
  onUsePassword: () => void;
}) {
  const [pin, setPin] = useState("");
  const [focused, setFocused] = useState(false);
  const [checking, setChecking] = useState(false);
  const [message, setMessage] = useState("");
  const [shake, setShake] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    inputRef.current?.focus();
    return () => { mounted.current = false; };
  }, []);

  useEffect(() => {
    if (pin.length !== PIN_LENGTH || checking) return;
    setChecking(true);
    setMessage("");
    void onSubmit(pin).then((result) => {
      if (!mounted.current || result === "ok") return;
      setMessage(result === "wrong" ? "الرمز غير صحيح، حاول مرة أخرى." : "تعذر الاتصال بالخادم، حاول مرة أخرى.");
      setShake((value) => value + 1);
      setPin("");
      setChecking(false);
      navigator.vibrate?.(120);
      inputRef.current?.focus();
    });
  // Submitting depends only on the typed code; onSubmit is stable for the lock's lifetime.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pin]);

  return <main className="pin-screen">
    <section className="pin-card" aria-labelledby="pin-title">
      <span className="pin-logo" aria-hidden="true"><Palette size={26} /></span>
      <h1 id="pin-title">الدخول السريع</h1>
      <p>أدخل رمز الدخول المكوّن من 4 أرقام</p>
      <label className={`pin-boxes ${shake ? "is-shaking" : ""}`} data-shake={shake % 2} dir="ltr">
        <input
          ref={inputRef}
          className="pin-input"
          value={pin}
          onChange={(event) => { if (!checking) setPin(event.target.value.replace(/\D/g, "").slice(0, PIN_LENGTH)); }}
          onFocus={(event) => { setFocused(true); event.target.setSelectionRange(pin.length, pin.length); }}
          onBlur={() => setFocused(false)}
          inputMode="numeric"
          pattern="[0-9]*"
          autoComplete="one-time-code"
          maxLength={PIN_LENGTH}
          readOnly={checking}
          aria-label="رمز الدخول السريع"
          aria-invalid={Boolean(message)}
          aria-describedby="pin-message"
        />
        {Array.from({ length: PIN_LENGTH }, (_, index) => <span
          key={index}
          aria-hidden="true"
          className={`pin-box ${index < pin.length ? "is-filled" : ""} ${focused && !checking && index === Math.min(pin.length, PIN_LENGTH - 1) ? "is-active" : ""}`}
        >{index < pin.length && <i />}</span>)}
      </label>
      <p id="pin-message" className="pin-message" role={message ? "alert" : "status"}>{checking ? "جارٍ التحقق..." : message}</p>
      <button type="button" className="pin-alt" onClick={onUsePassword}>الدخول بكلمة المرور</button>
    </section>
  </main>;
}

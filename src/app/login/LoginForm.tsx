"use client";

import { useState } from "react";
import { getBrowserClient } from "@/lib/supabase/browser";

const ERRORS: Record<string, string> = {
  "Invalid login credentials": "אימייל או סיסמה שגויים",
  "Email not confirmed": "צריך לאשר את האימייל דרך הקישור שנשלח אלייך",
  "User already registered": "כבר קיים חשבון עם האימייל הזה",
};

export default function LoginForm() {
  const [mode, setMode] = useState<"login" | "signup">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMessage(null);
    const supabase = getBrowserClient();
    if (mode === "login") {
      const { error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) {
        setMessage(ERRORS[error.message] ?? error.message);
      } else {
        const next = new URLSearchParams(window.location.search).get("next");
        window.location.assign(next?.startsWith("/") ? next : "/dashboard");
        return;
      }
    } else {
      const { error } = await supabase.auth.signUp({
        email,
        password,
        options: { emailRedirectTo: `${window.location.origin}/auth/callback` },
      });
      setMessage(
        error
          ? (ERRORS[error.message] ?? error.message)
          : "נשלח אלייך מייל לאישור החשבון. אחרי האישור אפשר להתחבר.",
      );
    }
    setBusy(false);
  }

  return (
    <form onSubmit={submit} className="flex w-full flex-col gap-4">
      <label className="flex flex-col gap-1">
        <span>אימייל</span>
        <input
          type="email"
          required
          dir="ltr"
          autoComplete="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          className="rounded-lg border border-gray-300 bg-white px-3 py-2"
        />
      </label>
      <label className="flex flex-col gap-1">
        <span>סיסמה</span>
        <input
          type="password"
          required
          minLength={8}
          dir="ltr"
          autoComplete={mode === "login" ? "current-password" : "new-password"}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          className="rounded-lg border border-gray-300 bg-white px-3 py-2"
        />
      </label>
      <button
        disabled={busy}
        className="rounded-full bg-amber-600 py-2.5 font-semibold text-white hover:bg-amber-700 disabled:opacity-50"
      >
        {mode === "login" ? "התחברות" : "יצירת חשבון"}
      </button>
      {message && <p className="text-center text-sm text-gray-700">{message}</p>}
      <button
        type="button"
        onClick={() => setMode(mode === "login" ? "signup" : "login")}
        className="text-sm text-amber-700 underline"
      >
        {mode === "login" ? "אין לך חשבון? הרשמה למטפלים" : "יש לך חשבון? התחברות"}
      </button>
    </form>
  );
}

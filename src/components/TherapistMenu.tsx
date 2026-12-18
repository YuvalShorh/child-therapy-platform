"use client";

import { createContext, useEffect, useState } from "react";
import { ACTIVITIES, type Activity, type RoomView } from "@/lib/room-types";

/**
 * Where the current game puts its therapist-only settings (a DOM node inside
 * the menu). Games render into it with a portal, so the settings stay part of
 * the game's code but show up in the one menu.
 */
export const SettingsSlot = createContext<HTMLElement | null>(null);

type Props = {
  room: RoomView;
  /** Difference between the server clock and this computer's clock (ms). */
  clockSkew: number;
  busy: boolean;
  onShow: (activity: Activity) => void;
  onEnd: () => void;
  onSlot: (el: HTMLElement | null) => void;
};

// The therapist's side drawer: what is on screen, the current game's
// settings, the meeting clock and ending the meeting. The child never sees it.
export default function TherapistMenu({ room, clockSkew, busy, onShow, onEnd, onSlot }: Props) {
  const [open, setOpen] = useState(false);
  const [confirmEnd, setConfirmEnd] = useState(false);
  const current = ACTIVITIES.find((a) => a.id === room.activity);

  // Escape closes the drawer.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  return (
    <>
      {/* Always on screen: menu button + meeting clock */}
      <div className="fixed top-4 right-4 z-50 flex items-center gap-2">
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          aria-label="תפריט"
          aria-expanded={open}
          className="flex h-11 w-11 items-center justify-center rounded-full bg-white/90 text-xl text-gray-800 shadow-lg ring-1 ring-black/10 transition hover:scale-105 hover:bg-white"
        >
          ☰
        </button>
        <MeetingClock openedAt={room.openedAt} skew={clockSkew} className="rounded-full bg-black/55 px-3 py-1 text-sm text-white shadow" />
      </div>

      {/* Backdrop */}
      <div
        onClick={() => setOpen(false)}
        className={`fixed inset-0 z-50 bg-black/30 transition-opacity ${open ? "opacity-100" : "pointer-events-none opacity-0"}`}
      />

      {/* The drawer stays mounted when closed, so a game's settings keep their place. */}
      <aside
        aria-hidden={!open}
        inert={!open}
        className={`fixed inset-y-0 right-0 z-50 flex w-80 max-w-[90vw] flex-col gap-5 overflow-y-auto bg-white p-5 text-gray-800 shadow-2xl transition-transform duration-200 ${
          open ? "translate-x-0" : "translate-x-full"
        }`}
      >
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-bold">תפריט</h2>
          <button
            type="button"
            onClick={() => setOpen(false)}
            aria-label="לסגור"
            className="flex h-8 w-8 items-center justify-center rounded-full text-gray-500 hover:bg-gray-100"
          >
            ✕
          </button>
        </div>

        <div className="flex items-center justify-between rounded-xl bg-amber-50 px-3 py-2">
          <span className="text-sm text-amber-900">הפגישה פתוחה</span>
          <MeetingClock openedAt={room.openedAt} skew={clockSkew} className="text-lg font-semibold text-amber-900" />
        </div>

        <section className="flex flex-col gap-2">
          <h3 className="text-sm font-semibold text-gray-500">מה רואים על המסך</h3>
          <div className="grid grid-cols-2 gap-2">
            {ACTIVITIES.map((a) => {
              const active = a.id === room.activity;
              return (
                <button
                  key={a.id}
                  type="button"
                  disabled={busy || active}
                  onClick={() => onShow(a.id)}
                  aria-pressed={active}
                  className={`flex flex-col items-center gap-1 rounded-xl border-2 px-2 py-3 transition ${
                    active
                      ? "border-amber-500 bg-amber-50 font-semibold"
                      : "border-gray-200 hover:border-amber-300 hover:bg-amber-50/50 disabled:opacity-50"
                  }`}
                >
                  <span className="text-2xl">{a.icon}</span>
                  <span className="text-sm">{a.label}</span>
                </button>
              );
            })}
          </div>
          <p className="text-xs text-gray-500">המסך מתחלף אצל שניכם. משחק שעצר באמצע ממשיך מאותה נקודה.</p>
        </section>

        {/* The current game's own settings land here */}
        <section className={room.activity === "video" ? "hidden" : "flex flex-col gap-2"}>
          <h3 className="text-sm font-semibold text-gray-500">הגדרות {current?.label}</h3>
          <div ref={onSlot} />
        </section>

        <section className="mt-auto flex flex-col gap-2 border-t border-gray-100 pt-4">
          {confirmEnd ? (
            <>
              <span className="text-center text-sm">לסיים את הפגישה? השיחה תיסגר גם אצל המטופל/ת.</span>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={onEnd}
                  className="flex-1 rounded-full bg-red-600 px-3 py-2 font-semibold text-white hover:bg-red-700 disabled:opacity-50"
                >
                  כן, לסיים
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmEnd(false)}
                  className="flex-1 rounded-full border border-gray-300 px-3 py-2 hover:bg-gray-50"
                >
                  ביטול
                </button>
              </div>
            </>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmEnd(true)}
              className="rounded-full border-2 border-red-500 px-3 py-2 font-semibold text-red-600 hover:bg-red-50"
            >
              סיום פגישה
            </button>
          )}
        </section>
      </aside>
    </>
  );
}

/** Time since the therapist opened the room, ticking every second. */
function MeetingClock({ openedAt, skew, className }: { openedAt: string | null; skew: number; className?: string }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  if (!openedAt) return null;
  const secs = Math.max(0, Math.floor((now + skew - new Date(openedAt).getTime()) / 1000));
  const h = Math.floor(secs / 3600);
  const m = Math.floor((secs % 3600) / 60);
  const s = secs % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  const text = h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
  return (
    <span className={`tabular-nums ${className ?? ""}`} dir="ltr" title="כמה זמן הפגישה פתוחה">
      ⏱ {text}
    </span>
  );
}

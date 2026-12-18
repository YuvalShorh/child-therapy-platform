"use client";

// Small pieces shared by the card-table games.

import { type ReactNode, useLayoutEffect, useRef } from "react";

export type Point = { x: number; y: number };

/** Moves its content across the table from one point to another (board coordinates), then calls onDone. */
export function FlightPath({ from, to, onDone, children }: { from: Point; to: Point; onDone: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const done = useRef(onDone);
  useLayoutEffect(() => {
    done.current = onDone;
  });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const anim = el.animate(
      [
        { transform: "translate(-50%, -50%) scale(1) rotate(0deg)", opacity: 1 },
        { transform: `translate(calc(-50% + ${dx * 0.5}px), calc(-50% + ${dy * 0.5 - 40}px)) scale(1.25) rotate(-8deg)`, opacity: 1 },
        { transform: `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px)) scale(0.9) rotate(0deg)`, opacity: 0.2 },
      ],
      { duration: 900, easing: "ease-in-out" },
    );
    anim.onfinish = () => done.current();
    return () => anim.cancel();
  }, [from, to]);
  return (
    <div ref={ref} className="absolute" style={{ left: from.x, top: from.y, transform: "translate(-50%, -50%)" }}>
      {children}
    </div>
  );
}

export function IconButton({
  label,
  onClick,
  active,
  children,
}: {
  label: string;
  onClick: () => void;
  active?: boolean;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      className={`flex h-9 w-9 items-center justify-center rounded-full text-lg shadow transition hover:scale-110 ${
        active ? "bg-white text-gray-900" : "bg-black/25"
      }`}
    >
      {children}
    </button>
  );
}

/** A soft "card swish", made on the fly so there is no sound file to load. */
let audioCtx: AudioContext | null = null;
export function playCardSound() {
  try {
    audioCtx ??= new AudioContext();
    const ctx = audioCtx;
    const len = Math.floor(ctx.sampleRate * 0.18);
    const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len) ** 2;
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.setValueAtTime(2500, ctx.currentTime);
    filter.frequency.exponentialRampToValueAtTime(900, ctx.currentTime + 0.18);
    const gain = ctx.createGain();
    gain.gain.value = 0.25;
    src.connect(filter).connect(gain).connect(ctx.destination);
    src.start();
  } catch {
    // No sound available; the game works the same.
  }
}


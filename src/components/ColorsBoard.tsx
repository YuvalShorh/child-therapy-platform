"use client";

import { type RefObject, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { COLOR_INFO, COLORS, type Color, VALUE_NAME, cardName, parseCard } from "@/lib/colors/cards";
import type { ColorsAction, ColorsView } from "@/lib/colors/engine";
import type { Credential } from "@/lib/participant-types";
import { type PlayerId, opponentOf } from "@/lib/quartets/engine";
import { FlightPath, IconButton, type Point, playCardSound } from "./card-table";
import { SettingsSlot } from "./TherapistMenu";

type Props = {
  credential: Credential;
  names: Record<PlayerId, string>;
  /** Grows whenever the server says the game changed; we then refetch our view. */
  signal: number;
};

const ERRORS: Record<string, string> = {
  not_your_turn: "עכשיו לא התור שלך",
  game_over: "המשחק נגמר",
  not_in_hand: "הקלף הזה כבר לא אצלך",
  doesnt_fit: "הקלף הזה לא מתאים",
  pick_color_first: "קודם בוחרים צבע",
  deck_empty: "אין קלפים בקופה",
  nothing_to_send_back: "אי אפשר להחזיר את הקלף הזה עכשיו",
  therapist_only: "רק המטפל/ת יכול/ה",
};

// "צבעוני" at a real card table: pick a card from your hand and put it on
// the pile, or click the closed pile to draw. Nothing is played for you, and
// unless the therapist turns on checking, nobody stops a card that doesn't
// fit: the other side has to notice and send it back.
export default function ColorsBoard({ credential, names, signal }: Props) {
  const [view, setView] = useState<ColorsView | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const settingsSlot = useContext(SettingsSlot);
  const [muted, setMuted] = useState(() => typeof window !== "undefined" && localStorage.getItem("quartets-muted") === "1");
  const mutedRef = useRef(muted);
  const toggleMute = () => {
    const m = !mutedRef.current;
    mutedRef.current = m;
    setMuted(m);
    localStorage.setItem("quartets-muted", m ? "1" : "0");
  };

  const call = useCallback(
    async (body: Record<string, unknown>) => {
      const r = await fetch("/api/colors", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...credential, ...body }),
      });
      const data = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(data.error ?? String(r.status));
      return data as ColorsView;
    },
    [credential],
  );

  // Never let an older answer overwrite a newer one.
  const accept = useCallback((v: ColorsView) => {
    setView((cur) => (cur && v.seq < cur.seq ? cur : v));
  }, []);

  const refresh = useCallback(() => {
    call({ op: "view" })
      .then(accept)
      .catch(() => setError("לא הצלחנו לטעון את המשחק"));
  }, [call, accept]);

  useEffect(() => {
    refresh();
  }, [refresh, signal]);
  useEffect(() => {
    const onFocus = () => refresh();
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [refresh]);

  useEffect(() => {
    if (!error) return;
    const t = setTimeout(() => setError(null), 4000);
    return () => clearTimeout(t);
  }, [error]);

  async function send(body: Record<string, unknown>) {
    setBusy(true);
    setError(null);
    try {
      accept(await call(body));
      setSelected(null);
    } catch (e) {
      ownFlight.current = null;
      refresh(); // undo anything shown ahead of the server
      setError(ERRORS[(e as Error).message] ?? "משהו השתבש, אפשר לנסות שוב");
    } finally {
      setBusy(false);
    }
  }

  // Answer the click at once (the card flies, the sound plays); the server's
  // reply confirms it, or a refresh undoes it.
  const act = (action: ColorsAction) => {
    if (view && action.type === "play") {
      ownFlight.current = "play";
      launch(myHandRef, pileRef, action.cardId);
      const c = parseCard(action.cardId);
      setView({
        ...view,
        myHand: view.myHand.filter((id) => id !== action.cardId),
        discardTop: [...view.discardTop, action.cardId].slice(-4),
        color: c.color === "w" ? view.color : c.color,
      });
    } else if (view && action.type === "draw") {
      ownFlight.current = "draw";
      launch(deckRef, myHandRef, null);
      setView({ ...view, deckCount: Math.max(0, view.deckCount - 1) });
    }
    return send({ op: "act", action });
  };

  // --- Flying cards -------------------------------------------------------
  const boardRef = useRef<HTMLDivElement>(null);
  const deckRef = useRef<HTMLButtonElement>(null);
  const pileRef = useRef<HTMLButtonElement>(null);
  const myHandRef = useRef<HTMLDivElement>(null);
  const oppHandRef = useRef<HTMLDivElement>(null);
  const [flights, setFlights] = useState<{ id: number; from: Point; to: Point; cardId: string | null }[]>([]);
  const lastSeen = useRef<{ seq: number; key: string } | null>(null);
  const ownFlight = useRef<"play" | "draw" | null>(null);
  const flightId = useRef(0);

  const launch = useCallback(
    (from: RefObject<HTMLElement | null>, to: RefObject<HTMLElement | null>, cardId: string | null) => {
      const board = boardRef.current?.getBoundingClientRect();
      const a = from.current?.getBoundingClientRect();
      const b = to.current?.getBoundingClientRect();
      if (!board || !a || !b) return;
      const center = (r: DOMRect) => ({ x: r.left + r.width / 2 - board.left, y: r.top + r.height / 2 - board.top });
      const id = ++flightId.current;
      if (!mutedRef.current) playCardSound();
      setFlights((f) => [...f, { id, from: center(a), to: center(b), cardId }]);
    },
    [setFlights],
  );

  // Show the other side's moves (and my own moves made elsewhere) as flights.
  useEffect(() => {
    if (!view) return;
    const e = [...view.log].reverse().find((x) => x.kind !== "turn");
    const key = JSON.stringify([view.log.length, e]);
    const prev = lastSeen.current;
    lastSeen.current = { seq: view.seq, key };
    if (!prev || view.seq <= prev.seq || key === prev.key || !e) return;
    const me = view.me;
    if (e.kind === "play" || e.kind === "draw") {
      if (e.by === me && ownFlight.current === e.kind) {
        ownFlight.current = null;
        return;
      }
      if (e.kind === "play") launch(e.by === me ? myHandRef : oppHandRef, pileRef, e.cardId);
      else launch(deckRef, e.by === me ? myHandRef : oppHandRef, e.by === me ? (e.cardId ?? null) : null);
    } else if (e.kind === "back") {
      launch(pileRef, e.owner === me ? myHandRef : oppHandRef, e.cardId);
    }
  }, [view, launch]);

  if (!view) {
    return <div className="p-6 text-center text-gray-500">{error ?? "טוענים את המשחק…"}</div>;
  }

  const me = view.me;
  const other = opponentOf(me);
  const playing = view.status === "playing";
  const myTurn = playing && view.turn === me;
  const choosingNow = myTurn && view.choosingColor;
  const canDraw = myTurn && !view.choosingColor;
  const canPlay = myTurn && !view.choosingColor && !busy;
  const top = view.discardTop[view.discardTop.length - 1];
  const opponentLabel = names[other];
  const fresh = freshCardForMe(view, me);
  const lp = view.lastPlay;

  return (
    <div
      ref={boardRef}
      className="relative flex min-h-full flex-col gap-2 overflow-hidden rounded-2xl bg-gradient-to-b from-emerald-700 via-emerald-600 to-emerald-700 p-3 text-white shadow-inner"
    >
      {/* ---- The other player's side (top) ---- */}
      <div className="flex items-start justify-between gap-3">
        <PlayerBadge name={opponentLabel} count={view.opponentCardCount} active={playing && view.turn === other} />
        <div ref={oppHandRef} className="flex min-w-0 flex-1 justify-center">
          {view.opponentHand ? (
            <div className="flex flex-wrap justify-center gap-1 rounded-lg bg-white/15 p-1" title="הקלפים של המטופל/ת (רק את/ה רואה)">
              {view.opponentHand.map((id) => (
                <CardFace key={id} id={id} size="tiny" />
              ))}
            </div>
          ) : (
            <Fan count={view.opponentCardCount} />
          )}
        </div>
        <IconButton label={muted ? "להפעיל צלילים" : "להשתיק צלילים"} onClick={toggleMute}>
          {muted ? "🔇" : "🔊"}
        </IconButton>
      </div>

      {/* Therapist settings, shown in the side menu */}
      {me === "therapist" &&
        settingsSlot &&
        createPortal(
          <div className="flex flex-col gap-2 text-sm text-gray-800">
            <label className="flex cursor-pointer items-start gap-2">
              <input
                type="checkbox"
                className="mt-1"
                checked={view.autoCheck}
                disabled={busy}
                onChange={(e) => act({ type: "autoCheck", value: e.target.checked })}
              />
              <span>
                בדיקה אוטומטית
                <span className="block text-xs text-gray-500">
                  אפשר להניח רק קלף שמתאים. כשכבוי, כל אחד צריך לשים לב בעצמו ולהחזיר קלף שלא מתאים.
                </span>
              </span>
            </label>
            <label className="flex cursor-pointer items-center gap-2">
              <input
                type="checkbox"
                checked={view.showChildHand}
                disabled={busy}
                onChange={(e) => act({ type: "showChildHand", value: e.target.checked })}
              />
              לראות את הקלפים של {names.child}
            </label>
            {playing && view.turn === "child" && (
              <button
                type="button"
                disabled={busy}
                onClick={() => act({ type: "passTurn" })}
                className="rounded-full border border-gray-300 px-3 py-1 hover:bg-gray-50"
              >
                להעביר את התור אליי
              </button>
            )}
            <button
              type="button"
              disabled={busy}
              onClick={() => send({ op: "new" })}
              className="rounded-full border border-amber-500 px-3 py-1 text-amber-700 hover:bg-amber-50"
            >
              משחק חדש (חלוקה מחדש)
            </button>
          </div>,
          settingsSlot,
        )}

      {/* ---- Middle of the table: the closed pile and the open pile ---- */}
      <div className="flex flex-1 items-center justify-center gap-8">
        {/* Closed pile: click to draw */}
        <div className="relative">
          {canDraw && view.pendingDraw > 0 && (
            <span dir="ltr" className="absolute -top-3 -right-3 z-10 flex h-10 w-10 items-center justify-center rounded-full bg-rose-500 text-lg font-black shadow-lg ring-2 ring-white">
              +{view.pendingDraw}
            </span>
          )}
          <button
            ref={deckRef}
            type="button"
            disabled={!canDraw || busy}
            onClick={() => act({ type: "draw" })}
            className={`relative block rounded-xl p-2 transition ${canDraw ? "cursor-pointer hover:-translate-y-1" : "cursor-default"} ${
              canDraw && view.pendingDraw > 0 ? "animate-pulse ring-4 ring-rose-300" : ""
            }`}
            aria-label="לשלוף קלף מהקופה"
            title={`קופה (${view.deckCount})`}
          >
            <div className="relative">
              <div className="absolute top-1.5 left-1.5"><CardBack size="table" /></div>
              <div className="absolute top-0.5 left-0.5"><CardBack size="table" /></div>
              <div className="relative"><CardBack size="table" /></div>
            </div>
            <span className="absolute -bottom-1 left-1/2 -translate-x-1/2 rounded-full bg-black/40 px-2 text-xs">{view.deckCount}</span>
          </button>
        </div>

        {/* Open pile: the cards put down, the latest on top */}
        <div className="relative flex flex-col items-center gap-2">
          {selected && canPlay && (
            <span className="absolute -top-9 left-1/2 z-10 -translate-x-1/2 animate-bounce text-3xl" aria-hidden>
              👇
            </span>
          )}
          <button
            ref={pileRef}
            type="button"
            disabled={!selected || !canPlay}
            onClick={() => selected && act({ type: "play", cardId: selected })}
            aria-label={selected ? `להניח ${cardName(selected)}` : "הערימה הפתוחה"}
            className={`relative rounded-2xl p-2 transition ${selected && canPlay ? "cursor-pointer ring-4 ring-amber-300 hover:scale-105" : "cursor-default"}`}
          >
            <div className="relative h-44 w-32 lg:h-52 lg:w-36">
              {view.discardTop.map((id, i) => {
                const fromTop = view.discardTop.length - 1 - i;
                const tilt = ((hash(id) % 21) - 10) * (fromTop === 0 ? 0.4 : 1);
                return (
                  <div key={`${id}-${i}`} className="absolute inset-0" style={{ transform: `rotate(${tilt}deg)` }}>
                    <CardFace id={id} size="table" />
                  </div>
                );
              })}
            </div>
          </button>
          {/* The colour to follow (matters after "שנה צבע") */}
          <span
            className="flex items-center gap-1.5 rounded-full bg-black/30 px-3 py-0.5 text-sm"
            title="הצבע שמשחקים עכשיו"
          >
            <span className="h-4 w-4 rounded-full ring-2 ring-white" style={{ backgroundColor: COLOR_INFO[view.color].hex }} />
            {top && parseCard(top).color === "w" ? COLOR_INFO[view.color].name : null}
          </span>
        </div>

        {/* After "שנה צבע": the player picks the colour */}
        {choosingNow && (
          <div className="flex flex-col items-center gap-1 rounded-2xl bg-white/95 p-2 text-gray-800 shadow-lg">
            <span className="text-sm font-bold">איזה צבע?</span>
            <div className="grid grid-cols-2 gap-2">
              {COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  disabled={busy}
                  onClick={() => act({ type: "pickColor", color: c })}
                  aria-label={COLOR_INFO[c].name}
                  title={COLOR_INFO[c].name}
                  className="h-12 w-12 rounded-full shadow ring-2 ring-white transition hover:scale-110"
                  style={{ backgroundColor: COLOR_INFO[c].hex }}
                />
              ))}
            </div>
          </div>
        )}
        {playing && view.turn === other && view.choosingColor && (
          <span className="animate-pulse text-4xl" title={`${opponentLabel} בוחר/ת צבע`}>
            🎨
          </span>
        )}

        {/* Send the latest card back: "doesn't fit" (other side) or "oops" (my own) */}
        {lp && playing && (
          <button
            type="button"
            disabled={busy}
            onClick={() => act({ type: "sendBack" })}
            className={`flex flex-col items-center gap-0.5 rounded-full transition hover:scale-110 ${lp.by === me ? "opacity-70" : ""}`}
            title={lp.by === me ? "להחזיר את הקלף שלי ליד" : "הקלף לא מתאים, להחזיר"}
          >
            <span className={`flex h-11 w-11 items-center justify-center rounded-full text-xl shadow-lg ring-2 ring-white/70 ${lp.by === me ? "bg-black/30" : "bg-rose-500"}`}>
              ↩️
            </span>
            <span className="text-xs text-white/90">{lp.by === me ? "להחזיר" : "לא מתאים"}</span>
          </button>
        )}
      </div>

      {error && (
        <div className="absolute top-3 left-1/2 z-40 -translate-x-1/2 rounded-full bg-white px-3 py-1 text-sm text-red-600 shadow">
          {error}
        </div>
      )}

      {/* ---- My side (bottom) ---- */}
      <div className="flex flex-wrap items-end justify-between gap-3 md:flex-nowrap">
        <PlayerBadge name="את/ה" count={view.myHand.length} active={myTurn} />
        <div ref={myHandRef} className="order-last w-full min-w-0 md:order-none md:w-auto md:flex-1">
          <Hand
            cards={view.myHand}
            selected={selected}
            fresh={fresh}
            canPick={canPlay}
            onPick={(id) => setSelected((s) => (s === id ? null : id))}
          />
        </div>
      </div>

      {/* End of game */}
      {view.status === "finished" && (
        <div className="absolute inset-0 z-40 flex items-center justify-center bg-black/40 p-4">
          <div className="flex max-w-md flex-col items-center gap-3 rounded-3xl bg-white p-6 text-center text-gray-900 shadow-2xl">
            <div className="text-5xl">{view.winner === me ? "🏆" : "👏"}</div>
            <div className="text-2xl font-bold">{view.winner === me ? "ניצחת!" : `${opponentLabel} ניצח/ה!`}</div>
            {top && <CardFace id={top} size="table" />}
            <button
              type="button"
              disabled={busy}
              onClick={() => send({ op: "new" })}
              className="rounded-full bg-amber-400 px-6 py-2 text-lg font-bold text-amber-950 shadow hover:bg-amber-300"
            >
              משחק חדש 🌈
            </button>
            {lp && (
              <button type="button" disabled={busy} onClick={() => act({ type: "sendBack" })} className="text-sm text-gray-500 underline">
                ↩️ {lp.by === me ? "להחזיר את הקלף האחרון שלי" : "הקלף האחרון לא התאים"}
              </button>
            )}
          </div>
        </div>
      )}

      {/* Cards in flight */}
      <div className="pointer-events-none absolute inset-0 z-30">
        {flights.map((f) => (
          <FlightPath key={f.id} from={f.from} to={f.to} onDone={() => setFlights((all) => all.filter((x) => x.id !== f.id))}>
            {f.cardId ? <CardFace id={f.cardId} size="hand" /> : <CardBack size="hand" />}
          </FlightPath>
        ))}
      </div>
    </div>
  );
}

/** The card I just drew, or a card of mine that was sent back to me. */
function freshCardForMe(view: ColorsView, me: PlayerId): string | null {
  const e = [...view.log].reverse().find((x) => x.kind !== "turn");
  if (!e) return null;
  if (e.kind === "draw" && e.by === me) return e.cardId ?? null;
  if (e.kind === "back" && e.owner === me) return e.cardId;
  return null;
}

function hash(s: string) {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return Math.abs(h);
}

const SIZES = {
  tiny: "h-12 w-9 rounded border-2",
  hand: "h-36 w-24 rounded-xl border-4",
  table: "h-44 w-32 lg:h-52 lg:w-36 rounded-xl border-4",
} as const;

const SYMBOL: Record<string, string> = { stop: "✋", dir: "🔄", plus2: "+2" };
const RAINBOW = `conic-gradient(${COLOR_INFO.r.hex} 0 25%, ${COLOR_INFO.y.hex} 0 50%, ${COLOR_INFO.g.hex} 0 75%, ${COLOR_INFO.b.hex} 0)`;

/** Our own card look: a coloured card with a big white oval in the middle. */
function CardFace({ id, size }: { id: string; size: keyof typeof SIZES }) {
  const card = parseCard(id);
  const wild = card.color === "w";
  const bg = wild ? "#1f2937" : COLOR_INFO[card.color as Color].hex;
  const ink = wild ? "#1f2937" : COLOR_INFO[card.color as Color].dark;
  const mark = wild ? "🎨" : (SYMBOL[card.value] ?? card.value);
  const name = cardName(id);
  if (size === "tiny") {
    return (
      <div className={`flex items-center justify-center border-white font-black text-white shadow ${SIZES.tiny}`} style={{ background: wild ? RAINBOW : bg }} title={name}>
        <span dir="ltr" className="text-sm drop-shadow">{mark}</span>
      </div>
    );
  }
  const big = size === "table";
  return (
    <div
      className={`relative flex items-center justify-center overflow-hidden border-white shadow-md ${SIZES[size]}`}
      style={{ backgroundColor: bg }}
      title={name}
    >
      {/* Corner mark, like a real card: still visible when cards overlap in the hand */}
      <span dir="ltr" className={`absolute top-1 right-1.5 font-black leading-none text-white drop-shadow ${big ? "text-xl" : "text-base"}`}>{mark}</span>
      {(wild || card.value.length === 1) && (
        <span dir="ltr" className={`absolute bottom-1 left-1.5 rotate-180 font-black leading-none text-white drop-shadow ${big ? "text-xl" : "text-base"}`}>{mark}</span>
      )}
      <div
        className={`flex -rotate-12 items-center justify-center rounded-[50%] bg-white shadow-inner ${big ? "h-32 w-24 lg:h-40 lg:w-28" : "h-28 w-[4.5rem]"}`}
        style={wild ? { background: RAINBOW } : undefined}
      >
        <span
          dir="ltr"
          className={`rotate-12 font-black ${big ? "text-6xl lg:text-7xl" : "text-5xl"} ${wild ? "drop-shadow" : ""}`}
          style={{ color: ink, WebkitTextStroke: wild ? undefined : "1px rgba(0,0,0,0.15)" }}
        >
          {mark}
        </span>
      </div>
      {!wild && card.value.length > 1 && (
        <span className="absolute bottom-1 left-1/2 -translate-x-1/2 rounded-full bg-black/30 px-1.5 text-[11px] font-bold whitespace-nowrap text-white">
          {card.value === "plus2" ? "קח 2" : VALUE_NAME[card.value]}
        </span>
      )}
    </div>
  );
}

function CardBack({ size }: { size: "small" | "hand" | "table" }) {
  const cls = size === "small" ? "h-16 w-11 rounded-md border-2" : SIZES[size];
  return (
    <div className={`flex items-center justify-center border-white bg-indigo-900 shadow-md ${cls}`}>
      <div className={`rounded-full ring-2 ring-white/80 ${size === "small" ? "h-6 w-6" : "h-14 w-14"}`} style={{ background: RAINBOW }} />
    </div>
  );
}

/** The other player's hand: face-down cards in an upside-down fan. */
function Fan({ count }: { count: number }) {
  if (count === 0) return <span className="text-sm text-white/70">אין קלפים ביד</span>;
  const spread = Math.min(8, 40 / count);
  const overlap = count > 12 ? "-ms-8" : "-ms-6";
  return (
    <div className="flex pt-1">
      {Array.from({ length: count }).map((_, i) => {
        const tilt = (i - (count - 1) / 2) * spread;
        return (
          <div
            key={i}
            className={i > 0 ? overlap : ""}
            style={{ transform: `rotate(${tilt}deg) translateY(${-Math.abs(tilt) * 0.5}px)`, transformOrigin: "top center" }}
          >
            <CardBack size="small" />
          </div>
        );
      })}
    </div>
  );
}

function PlayerBadge({ name, count, active }: { name: string; count: number; active: boolean }) {
  return (
    <div className={`flex shrink-0 flex-col items-center rounded-xl px-3 py-1 text-center ${active ? "bg-amber-300 text-amber-950 shadow" : "bg-black/20"}`}>
      <span className="font-bold">{name}</span>
      <span className="text-xs">קלפים: {count}</span>
    </div>
  );
}

// My hand: one fan, like cards held in a real hand. Pointing at a card lifts
// it; clicking picks it (then click the open pile to put it down).
const CARD_W = 96;
const STEP = 50;

function Hand({
  cards,
  selected,
  fresh,
  canPick,
  onPick,
}: {
  cards: string[];
  selected: string | null;
  fresh: string | null;
  canPick: boolean;
  onPick: (id: string) => void;
}) {
  const [peek, setPeek] = useState<string | null>(null);
  const outer = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);

  // Never wrap: shrink the whole fan to fit instead.
  useLayoutEffect(() => {
    const o = outer.current;
    const i = inner.current;
    if (!o || !i) return;
    const fit = () => setScale(Math.min(1, (o.clientWidth - 16) / Math.max(1, i.scrollWidth)));
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(o);
    ro.observe(i);
    return () => ro.disconnect();
  }, []);

  const mid = (cards.length - 1) / 2;
  const tiltPer = cards.length > 1 ? Math.min(4, 24 / (cards.length - 1)) : 0;

  return (
    <div ref={outer} className="flex justify-center">
      <div
        ref={inner}
        className="flex items-end pt-8 pb-4"
        style={{ transform: scale < 1 ? `scale(${scale})` : undefined, transformOrigin: "center bottom" }}
      >
        {cards.length === 0 && <span className="text-sm text-white/70">אין קלפים ביד</span>}
        {cards.map((id, i) => {
          const pos = i - mid;
          const isSel = selected === id;
          const up = peek === id;
          const dip = mid > 0 ? 10 * (pos / mid) ** 2 : 0;
          const lift = isSel ? -30 : up ? -18 : 0;
          return (
            <button
              key={id}
              type="button"
              aria-disabled={!canPick}
              aria-pressed={isSel}
              aria-label={cardName(id)}
              onMouseEnter={() => setPeek(id)}
              onMouseLeave={() => setPeek((p) => (p === id ? null : p))}
              onClick={() => canPick && onPick(id)}
              style={{
                marginInlineStart: i > 0 ? STEP - CARD_W : 0,
                transform: `translateY(${dip + lift}px) rotate(${-pos * tiltPer}deg)${up || isSel ? " scale(1.08)" : ""}`,
                transformOrigin: "center bottom",
                zIndex: isSel ? 60 : up ? 50 : i,
              }}
              className={`relative rounded-xl transition-transform duration-150 ease-out ${
                isSel ? "ring-4 ring-amber-300" : fresh === id ? "ring-4 ring-lime-300" : ""
              } ${canPick ? "cursor-pointer" : "cursor-default"}`}
            >
              <CardFace id={id} size="hand" />
            </button>
          );
        })}
      </div>
    </div>
  );
}

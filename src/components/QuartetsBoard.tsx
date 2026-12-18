"use client";

import { type RefObject, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { type Card as CardT, getCard, getCategory } from "@/lib/quartets/cards";
import {
  type GameAction,
  type LogEntry,
  type PlayerId,
  type PlayerView,
  openCategories,
  opponentOf,
} from "@/lib/quartets/engine";
import type { Credential } from "@/lib/participant-types";
import { getBrowserClient } from "@/lib/supabase/browser";

type Props = {
  credential: Credential;
  sessionId: string;
  names: Record<PlayerId, string>;
};

const ERRORS: Record<string, string> = {
  not_your_turn: "עכשיו לא התור שלך",
  game_over: "המשחק נגמר",
  not_in_hand: "הקלף הזה כבר לא אצלך",
  deck_empty: "הקופה ריקה",
  not_a_quartet: "צריך 4 קלפים כדי להניח רביעייה",
  therapist_only: "רק המטפל/ת יכול/ה",
};

// A "real card table": the computer never decides for the players.
// The asker asks out loud, the other side chooses what to hand over or says
// "אין לי", and drawing, laying down and ending the turn are all clicks.
export default function QuartetsBoard({ credential, sessionId, names }: Props) {
  const [view, setView] = useState<PlayerView | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedCard, setSelectedCard] = useState<string | null>(null); // card I'm about to give
  // Card picker: "show" = show on screen what I asked; "check" = therapist
  // quietly checks whether the child really doesn't have it.
  const [picker, setPicker] = useState<null | "show" | "check">(null);
  const [checkResult, setCheckResult] = useState<{ cardId: string; has: boolean } | null>(null);
  const [checkSeq, setCheckSeq] = useState(0);
  const [pickerCat, setPickerCat] = useState<string | null>(null);

  const call = useCallback(
    async (body: Record<string, unknown>) => {
      const r = await fetch("/api/game", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...credential, ...body }),
      });
      const data = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(data.error ?? String(r.status));
      return data as PlayerView;
    },
    [credential],
  );

  // Never let an older answer overwrite a newer one.
  const accept = useCallback((v: PlayerView) => {
    setView((cur) => (cur && v.seq < cur.seq ? cur : v));
  }, []);

  const refresh = useCallback(() => {
    call({ op: "view" })
      .then(accept)
      .catch(() => setError("לא הצלחנו לטעון את המשחק"));
  }, [call, accept]);

  // Initial load + live updates: the server broadcasts "game changed" on the
  // session's channel and we refetch our own (private) view.
  useEffect(() => {
    refresh();
    const supabase = getBrowserClient();
    const channel = supabase
      .channel(`session:${sessionId}`)
      .on("broadcast", { event: "game" }, () => refresh())
      .subscribe();
    const onFocus = () => refresh();
    window.addEventListener("focus", onFocus);
    return () => {
      window.removeEventListener("focus", onFocus);
      supabase.removeChannel(channel);
    };
  }, [refresh, sessionId]);

  async function send(body: Record<string, unknown>) {
    setBusy(true);
    setError(null);
    try {
      accept(await call(body));
      setSelectedCard(null);
      setPicker(null);
      setPickerCat(null);
    } catch (e) {
      setError(ERRORS[(e as Error).message] ?? "משהו השתבש, אפשר לנסות שוב");
    } finally {
      setBusy(false);
    }
  }
  const act = (action: GameAction) => send({ op: "act", action });

  async function check(cardId: string) {
    setBusy(true);
    try {
      const r = await fetch("/api/game", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...credential, op: "check", cardId }),
      });
      const data = await r.json();
      if (!r.ok) throw new Error(data.error);
      setCheckResult({ cardId, has: Boolean(data.has) });
      setCheckSeq(view?.seq ?? 0);
      setPicker(null);
      setPickerCat(null);
    } catch {
      setError("הבדיקה לא הצליחה");
    } finally {
      setBusy(false);
    }
  }


  // --- Flying cards: when a card is handed over or drawn, both screens see
  // it travel across the table. ---------------------------------------------
  const boardRef = useRef<HTMLDivElement>(null);
  const deckRef = useRef<HTMLButtonElement>(null);
  const myHandRef = useRef<HTMLDivElement>(null);
  const oppHandRef = useRef<HTMLDivElement>(null);
  const [flights, setFlights] = useState<Flight[]>([]);
  const lastSeen = useRef<{ seq: number; key: string } | null>(null);

  useEffect(() => {
    if (!view) return;
    const e = [...view.log].reverse().find((x) => x.kind !== "turn");
    const key = JSON.stringify([view.log.length, e]);
    const prev = lastSeen.current;
    lastSeen.current = { seq: view.seq, key };
    if (!prev || view.seq <= prev.seq || key === prev.key || !e) return;
    const me = view.me;
    let from: RefObject<HTMLElement | null> | null = null;
    let to: RefObject<HTMLElement | null> | null = null;
    let cardId: string | null = null;
    if (e.kind === "give") {
      from = e.by === me ? myHandRef : oppHandRef;
      to = e.by === me ? oppHandRef : myHandRef;
      cardId = e.cardId;
    } else if (e.kind === "draw") {
      from = deckRef;
      to = e.by === me ? myHandRef : oppHandRef;
      cardId = e.by === me ? (e.cardId ?? null) : null;
    }
    const board = boardRef.current?.getBoundingClientRect();
    const a = from?.current?.getBoundingClientRect();
    const b = to?.current?.getBoundingClientRect();
    if (!board || !a || !b) return;
    const center = (r: DOMRect) => ({ x: r.left + r.width / 2 - board.left, y: r.top + r.height / 2 - board.top });
    const id = view.seq;
    setFlights((f) => [...f, { id, from: center(a), to: center(b), cardId }]);
  }, [view]);


  if (!view) {
    return <div className="p-6 text-center text-gray-500">{error ?? "טוענים את המשחק…"}</div>;
  }

  const me = view.me;
  const other = opponentOf(me);
  const playing = view.status === "playing";
  const myTurn = view.turn === me && playing;
  const beingAsked = view.turn === other && playing;
  const handByCat = groupByCategory(view.myHand);
  const canDraw = playing && view.deckCount > 0 && (myTurn || view.myHand.length === 0);
  const deckGlows = canDraw && (view.answer === "no" || view.myHand.length === 0);
  const fresh = freshCardForMe(view.log, me);
  // Therapist, "detect lies" on, the child just said "אין לי".
  const childSaidNo = me === "therapist" && view.detectLies && myTurn && view.answer === "no";
  const lie = view.lieCheck ?? (childSaidNo && checkResult && checkSeq === view.seq ? checkResult : null);

  return (
    <div
      ref={boardRef}
      className="relative flex min-h-full flex-col gap-2 overflow-hidden rounded-2xl bg-gradient-to-b from-emerald-700 via-emerald-600 to-emerald-700 p-3 text-white shadow-inner"
    >
      {/* ---- The other player's side (top) ---- */}
      <div className="flex items-start justify-between gap-3">
        <PlayerBadge name={names[other]} count={view.quartets[other].length} active={view.turn === other && playing} />
        <div ref={oppHandRef} className="flex min-w-0 flex-1 justify-center">
          {view.opponentHand ? (
            <div className="flex flex-wrap justify-center gap-1 rounded-lg bg-white/15 p-1" title="הקלפים של הילד/ה (רק את/ה רואה)">
              {view.opponentHand.map((id) => (
                <CardFace key={id} card={getCard(id)} tiny />
              ))}
            </div>
          ) : (
            <Fan count={view.opponentCardCount} />
          )}
        </div>
        <QuartetPiles cats={view.quartets[other]} />
      </div>

      {/* ---- Middle of the table: the pile + what is happening now ---- */}
      <div className="flex flex-1 items-center gap-3">
        <button
          ref={deckRef}
          type="button"
          disabled={!canDraw || busy}
          onClick={() => act({ type: "draw" })}
          className={`relative flex shrink-0 flex-col items-center gap-1 rounded-xl p-2 transition ${
            canDraw ? "cursor-pointer hover:-translate-y-1" : "cursor-default"
          } ${deckGlows ? "animate-pulse ring-4 ring-amber-300" : ""}`}
          aria-label="לשלוף קלף מהקופה"
        >
          {view.deckCount > 0 ? (
            <div className="relative">
              {view.deckCount > 2 && <div className="absolute top-1.5 left-1.5"><CardBack /></div>}
              {view.deckCount > 1 && <div className="absolute top-0.5 left-0.5"><CardBack /></div>}
              <div className="relative"><CardBack /></div>
            </div>
          ) : (
            <div className="h-28 w-20 rounded-md border-2 border-dashed border-white/40" />
          )}
          <span className={deckGlows ? "text-sm font-bold text-amber-200" : "text-xs text-white/80"}>
            {deckGlows ? "👆 לחץ/י כאן לשלוף" : `קופה (${view.deckCount})${canDraw ? " · לחץ/י לשלוף" : ""}`}
          </span>
        </button>

        <div className="flex min-w-0 flex-1 flex-col justify-center gap-2 rounded-2xl bg-white/95 p-3 text-center text-gray-800 shadow">
          <Status view={view} names={names} me={me} />

          {/* Buttons for whoever is asking */}
          {myTurn && (
            <div className="flex flex-wrap justify-center gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => setPicker((p) => (p === "show" ? null : "show"))}
                className="rounded-full border border-sky-500 px-3 py-1.5 text-sm text-sky-700 hover:bg-sky-50"
              >
                📝 להראות על המסך מה ביקשתי
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => act({ type: "endTurn" })}
                className="rounded-full bg-gray-700 px-4 py-1.5 text-sm font-semibold text-white hover:bg-gray-800"
              >
                לסיים את התור ⬅️
              </button>
            </div>
          )}

          {/* Therapist only: was the child's "אין לי" true? */}
          {childSaidNo && (
            <div className="self-center rounded-xl border border-dashed border-purple-400 bg-white px-3 py-1 text-sm">
              {lie ? (
                lie.has ? (
                  <span className="font-bold text-purple-800">
                    🤫 רק את/ה רואה: ל{names[other]} יש את {getCard(lie.cardId).name} {getCard(lie.cardId).emoji}
                  </span>
                ) : (
                  <span className="text-purple-800">✔️ נכון, אין ל{names[other]} {getCard(lie.cardId).name}</span>
                )
              ) : (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setPicker((p) => (p === "check" ? null : "check"))}
                  className="text-purple-800 underline"
                >
                  🤫 לבדוק בשקט אם באמת אין ל{names[other]}
                </button>
              )}
            </div>
          )}

          {/* Buttons for whoever is being asked */}
          {beingAsked && view.answer !== "no" && (
            <div className="flex flex-wrap justify-center gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => act({ type: "no" })}
                className="rounded-full bg-rose-500 px-5 py-2 text-lg font-bold text-white shadow hover:bg-rose-600"
              >
                אין לי! קח/י מהקופה 🙅
              </button>
            </div>
          )}
          {error && <div className="text-sm text-red-600">{error}</div>}
        </div>
      </div>

      {/* Picker: show on screen which card I asked for (helps young kids),
          or (therapist) quietly check what the child holds */}
      {myTurn && picker && (
        <div
          className={`rounded-xl border-2 border-dashed bg-white/95 p-2 text-gray-800 ${picker === "check" ? "border-purple-400" : "border-sky-400"}`}
        >
          {picker === "check" && (
            <div className="mb-1 text-center text-sm text-purple-800">
              איזה קלף ביקשת? (רק את/ה רואה את הבדיקה)
            </div>
          )}
          <div className="mb-1 flex flex-wrap justify-center gap-1">
            {openCategories(view).map((catId) => {
              const cat = getCategory(catId);
              return (
                <button
                  key={catId}
                  type="button"
                  onClick={() => setPickerCat(catId)}
                  className={`rounded-full px-3 py-1 text-sm text-white ${pickerCat === catId ? "ring-4 ring-sky-300" : ""}`}
                  style={{ backgroundColor: cat.color }}
                >
                  {cat.name}
                </button>
              );
            })}
          </div>
          {pickerCat && (
            <div className="flex flex-wrap justify-center gap-2">
              {getCategory(pickerCat).cards.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  disabled={busy}
                  onClick={() => (picker === "check" ? check(c.id) : act({ type: "request", cardId: c.id }))}
                  className="transition hover:-translate-y-1"
                >
                  <CardFace card={c} />
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ---- My side (bottom) ---- */}
      <div className="flex flex-col gap-2">
        {beingAsked && !selectedCard && (
          <div className="text-center text-sm text-white/90">
            יש לך את הקלף שביקשו? לחץ/י עליו ואז על &quot;להעביר&quot;
          </div>
        )}
        <div className="flex flex-wrap items-end justify-between gap-3 md:flex-nowrap">
          <PlayerBadge name="את/ה" count={view.quartets[me].length} active={myTurn} />
          {/* My hand: a fan per quartet group, a clear gap between groups */}
          <div
            ref={myHandRef}
            className="order-last flex w-full min-w-0 flex-wrap items-end justify-center gap-x-6 gap-y-3 pt-3 md:order-none md:w-auto md:flex-1"
          >
            {[...handByCat.entries()].map(([catId, cards]) => {
              const cat = getCategory(catId);
              return (
                <div key={catId} className="flex flex-col items-center gap-1">
                  <div className="flex">
                    {cards.map((c, i) => {
                      const selected = selectedCard === c.id;
                      const tilt = (i - (cards.length - 1) / 2) * 5;
                      return (
                        <button
                          key={c.id}
                          type="button"
                          disabled={!beingAsked || busy}
                          onClick={() => setSelectedCard(selected ? null : c.id)}
                          style={{ transform: `rotate(${-tilt}deg) translateY(${selected ? -18 : Math.abs(tilt) * 0.6}px)` }}
                          className={`relative rounded-lg transition ${i > 0 ? "-ms-7 lg:-ms-9" : ""} ${
                            selected ? "z-20 ring-4 ring-amber-300" : "hover:z-10"
                          } ${beingAsked ? "cursor-pointer hover:-translate-y-2" : "cursor-default"} ${
                            fresh === c.id ? "ring-4 ring-lime-300" : ""
                          }`}
                        >
                          <CardFace card={c} />
                        </button>
                      );
                    })}
                  </div>
                  <span
                    className="rounded-full px-2 py-0.5 text-xs font-bold text-white shadow"
                    style={{ backgroundColor: cat.color }}
                  >
                    {cat.name} · {cards.length} מתוך 4
                  </span>
                  {cards.length === 4 && playing && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => act({ type: "layDown", categoryId: catId })}
                      className="rounded-full bg-amber-400 px-3 py-1 text-sm font-bold text-amber-950 shadow hover:bg-amber-300"
                    >
                      להניח רביעייה ✨
                    </button>
                  )}
                </div>
              );
            })}
            {view.myHand.length === 0 && playing && (
              <span className="text-white/80">
                אין לך קלפים כרגע{view.deckCount > 0 ? " · אפשר לשלוף מהקופה" : ""}
              </span>
            )}
          </div>
          <QuartetPiles cats={view.quartets[me]} />
        </div>
        {selectedCard && beingAsked && (
          <button
            type="button"
            disabled={busy}
            onClick={() => act({ type: "give", cardId: selectedCard })}
            className="self-center rounded-full bg-amber-400 px-6 py-2 text-lg font-bold text-amber-950 shadow hover:bg-amber-300"
          >
            להעביר את {getCard(selectedCard).name} {getCard(selectedCard).emoji} ל{names[other]} ✋
          </button>
        )}
      </div>

      {/* Therapist tools / new game */}
      <div className="flex flex-wrap items-center justify-center gap-2 border-t border-white/20 pt-2 text-sm text-white/90">
        {me === "therapist" && (
          <>
            <label className="flex cursor-pointer items-center gap-1">
              <input
                type="checkbox"
                checked={view.showChildHand}
                disabled={busy}
                onChange={(e) => act({ type: "showChildHand", value: e.target.checked })}
              />
              לראות את הקלפים של {names.child}
            </label>
            <label className="flex cursor-pointer items-center gap-1">
              <input
                type="checkbox"
                checked={view.detectLies}
                disabled={busy}
                onChange={(e) => act({ type: "detectLies", value: e.target.checked })}
              />
              לגלות אם {names.child} אומר/ת &quot;אין לי&quot; כשיש
            </label>
            {beingAsked && (
              <button
                type="button"
                disabled={busy}
                onClick={() => act({ type: "endTurn" })}
                className="rounded-full border border-white/50 px-3 py-1 hover:bg-white/10"
              >
                להעביר את התור אליי
              </button>
            )}
          </>
        )}
        {(view.status === "finished" || me === "therapist") && (
          <button
            type="button"
            disabled={busy}
            onClick={() => send({ op: "new" })}
            className="rounded-full border border-amber-300 px-4 py-1 text-amber-200 hover:bg-white/10"
          >
            {view.status === "finished" ? "משחק חדש" : "חלוקה מחדש"}
          </button>
        )}
      </div>

      {/* Cards in flight */}
      <div className="pointer-events-none absolute inset-0 z-30">
        {flights.map((f) => (
          <FlyingCard key={f.id} flight={f} onDone={() => setFlights((all) => all.filter((x) => x.id !== f.id))} />
        ))}
      </div>
    </div>
  );
}

function Status({ view, names, me }: { view: PlayerView; names: Record<PlayerId, string>; me: PlayerId }) {
  const other = opponentOf(me);
  const last = lastMove(view.log, me, names);

  let headline: string;
  let tone = "text-gray-700";
  if (view.status === "finished") {
    headline =
      view.winner === "tie" ? "תיקו! 🤝" : view.winner === me ? "ניצחת! 🎉" : `${names[view.winner!]} ניצח/ה! 👏`;
    tone = "text-purple-800";
  } else if (view.turn === me) {
    tone = "text-green-800";
    headline =
      view.answer === "no"
        ? `${names[other]} אמר/ה: אין לי! לחץ/י על הקופה כדי לשלוף, ואז התור עובר 👈`
        : view.answer === "gave"
          ? `קיבלת קלף! ✋ אפשר לשאול שוב`
          : `התור שלך! שאל/י בקול: "יש לך...?" 🗣️`;
  } else {
    headline =
      view.answer === "no"
        ? `אמרת "אין לי". ${names[other]} שולף/ת מהקופה`
        : `${names[other]} שואל/ת אותך… תקשיב/י 👂`;
  }

  return (
    <div className="flex flex-col items-center gap-1">
      <div className={`text-lg font-bold ${tone}`}>{headline}</div>
      {view.request && view.status === "playing" && (
        <div className="flex items-center gap-2 rounded-2xl bg-white px-3 py-1 shadow">
          <span className="text-sm">
            {view.turn === me ? "ביקשת:" : `${names[other]} מבקש/ת:`}
          </span>
          <CardFace card={getCard(view.request)} tiny />
        </div>
      )}
      {last && <div className="text-sm text-gray-600">{last}</div>}
    </div>
  );
}

/** The card that just arrived in my hand (handed to me or drawn by me). */
function freshCardForMe(log: LogEntry[], me: PlayerId): string | null {
  const e = [...log].reverse().find((x) => x.kind !== "turn");
  if (!e) return null;
  if (e.kind === "give" && e.by !== me) return e.cardId;
  if (e.kind === "draw" && e.by === me) return e.cardId ?? null;
  return null;
}

function lastMove(log: LogEntry[], me: PlayerId, names: Record<PlayerId, string>): string | null {
  const name = (p: PlayerId) => (p === me ? "את/ה" : names[p]);
  const e = [...log].reverse().find((x) => x.kind !== "request" && x.kind !== "no" && x.kind !== "finished");
  if (!e) return null;
  switch (e.kind) {
    case "give": {
      const c = getCard(e.cardId);
      return `${name(e.by)} מסר/ה ${c.name} ${c.emoji}`;
    }
    case "draw":
      return e.cardId && e.by === me
        ? `שלפת מהקופה: ${getCard(e.cardId).name} ${getCard(e.cardId).emoji}`
        : `${name(e.by)} שלף/ה קלף מהקופה`;
    case "quartet":
      return `${name(e.by)} הניח/ה רביעייה: ${getCategory(e.categoryId).name} 🎉`;
    case "turn":
      return e.to === me ? "עכשיו התור שלך" : `עכשיו התור של ${names[e.to]}`;
    default:
      return null;
  }
}

function groupByCategory(hand: string[]) {
  const map = new Map<string, CardT[]>();
  for (const id of hand) {
    const card = getCard(id);
    map.set(card.categoryId, [...(map.get(card.categoryId) ?? []), card]);
  }
  return map;
}

function CardFace({ card, tiny }: { card: CardT; tiny?: boolean }) {
  const cat = getCategory(card.categoryId);
  if (tiny) {
    return (
      <div
        className="flex h-12 w-10 flex-col items-center justify-center rounded border-2 bg-white leading-none text-gray-900"
        style={{ borderColor: cat.color }}
        title={`${card.name} (${cat.name})`}
      >
        <span className="text-lg">{card.emoji}</span>
        <span className="text-[9px]">{card.name}</span>
      </div>
    );
  }
  // Like a printed quartet card: the big animal on top, and the whole
  // quartet listed underneath so you know what else to ask for.
  return (
    <div
      className="flex h-32 w-[5.5rem] flex-col items-center rounded-lg border-[3px] bg-white p-1 text-gray-900 shadow lg:h-40 lg:w-28 2xl:h-48 2xl:w-32"
      style={{ borderColor: cat.color }}
    >
      <span className="text-[10px] leading-tight font-bold" style={{ color: cat.color }}>
        {cat.name}
      </span>
      <span className="text-3xl leading-tight lg:text-4xl 2xl:text-5xl">{card.emoji}</span>
      <span className="text-xs leading-tight font-bold lg:text-sm 2xl:text-base">{card.name}</span>
      <ul className="mt-auto w-full border-t pt-0.5 text-[10px] leading-[1.2] lg:text-[11px] 2xl:text-xs" style={{ borderColor: cat.color }}>
        {cat.cards.map((c) => (
          <li
            key={c.id}
            className={`truncate text-start ${c.id === card.id ? "font-bold" : "text-gray-500"}`}
            style={c.id === card.id ? { color: cat.color } : undefined}
          >
            {c.emoji} {c.name}
          </li>
        ))}
      </ul>
    </div>
  );
}

function CardBack({ small }: { small?: boolean }) {
  return (
    <div
      className={`${small ? "h-16 w-11" : "h-28 w-20"} rounded-md border-2 border-white bg-gradient-to-br from-amber-400 to-orange-500 shadow-md`}
    >
      <div className="m-1 h-[calc(100%-0.5rem)] rounded-sm border border-white/60 bg-[radial-gradient(circle,rgba(255,255,255,0.35)_1px,transparent_1px)] bg-[length:6px_6px]" />
    </div>
  );
}

/** The other player's hand: face-down cards spread in an upside-down fan. */
function Fan({ count }: { count: number }) {
  if (count === 0) return <span className="text-sm text-white/70">אין קלפים ביד</span>;
  const spread = Math.min(8, 40 / count);
  return (
    <div className="flex pt-1">
      {Array.from({ length: count }).map((_, i) => {
        const tilt = (i - (count - 1) / 2) * spread;
        return (
          <div
            key={i}
            className={i > 0 ? "-ms-6" : ""}
            style={{ transform: `rotate(${tilt}deg) translateY(${-Math.abs(tilt) * 0.5}px)`, transformOrigin: "top center" }}
          >
            <CardBack small />
          </div>
        );
      })}
    </div>
  );
}

function PlayerBadge({ name, count, active }: { name: string; count: number; active: boolean }) {
  return (
    <div
      className={`flex shrink-0 flex-col items-center rounded-xl px-3 py-1 text-center ${
        active ? "bg-amber-300 text-amber-950 shadow" : "bg-black/20"
      }`}
    >
      <span className="font-bold">{name}</span>
      <span className="text-xs">רביעיות: {count}</span>
    </div>
  );
}

/** Completed quartets, each a small stack of 4 cards laid one on another. */
function QuartetPiles({ cats }: { cats: string[] }) {
  return (
    <div className="flex min-w-16 shrink-0 flex-wrap justify-end gap-2">
      {cats.map((id) => {
        const cat = getCategory(id);
        return (
          <div key={id} className="flex flex-col items-center" title={cat.name}>
            <div className="flex">
              {cat.cards.map((c, i) => (
                <div
                  key={c.id}
                  className={`flex h-12 w-9 items-center justify-center rounded border-2 bg-white text-lg shadow ${i > 0 ? "-ms-6" : ""}`}
                  style={{ borderColor: cat.color }}
                >
                  {c.emoji}
                </div>
              ))}
            </div>
            <span className="text-[10px] text-white/90">{cat.name}</span>
          </div>
        );
      })}
    </div>
  );
}

type Flight = { id: number; from: { x: number; y: number }; to: { x: number; y: number }; cardId: string | null };

function FlyingCard({ flight, onDone }: { flight: Flight; onDone: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const done = useRef(onDone);
  useLayoutEffect(() => {
    done.current = onDone;
  });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const dx = flight.to.x - flight.from.x;
    const dy = flight.to.y - flight.from.y;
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
  }, [flight]);
  return (
    <div ref={ref} className="absolute" style={{ left: flight.from.x, top: flight.from.y, transform: "translate(-50%, -50%)" }}>
      {flight.cardId ? <CardFace card={getCard(flight.cardId)} /> : <CardBack />}
    </div>
  );
}

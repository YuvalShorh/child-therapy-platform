"use client";

import { type RefObject, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { type Card as CardT, getCard, getCategory, matchSpokenCard } from "@/lib/quartets/cards";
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
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [listening, setListening] = useState(false);
  // Sound on/off is remembered on this device.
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
      ownFlight.current = null;
      refresh(); // undo anything shown ahead of the server
      setError(ERRORS[(e as Error).message] ?? "משהו השתבש, אפשר לנסות שוב");
    } finally {
      setBusy(false);
    }
  }
  // Answer the click at once (card flies, sound plays, the card leaves my
  // hand); the server's reply then confirms it, or a refresh undoes it.
  const act = (action: GameAction) => {
    if (view && action.type === "give") {
      ownFlight.current = "give";
      launch(myHandRef, oppHandRef, action.cardId);
      setView({ ...view, myHand: view.myHand.filter((id) => id !== action.cardId), opponentCardCount: view.opponentCardCount + 1 });
    } else if (view && action.type === "draw") {
      ownFlight.current = "draw";
      launch(deckRef, myHandRef, null);
      setView({ ...view, deckCount: Math.max(0, view.deckCount - 1) });
    }
    return send({ op: "act", action });
  };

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


  // Small messages fade away by themselves.
  useEffect(() => {
    if (!error) return;
    const t = setTimeout(() => setError(null), 4000);
    return () => clearTimeout(t);
  }, [error]);

  // Ask by voice: listen once, find the animal that was named, and show it
  // on both screens (the same as choosing it with 📝).
  function listen(categoryIds: string[]) {
    const Recognition = speechRecognitionCtor();
    if (!Recognition || listening) return;
    const rec = new Recognition();
    rec.lang = "he-IL";
    rec.interimResults = false;
    rec.maxAlternatives = 5;
    rec.onresult = (e) => {
      const heard = Array.from(e.results[0] ?? [], (alt) => alt.transcript);
      const cardId = matchSpokenCard(heard, categoryIds);
      if (cardId) act({ type: "request", cardId });
      else setError("לא זיהיתי שם של חיה. אפשר לנסות שוב או לבחור ב-📝");
    };
    rec.onerror = (e) => {
      if (e.error === "not-allowed" || e.error === "service-not-allowed") setError("צריך לאשר גישה למיקרופון");
      else if (e.error !== "no-speech" && e.error !== "aborted") setError("זיהוי הדיבור לא עבד, אפשר לבחור ב-📝");
    };
    rec.onend = () => setListening(false);
    setListening(true);
    setError(null);
    rec.start();
  }

  // --- Flying cards: when a card is handed over or drawn, both screens see
  // it travel across the table. ---------------------------------------------
  const boardRef = useRef<HTMLDivElement>(null);
  const deckRef = useRef<HTMLButtonElement>(null);
  const myHandRef = useRef<HTMLDivElement>(null);
  const oppHandRef = useRef<HTMLDivElement>(null);
  const [flights, setFlights] = useState<Flight[]>([]);
  const lastSeen = useRef<{ seq: number; key: string } | null>(null);
  const ownFlight = useRef<"give" | "draw" | null>(null);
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
    // My own give / draw already flew the moment I clicked.
    if ((e.kind === "give" || e.kind === "draw") && e.by === me && ownFlight.current === e.kind) {
      ownFlight.current = null;
      return;
    }
    if (from && to) launch(from, to, cardId);
  }, [view, launch]);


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

  const opponentLabel = names[other];
  const iAmAskedAndCanSayNo = beingAsked && view.answer !== "no";
  const pointAtDeck = myTurn && view.answer === "no" && canDraw;

  return (
    <div
      ref={boardRef}
      className="relative flex min-h-full flex-col gap-2 overflow-hidden rounded-2xl bg-gradient-to-b from-emerald-700 via-emerald-600 to-emerald-700 p-3 text-white shadow-inner"
    >
      {/* ---- The other player's side (top) ---- */}
      <div className="flex items-start justify-between gap-3">
        <PlayerBadge name={opponentLabel} count={view.quartets[other].length} active={view.turn === other && playing} />
        <div ref={oppHandRef} className="flex min-w-0 flex-1 justify-center">
          {view.opponentHand ? (
            <div className="flex flex-wrap justify-center gap-1 rounded-lg bg-white/15 p-1" title="הקלפים של המטופל/ת (רק את/ה רואה)">
              {view.opponentHand.map((id) => (
                <CardFace key={id} card={getCard(id)} tiny />
              ))}
            </div>
          ) : (
            <Fan count={view.opponentCardCount} />
          )}
        </div>
        <div className="relative flex items-start gap-2">
          {/* Their finished quartets: a column going down the side of the table */}
          <div className="absolute top-full left-0 z-10 mt-2">
            <QuartetPiles cats={view.quartets[other]} column="down" />
          </div>
          <div className="flex flex-col gap-1">
            <IconButton label={muted ? "להפעיל צלילים" : "להשתיק צלילים"} onClick={toggleMute}>
              {muted ? "🔇" : "🔊"}
            </IconButton>
            {me === "therapist" && (
              <IconButton label="הגדרות" onClick={() => setSettingsOpen((o) => !o)} active={settingsOpen}>
                ⚙️
              </IconButton>
            )}
          </div>
        </div>
      </div>

      {/* Therapist settings (gear) */}
      {me === "therapist" && settingsOpen && (
        <div className="absolute top-14 left-3 z-40 flex w-72 flex-col gap-2 rounded-xl bg-white p-3 text-sm text-gray-800 shadow-xl">
          <label className="flex cursor-pointer items-center gap-2">
            <input
              type="checkbox"
              checked={view.showChildHand}
              disabled={busy}
              onChange={(e) => act({ type: "showChildHand", value: e.target.checked })}
            />
            לראות את הקלפים של {names.child}
          </label>
          <label className="flex cursor-pointer items-center gap-2">
            <input
              type="checkbox"
              checked={view.detectLies}
              disabled={busy}
              onChange={(e) => act({ type: "detectLies", value: e.target.checked })}
            />
            לגלות אם {names.child} אומר/ת &quot;אין לי&quot; כשיש
          </label>
          <label className="flex cursor-pointer items-start gap-2">
            <input
              type="checkbox"
              className="mt-1"
              checked={view.voiceAsk}
              disabled={busy}
              onChange={(e) => act({ type: "voiceAsk", value: e.target.checked })}
            />
            <span>
              לבקש בקול 🎤 (זיהוי דיבור)
              <span className="block text-xs text-gray-500">
                בכרום ובספארי הקול נשלח לזיהוי אצל גוגל או אפל. עובד רק בדפדפנים שתומכים בזה.
              </span>
            </span>
          </label>
          {beingAsked && (
            <button
              type="button"
              disabled={busy}
              onClick={() => act({ type: "endTurn" })}
              className="rounded-full border border-gray-300 px-3 py-1 hover:bg-gray-50"
            >
              להעביר את התור אליי
            </button>
          )}
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              setSettingsOpen(false);
              send({ op: "new" });
            }}
            className="rounded-full border border-amber-500 px-3 py-1 text-amber-700 hover:bg-amber-50"
          >
            חלוקה מחדש
          </button>
        </div>
      )}

      {/* ---- Middle of the table: just the pile, and small signs around it ---- */}
      <div className="flex flex-1 items-center justify-center gap-4">
        {/* What the asker showed on screen (optional helper) */}
        {view.request && playing && (
          <div className="flex flex-col items-center gap-1" title="הקלף שביקשו">
            <div className="rounded-lg ring-4 ring-sky-300">
              <CardFace card={getCard(view.request)} />
            </div>
            <span className="text-2xl">❓</span>
          </div>
        )}

        <div className="relative">
          {pointAtDeck && (
            <span className="absolute -top-9 left-1/2 -translate-x-1/2 animate-bounce text-3xl" aria-hidden>
              👇
            </span>
          )}
          <button
            ref={deckRef}
            type="button"
            disabled={!canDraw || busy}
            onClick={() => act({ type: "draw" })}
            className={`relative block rounded-xl p-2 transition ${canDraw ? "cursor-pointer hover:-translate-y-1" : "cursor-default"} ${
              deckGlows ? "animate-pulse ring-4 ring-amber-300" : ""
            }`}
            aria-label="לשלוף קלף מהקופה"
            title={`קופה (${view.deckCount})`}
          >
            {view.deckCount > 0 ? (
              <div className="relative">
                {view.deckCount > 2 && <div className="absolute top-1.5 left-1.5"><CardBack big /></div>}
                {view.deckCount > 1 && <div className="absolute top-0.5 left-0.5"><CardBack big /></div>}
                <div className="relative"><CardBack big /></div>
              </div>
            ) : (
              <div className="h-36 w-24 rounded-md border-2 border-dashed border-white/40" />
            )}
            <span className="absolute -bottom-1 left-1/2 -translate-x-1/2 rounded-full bg-black/40 px-2 text-xs">
              {view.deckCount}
            </span>
          </button>
        </div>

        {/* "I don't have it": a small sign by the pile, for whoever was asked */}
        {iAmAskedAndCanSayNo && (
          <button
            type="button"
            disabled={busy}
            onClick={() => act({ type: "no" })}
            className="flex flex-col items-center gap-0.5 rounded-full transition hover:scale-110"
            aria-label="אין לי, קח/י מהקופה"
            title="אין לי, קח/י מהקופה"
          >
            <span className="flex h-12 w-12 items-center justify-center rounded-full bg-rose-500 text-2xl shadow-lg ring-2 ring-white/70">
              🙅
            </span>
            <span className="text-xs text-white/90">אין לי</span>
          </button>
        )}
        {beingAsked && view.answer === "no" && (
          <span className="flex h-12 w-12 items-center justify-center rounded-full bg-rose-500/60 text-2xl" title="אמרת אין לי">
            🙅
          </span>
        )}

        {/* Therapist only: was the child's "אין לי" true? */}
        {childSaidNo && (
          <div className="max-w-48 rounded-xl bg-white/95 px-2 py-1 text-center text-xs text-purple-800 shadow">
            {lie ? (
              lie.has ? (
                <b>🤫 יש ל{opponentLabel} {getCard(lie.cardId).name} {getCard(lie.cardId).emoji}</b>
              ) : (
                <span>✔️ נכון, אין ל{opponentLabel} {getCard(lie.cardId).name}</span>
              )
            ) : (
              <button type="button" disabled={busy} onClick={() => setPicker((p) => (p === "check" ? null : "check"))} className="underline">
                🤫 לבדוק בשקט
              </button>
            )}
          </div>
        )}
      </div>

      {error && (
        <div className="absolute top-3 left-1/2 z-40 -translate-x-1/2 rounded-full bg-white px-3 py-1 text-sm text-red-600 shadow">
          {error}
        </div>
      )}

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
      <div className="relative flex flex-col gap-2">
        {/* My finished quartets: a column going up the side, above my hand */}
        <div className="absolute bottom-full left-0 z-10 mb-2">
          <QuartetPiles cats={view.quartets[me]} column="up" />
        </div>
        <div className="flex flex-wrap items-end justify-between gap-3 md:flex-nowrap">
          <div className="flex flex-col items-center gap-1.5">
            {myTurn && (
              <div className="flex gap-1.5">
                <IconButton label="להראות על המסך מה ביקשתי" onClick={() => setPicker((p) => (p === "show" ? null : "show"))} active={picker === "show"}>
                  📝
                </IconButton>
                {view.voiceAsk && speechRecognitionCtor() && (
                  <IconButton
                    label="לבקש בקול: לוחצים ואומרים למשל יש לך פרה?"
                    onClick={() => listen(openCategories(view))}
                    active={listening}
                  >
                    <span className={listening ? "animate-pulse" : ""}>🎤</span>
                  </IconButton>
                )}
                {/* Drawing ends the turn; this is only needed once the pile is empty. */}
                {view.deckCount === 0 && (
                  <IconButton label="לסיים את התור" onClick={() => act({ type: "endTurn" })}>
                    ⏭️
                  </IconButton>
                )}
              </div>
            )}
            <PlayerBadge name="את/ה" count={view.quartets[me].length} active={myTurn} />
          </div>
          {/* My hand: one compact stack per quartet group, always in one row */}
          <div ref={myHandRef} className="order-last w-full min-w-0 md:order-none md:w-auto md:flex-1">
            <HandRow
              groups={[...handByCat.entries()]}
              selectedCard={selectedCard}
              freshCard={fresh}
              canGive={beingAsked && !busy}
              onSelect={(id) => setSelectedCard(id === selectedCard ? null : id)}
              canLayDown={playing && !busy}
              onLayDown={(catId) => act({ type: "layDown", categoryId: catId })}
            />
          </div>
        </div>
        {selectedCard && beingAsked && (
          <button
            type="button"
            disabled={busy}
            onClick={() => act({ type: "give", cardId: selectedCard })}
            className="self-center rounded-full bg-amber-400 px-5 py-1.5 font-bold text-amber-950 shadow hover:bg-amber-300"
          >
            להעביר {getCard(selectedCard).emoji} ✋
          </button>
        )}
      </div>

      {/* End of game */}
      {view.status === "finished" && (
        <div className="absolute inset-0 z-40 flex items-center justify-center bg-black/40 p-4">
          <div className="flex max-w-md flex-col items-center gap-3 rounded-3xl bg-white p-6 text-center text-gray-900 shadow-2xl">
            <div className="text-5xl">{view.winner === me ? "🏆" : view.winner === "tie" ? "🤝" : "👏"}</div>
            <div className="text-2xl font-bold">
              {view.winner === "tie" ? "תיקו!" : view.winner === me ? "ניצחת!" : `${opponentLabel} ניצח/ה!`}
            </div>
            <div className="flex flex-wrap justify-center gap-6">
              {[me, other].map((p) => (
                <div key={p} className="flex flex-col items-center gap-1 rounded-2xl bg-emerald-700 p-3 text-white">
                  <span className="font-bold">
                    {p === me ? "את/ה" : opponentLabel}: {view.quartets[p].length}
                  </span>
                  <QuartetPiles cats={view.quartets[p]} />
                </div>
              ))}
            </div>
            <button
              type="button"
              disabled={busy}
              onClick={() => send({ op: "new" })}
              className="rounded-full bg-amber-400 px-6 py-2 text-lg font-bold text-amber-950 shadow hover:bg-amber-300"
            >
              משחק חדש 🃏
            </button>
          </div>
        </div>
      )}

      {/* Cards in flight */}
      <div className="pointer-events-none absolute inset-0 z-30">
        {flights.map((f) => (
          <FlyingCard key={f.id} flight={f} onDone={() => setFlights((all) => all.filter((x) => x.id !== f.id))} />
        ))}
      </div>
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

function groupByCategory(hand: string[]) {
  const map = new Map<string, CardT[]>();
  for (const id of hand) {
    const card = getCard(id);
    map.set(card.categoryId, [...(map.get(card.categoryId) ?? []), card]);
  }
  return map;
}

function CardFace({ card, tiny, hand }: { card: CardT; tiny?: boolean; hand?: boolean }) {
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
      className={`relative flex flex-col items-center rounded-lg border-[3px] bg-white p-1 text-gray-900 shadow ${
        hand ? "h-36 w-24" : "h-32 w-[5.5rem] lg:h-40 lg:w-28 2xl:h-48 2xl:w-32"
      }`}
      style={{ borderColor: cat.color }}
    >
      {/* Corner mark, like a real card: visible even when cards are stacked */}
      <span className="absolute top-0.5 start-1 text-sm leading-none">{card.emoji}</span>
      <span className="text-[10px] leading-tight font-bold" style={{ color: cat.color }}>
        {cat.name}
      </span>
      <span className={`text-3xl leading-tight ${hand ? "" : "lg:text-4xl 2xl:text-5xl"}`}>{card.emoji}</span>
      <span className={`text-xs leading-tight font-bold ${hand ? "" : "lg:text-sm 2xl:text-base"}`}>{card.name}</span>
      <ul className={`mt-auto w-full border-t pt-0.5 leading-[1.2] ${hand ? "text-[11px]" : "text-[10px] lg:text-[11px] 2xl:text-xs"}`} style={{ borderColor: cat.color }}>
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

function CardBack({ small, big }: { small?: boolean; big?: boolean }) {
  return (
    <div
      className={`${small ? "h-16 w-11" : big ? "h-32 w-[5.5rem] lg:h-36 lg:w-24" : "h-28 w-20"} rounded-md border-2 border-white bg-gradient-to-br from-amber-400 to-orange-500 shadow-md`}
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
function QuartetPiles({ cats, column }: { cats: string[]; column?: "down" | "up" }) {
  const layout = column === "down" ? "flex-col items-end" : column === "up" ? "flex-col-reverse items-end" : "min-w-16 flex-wrap justify-end";
  return (
    <div className={`flex shrink-0 gap-1.5 ${layout}`}>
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

function IconButton({
  label,
  onClick,
  active,
  children,
}: {
  label: string;
  onClick: () => void;
  active?: boolean;
  children: React.ReactNode;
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
function playCardSound() {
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

// Minimal typing for the browser's speech recognition (not in TS's DOM lib).
type SpeechRecognitionLike = {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
};
function speechRecognitionCtor(): (new () => SpeechRecognitionLike) | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as Record<string, unknown>;
  return ((w.SpeechRecognition ?? w.webkitSpeechRecognition) as new () => SpeechRecognitionLike) ?? null;
}

// Hand layout (px): one fan, like cards held in a real hand. Cards are
// sorted by quartet with a small gap between quartets. Pointing at (or
// tapping) a card lifts and enlarges just that card; nothing else moves.
const HAND_CARD_W = 96;
const HAND_STEP = 44; // visible part of each overlapped card
const HAND_GROUP_GAP = 14;
const HAND_MAX_TILT = 24; // degrees between the two ends of the fan
const HAND_DIP = 10; // how much lower the ends sit than the middle

function HandRow({
  groups,
  selectedCard,
  freshCard,
  canGive,
  onSelect,
  canLayDown,
  onLayDown,
}: {
  groups: [string, CardT[]][];
  selectedCard: string | null;
  freshCard: string | null;
  canGive: boolean;
  onSelect: (cardId: string) => void;
  canLayDown: boolean;
  onLayDown: (categoryId: string) => void;
}) {
  const [peek, setPeek] = useState<string | null>(null);
  const outer = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);

  // Never wrap to a second row on a computer: shrink the whole fan instead.
  // (Pointing at a card doesn't change the layout, so this never jumps.)
  useLayoutEffect(() => {
    const o = outer.current;
    const i = inner.current;
    if (!o || !i) return;
    const fit = () => {
      const wide = window.matchMedia("(min-width: 768px)").matches;
      setScale(wide ? Math.min(1, (o.clientWidth - 24) / Math.max(1, i.scrollWidth)) : 1);
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(o);
    ro.observe(i);
    return () => ro.disconnect();
  }, []);

  const total = groups.reduce((n, [, cards]) => n + cards.length, 0);
  const mid = (total - 1) / 2;
  const tiltPer = total > 1 ? Math.min(4, HAND_MAX_TILT / (total - 1)) : 0;
  let k = 0; // position of the card in the whole fan

  return (
    <div ref={outer} className="flex justify-center">
      <div
        ref={inner}
        className="flex flex-wrap items-end justify-center gap-y-4 pt-8 md:flex-nowrap"
        style={{ columnGap: HAND_GROUP_GAP, transform: scale < 1 ? `scale(${scale})` : undefined, transformOrigin: "center bottom" }}
      >
        {groups.map(([catId, cards]) => {
          const cat = getCategory(catId);
          return (
            <div key={catId} className="relative flex shrink-0 flex-col items-center gap-2">
              {cards.length === 4 && canLayDown && (
                <button
                  type="button"
                  onClick={() => onLayDown(catId)}
                  className="absolute -top-8 z-40 rounded-full bg-amber-400 px-3 py-1 text-sm font-bold whitespace-nowrap text-amber-950 shadow hover:bg-amber-300"
                >
                  להניח רביעייה ✨
                </button>
              )}
              <div className="flex">
                {cards.map((c, i) => {
                  const pos = k++ - mid; // negative = right end (RTL), positive = left end
                  const selected = selectedCard === c.id;
                  const up = peek === c.id;
                  const lift = selected ? -26 : up ? -30 : 0;
                  const dip = mid > 0 ? HAND_DIP * (pos / mid) ** 2 : 0;
                  const transform = up
                    ? `translateY(${lift}px) scale(1.3)`
                    : `translateY(${dip + lift}px) rotate(${-pos * tiltPer}deg)`;
                  return (
                    <button
                      key={c.id}
                      type="button"
                      aria-disabled={!canGive}
                      onMouseEnter={() => setPeek(c.id)}
                      onMouseLeave={() => setPeek((p) => (p === c.id ? null : p))}
                      // When asked: pick the card to hand over. Otherwise a tap
                      // shows the card big (for touch screens).
                      onClick={() => (canGive ? onSelect(c.id) : setPeek((p) => (p === c.id ? null : c.id)))}
                      style={{
                        marginInlineStart: i > 0 ? HAND_STEP - HAND_CARD_W : 0,
                        transform,
                        transformOrigin: "center bottom",
                        zIndex: up ? 50 : selected ? 40 : k,
                      }}
                      className={`relative rounded-lg shadow-md transition-transform duration-150 ease-out ${
                        selected ? "ring-4 ring-amber-300" : freshCard === c.id ? "ring-4 ring-lime-300" : ""
                      } ${canGive ? "cursor-pointer" : "cursor-default"}`}
                      aria-label={c.name}
                    >
                      <CardFace card={c} hand />
                    </button>
                  );
                })}
              </div>
              <span className="rounded-full px-2 py-0.5 text-xs font-bold whitespace-nowrap text-white shadow" style={{ backgroundColor: cat.color }}>
                {cat.name} · {cards.length}/4
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

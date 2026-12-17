"use client";

import { useCallback, useEffect, useState } from "react";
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

  const refresh = useCallback(() => {
    call({ op: "view" })
      .then(setView)
      .catch(() => setError("לא הצלחנו לטעון את המשחק"));
  }, [call]);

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
      setView(await call(body));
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
    <div className="flex min-h-full flex-col gap-2 rounded-2xl bg-white p-3 shadow-sm">
      {/* The other player's side of the table */}
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-semibold">{names[other]}</span>
        {view.opponentHand ? (
          <div className="flex flex-wrap gap-1 rounded-lg bg-amber-50 p-1" title="הקלפים של הילד/ה (רק את/ה רואה)">
            {view.opponentHand.map((id) => (
              <CardFace key={id} card={getCard(id)} tiny />
            ))}
          </div>
        ) : (
          <div className="ms-4 flex -space-x-4 space-x-reverse">
            {Array.from({ length: view.opponentCardCount }).map((_, i) => (
              <CardBack key={i} small />
            ))}
          </div>
        )}
        <span className="text-sm text-gray-500">({view.opponentCardCount} קלפים)</span>
        <QuartetRow cats={view.quartets[other]} />
      </div>

      {/* Middle of the table: the pile + what is happening now */}
      <div className="flex items-stretch gap-3 rounded-2xl bg-green-50 p-3">
        <button
          type="button"
          disabled={!canDraw || busy}
          onClick={() => act({ type: "draw" })}
          className={`flex shrink-0 flex-col items-center gap-1 rounded-xl p-1 transition ${
            canDraw ? "cursor-pointer hover:-translate-y-1" : "cursor-default opacity-70"
          } ${deckGlows ? "animate-pulse ring-4 ring-amber-400" : ""}`}
          aria-label="לשלוף קלף מהקופה"
        >
          {view.deckCount > 0 ? <CardBack /> : <div className="h-28 w-20 rounded-md border-2 border-dashed border-gray-300" />}
          <span className={deckGlows ? "text-sm font-bold text-amber-700" : "text-xs text-gray-600"}>
            {deckGlows ? "👆 לחץ/י כאן לשלוף" : `קופה (${view.deckCount})${canDraw ? " · לחץ/י לשלוף" : ""}`}
          </span>
        </button>

        <div className="flex min-w-0 flex-1 flex-col justify-center gap-2 text-center">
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
                סיימתי, התור של {names[other]} ⬅️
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
        </div>
      </div>

      {/* Picker: show on screen which card I asked for (helps young kids),
          or (therapist) quietly check what the child holds */}
      {myTurn && picker && (
        <div
          className={`rounded-xl border-2 border-dashed p-2 ${picker === "check" ? "border-purple-400" : "border-sky-400"}`}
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

      {error && <div className="text-center text-sm text-red-600">{error}</div>}

      {/* My hand, grouped by category */}
      <div className="mt-auto flex flex-col gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-semibold">הקלפים שלך</span>
          <QuartetRow cats={view.quartets[me]} />
        </div>
        {beingAsked && (
          <div className="text-center text-sm text-gray-600">
            {selectedCard ? null : <>יש לך את הקלף שביקשו? לחץ/י עליו ואז על &quot;להעביר&quot;</>}
          </div>
        )}
        {/* Each quartet group sits in its own coloured tray: cards of the
            same group close together, a clear gap between groups. */}
        <div className="flex flex-wrap items-start justify-center gap-x-5 gap-y-3">
          {[...handByCat.entries()].map(([catId, cards]) => {
            const cat = getCategory(catId);
            return (
            <div
              key={catId}
              className="flex flex-col items-center gap-1 rounded-2xl border-2 p-1.5"
              style={{ borderColor: cat.color, backgroundColor: `${cat.color}14` }}
            >
              <div className="text-xs font-bold lg:text-sm" style={{ color: cat.color }}>
                {cat.name} · {cards.length} מתוך 4
              </div>
              <div className="flex gap-1">
                {cards.map((c) => {
                  const selected = selectedCard === c.id;
                  return (
                    <button
                      key={c.id}
                      type="button"
                      disabled={!beingAsked || busy}
                      onClick={() => setSelectedCard(selected ? null : c.id)}
                      className={`rounded-lg transition ${selected ? "-translate-y-3 ring-4 ring-amber-400" : ""} ${
                        beingAsked ? "cursor-pointer hover:-translate-y-1" : "cursor-default"
                      } ${fresh === c.id ? "ring-4 ring-green-400" : ""}`}
                    >
                      <CardFace card={c} />
                    </button>
                  );
                })}
              </div>
              {cards.length === 4 && playing && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => act({ type: "layDown", categoryId: catId })}
                  className="rounded-full bg-amber-500 px-3 py-1 text-sm font-bold text-white shadow hover:bg-amber-600"
                >
                  להניח רביעייה ✨
                </button>
              )}
            </div>
            );
          })}
          {view.myHand.length === 0 && playing && (
            <span className="text-gray-500">
              אין לך קלפים כרגע{view.deckCount > 0 ? " · אפשר לשלוף מהקופה" : ""}
            </span>
          )}
        </div>
        {selectedCard && beingAsked && (
          <button
            type="button"
            disabled={busy}
            onClick={() => act({ type: "give", cardId: selectedCard })}
            className="self-center rounded-full bg-green-600 px-6 py-2 text-lg font-bold text-white shadow hover:bg-green-700"
          >
            להעביר את {getCard(selectedCard).name} {getCard(selectedCard).emoji} ל{names[other]} ✋
          </button>
        )}
      </div>

      {/* Therapist tools / new game */}
      <div className="flex flex-wrap items-center justify-center gap-2 border-t pt-2 text-sm">
        {me === "therapist" && (
          <>
            <label className="flex cursor-pointer items-center gap-1 text-gray-600">
              <input
                type="checkbox"
                checked={view.showChildHand}
                disabled={busy}
                onChange={(e) => act({ type: "showChildHand", value: e.target.checked })}
              />
              לראות את הקלפים של {names.child}
            </label>
            <label className="flex cursor-pointer items-center gap-1 text-gray-600">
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
                className="rounded-full border border-gray-400 px-3 py-1 text-gray-600 hover:bg-gray-50"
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
            className="rounded-full border border-amber-600 px-4 py-1 text-amber-700 hover:bg-amber-50"
          >
            {view.status === "finished" ? "משחק חדש" : "חלוקה מחדש"}
          </button>
        )}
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
        className="flex h-12 w-10 flex-col items-center justify-center rounded border-2 bg-white leading-none"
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
      className="flex h-32 w-[5.5rem] flex-col items-center rounded-lg border-[3px] bg-white p-1 shadow lg:h-40 lg:w-28 2xl:h-48 2xl:w-32"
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
      className={`${small ? "h-10 w-7" : "h-28 w-20"} rounded-md border-2 border-white bg-gradient-to-br from-amber-400 to-orange-500 shadow`}
    />
  );
}

function QuartetRow({ cats }: { cats: string[] }) {
  if (cats.length === 0) return null;
  return (
    <div className="flex flex-wrap items-center gap-1 text-sm">
      {cats.map((id) => {
        const cat = getCategory(id);
        return (
          <span key={id} className="rounded-full px-2 py-0.5 text-white" style={{ backgroundColor: cat.color }}>
            {cat.cards.map((c) => c.emoji).join("")} {cat.name}
          </span>
        );
      })}
    </div>
  );
}

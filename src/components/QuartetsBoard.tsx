"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { type Card as CardT, getCard, getCategory } from "@/lib/quartets/cards";
import {
  type LogEntry,
  type PlayerId,
  type PlayerView,
  askableCards,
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
  category_not_held: "אפשר לבקש רק מרביעייה שיש לך ממנה קלף",
  already_have_card: "הקלף הזה כבר אצלך",
};

export default function QuartetsBoard({ credential, sessionId, names }: Props) {
  const [view, setView] = useState<PlayerView | null>(null);
  const [selectedCat, setSelectedCat] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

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

  async function act(body: Record<string, unknown>) {
    setBusy(true);
    setError(null);
    try {
      setView(await call(body));
      setSelectedCat(null);
    } catch (e) {
      setError(ERRORS[(e as Error).message] ?? "משהו השתבש, אפשר לנסות שוב");
    } finally {
      setBusy(false);
    }
  }

  const askable = useMemo(() => (view ? askableCards(view) : []), [view]);

  if (!view) {
    return <div className="p-6 text-center text-gray-500">{error ?? "טוענים את המשחק…"}</div>;
  }

  const me = view.me;
  const other = opponentOf(me);
  const myTurn = view.turn === me && view.status === "playing";
  const handByCat = groupByCategory(view.myHand);
  const name = (p: PlayerId) => (p === me ? "את/ה" : names[p]);

  return (
    <div className="flex min-h-full flex-col gap-3 rounded-2xl bg-white p-3 shadow-sm">
      {/* Opponent + pile */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <span className="font-semibold">{names[other]}</span>
          <div className="flex -space-x-4 space-x-reverse">
            {Array.from({ length: view.opponentCardCount }).map((_, i) => (
              <CardBack key={i} small />
            ))}
          </div>
          <span className="text-sm text-gray-500">({view.opponentCardCount})</span>
        </div>
        <div className="flex items-center gap-2 text-sm text-gray-600">
          <CardBack small />
          <span>בקופה: {view.deckCount}</span>
        </div>
      </div>

      <QuartetRow label={names[other]} cats={view.quartets[other]} />

      {/* Turn banner */}
      <div
        className={`rounded-xl px-4 py-2 text-center text-lg font-bold ${
          view.status === "finished"
            ? "bg-purple-100 text-purple-800"
            : myTurn
              ? "bg-green-100 text-green-800"
              : "bg-gray-100 text-gray-600"
        }`}
      >
        {view.status === "finished"
          ? view.winner === "tie"
            ? "תיקו! 🤝"
            : view.winner === me
              ? "ניצחת! 🎉"
              : `${names[view.winner!]} ניצח/ה! 👏`
          : myTurn
            ? "התור שלך! בחר/י רביעייה ובקש/י קלף"
            : `התור של ${names[other]}…`}
      </div>

      <LastMoves log={view.log} name={name} />

      {/* Ask panel */}
      {myTurn && selectedCat && (
        <div className="rounded-xl border-2 border-dashed border-green-400 p-3">
          <div className="mb-2 text-center">
            לבקש מ{names[other]} קלף מתוך <b>{getCategory(selectedCat).name}</b>:
          </div>
          <div className="flex flex-wrap justify-center gap-2">
            {askable
              .filter((id) => getCard(id).categoryId === selectedCat)
              .map((id) => (
                <button
                  key={id}
                  disabled={busy}
                  onClick={() => act({ op: "ask", cardId: id })}
                  className="transition hover:-translate-y-1 disabled:opacity-50"
                >
                  <CardFace card={getCard(id)} />
                </button>
              ))}
          </div>
        </div>
      )}

      {error && <div className="text-center text-sm text-red-600">{error}</div>}

      {/* My hand, grouped by category */}
      <div className="mt-auto flex flex-col gap-2">
        <QuartetRow label="שלך" cats={view.quartets[me]} />
        <div className="flex flex-wrap justify-center gap-3">
          {[...handByCat.entries()].map(([catId, cards]) => (
            <button
              key={catId}
              disabled={!myTurn || busy}
              onClick={() => setSelectedCat(catId === selectedCat ? null : catId)}
              className={`flex gap-1 rounded-xl p-1 transition ${
                selectedCat === catId ? "bg-green-100 ring-2 ring-green-500" : ""
              } ${myTurn ? "cursor-pointer hover:bg-green-50" : "cursor-default"}`}
            >
              {cards.map((c) => (
                <CardFace key={c.id} card={c} />
              ))}
            </button>
          ))}
          {view.myHand.length === 0 && view.status === "playing" && (
            <span className="text-gray-500">אין לך קלפים כרגע</span>
          )}
        </div>
      </div>

      {(view.status === "finished" || me === "therapist") && (
        <button
          disabled={busy}
          onClick={() => act({ op: "new" })}
          className="self-center rounded-full border border-amber-600 px-5 py-1.5 text-sm text-amber-700 hover:bg-amber-50"
        >
          {view.status === "finished" ? "משחק חדש" : "חלוקה מחדש"}
        </button>
      )}
    </div>
  );
}

function groupByCategory(hand: string[]) {
  const map = new Map<string, CardT[]>();
  for (const id of hand) {
    const card = getCard(id);
    map.set(card.categoryId, [...(map.get(card.categoryId) ?? []), card]);
  }
  return map;
}

function CardFace({ card }: { card: CardT }) {
  const cat = getCategory(card.categoryId);
  return (
    <div
      className="flex h-24 w-[4.25rem] flex-col items-center justify-between rounded-lg border-[3px] bg-white p-1 shadow"
      style={{ borderColor: cat.color }}
    >
      <span className="text-[10px] leading-tight font-medium" style={{ color: cat.color }}>
        {cat.name}
      </span>
      <span className="text-3xl">{card.emoji}</span>
      <span className="text-xs font-semibold">{card.name}</span>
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

function QuartetRow({ label, cats }: { label: string; cats: string[] }) {
  if (cats.length === 0) return null;
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      <span className="text-gray-500">רביעיות ({label}):</span>
      {cats.map((id) => {
        const cat = getCategory(id);
        return (
          <span
            key={id}
            className="rounded-full px-2 py-0.5 text-white"
            style={{ backgroundColor: cat.color }}
          >
            {cat.cards.map((c) => c.emoji).join("")} {cat.name}
          </span>
        );
      })}
    </div>
  );
}

function LastMoves({ log, name }: { log: LogEntry[]; name: (p: PlayerId) => string }) {
  const lines = log
    .filter((e) => e.kind !== "turn")
    .slice(-3)
    .map((e) => {
      switch (e.kind) {
        case "ask": {
          const c = getCard(e.cardId);
          return `${name(e.by)} ביקש/ה ${c.name} ${c.emoji} ${e.got ? "וקיבל/ה! ✋" : "אבל אין… 🙈"}`;
        }
        case "draw":
          return e.luckyDraw
            ? `${name(e.by)} לקח/ה מהקופה בדיוק את הקלף הנכון! 🍀`
            : `${name(e.by)} לקח/ה קלף מהקופה`;
        case "quartet": {
          const cat = getCategory(e.categoryId);
          return `${name(e.by)} השלים/ה רביעייה: ${cat.name} 🎉`;
        }
        case "finished":
          return "המשחק נגמר";
      }
    });
  if (lines.length === 0) return null;
  return (
    <ul className="flex flex-col gap-0.5 text-center text-sm text-gray-600">
      {lines.map((l, i) => (
        <li key={i} className={i === lines.length - 1 ? "font-semibold text-gray-800" : ""}>
          {l}
        </li>
      ))}
    </ul>
  );
}

// Quartets (רביעיות) as a "real card table" for two players.
//
// The computer is NOT the referee. Like cards on a real table, it only moves
// cards when a player does something with their own hands:
// - The player whose turn it is asks OUT LOUD ("יש לך פרה מחיות משק?").
//   Optionally they can also show the request on screen (for young kids).
// - The other player decides: picks a card from their own hand and hands it
//   over, or says "אין לי, קח/י מהקופה".
// - The asker clicks the pile to draw a card; the turn then passes.
// - A player lays down a completed quartet by clicking it.
// - The asker may also end the turn by clicking "סיימתי".
// Nobody checks whether "אין לי" was true, unless the therapist turns on
// "detect lies": then only the therapist is told when the child said "אין לי"
// while holding the card.
//
// The server holds the full state; clients only ever receive a PlayerView,
// so each side sees only its own hand (unless the therapist turns on
// "show the child's cards").

import { CATEGORIES, categoryOf } from "./cards";

export type PlayerId = "therapist" | "child";
export const PLAYERS: PlayerId[] = ["therapist", "child"];

export function opponentOf(p: PlayerId): PlayerId {
  return p === "therapist" ? "child" : "therapist";
}

export type LogEntry =
  | { kind: "request"; by: PlayerId; cardId: string } // shown on screen
  | { kind: "give"; by: PlayerId; cardId: string } // by = the giver
  | { kind: "no"; by: PlayerId } // "אין לי, קח/י מהקופה"
  | { kind: "draw"; by: PlayerId; cardId?: string } // cardId hidden from the other side
  | { kind: "quartet"; by: PlayerId; categoryId: string }
  | { kind: "turn"; to: PlayerId }
  | { kind: "finished"; winner: PlayerId | "tie" };

export type GameState = {
  mode: "table";
  categoryIds: string[];
  deck: string[];
  hands: Record<PlayerId, string[]>;
  quartets: Record<PlayerId, string[]>;
  turn: PlayerId;
  /** The card the asker showed on screen this turn, if they used that option. */
  request: string | null;
  /** Answer from the other side this turn ("no" = take from the pile). */
  answer: "gave" | "no" | null;
  /** Therapist option: see the child's cards. */
  showChildHand: boolean;
  /** Therapist option: tell (only) the therapist when the child's "אין לי" isn't true. */
  detectLies: boolean;
  /** Therapist option: ask by voice (speech recognition fills in the card). */
  voiceAsk: boolean;
  status: "playing" | "finished";
  winner: PlayerId | "tie" | null;
  /** Grows by one on every action; lets clients animate "new" things. */
  seq: number;
  log: LogEntry[];
};

export type GameAction =
  | { type: "request"; cardId: string | null }
  | { type: "give"; cardId: string }
  | { type: "no" }
  | { type: "draw" }
  | { type: "layDown"; categoryId: string }
  | { type: "endTurn" }
  | { type: "showChildHand"; value: boolean }
  | { type: "detectLies"; value: boolean }
  | { type: "voiceAsk"; value: boolean };

export type GameOptions = {
  /** How many categories to play with (2..8). Fewer = shorter game. */
  categoryCount?: number;
  /** Cards dealt to each player. */
  handSize?: number;
  /** Who starts. Defaults to the child. */
  firstPlayer?: PlayerId;
  /** Injectable RNG for tests. Defaults to Math.random. */
  random?: () => number;
};

const MAX_LOG = 30;

export class GameError extends Error {
  constructor(
    public code:
      | "not_your_turn"
      | "game_over"
      | "unknown_card"
      | "not_in_hand"
      | "deck_empty"
      | "not_a_quartet"
      | "therapist_only",
  ) {
    super(code);
  }
}

function shuffle<T>(items: T[], random: () => number): T[] {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export function newGame(opts: GameOptions = {}, prev?: GameState): GameState {
  const random = opts.random ?? Math.random;
  const categoryCount = Math.min(CATEGORIES.length, Math.max(2, opts.categoryCount ?? 6));
  const handSize = opts.handSize ?? 5;
  const categories = shuffle(CATEGORIES, random).slice(0, categoryCount);
  const deck = shuffle(
    categories.flatMap((c) => c.cards.map((card) => card.id)),
    random,
  );
  const dealt = Math.min(handSize, Math.floor(deck.length / 2));

  return {
    mode: "table",
    categoryIds: categories.map((c) => c.id),
    deck: deck.slice(dealt * 2),
    hands: {
      therapist: deck.slice(0, dealt),
      child: deck.slice(dealt, dealt * 2),
    },
    quartets: { therapist: [], child: [] },
    turn: opts.firstPlayer ?? "child",
    request: null,
    answer: null,
    showChildHand: prev?.showChildHand ?? false,
    detectLies: prev?.detectLies ?? false,
    voiceAsk: prev?.voiceAsk ?? false,
    status: "playing",
    winner: null,
    seq: (prev?.seq ?? 0) + 1,
    log: [],
  };
}

/** Games saved by the old (automatic) version are replaced by a fresh deal. */
export function upgradeState(state: unknown): GameState {
  const s = state as Partial<GameState> | null;
  if (s && s.mode === "table") return { detectLies: false, voiceAsk: false, ...s } as GameState;
  return newGame();
}

export function applyAction(state: GameState, player: PlayerId, action: GameAction): GameState {
  if (action.type === "showChildHand") {
    if (player !== "therapist") throw new GameError("therapist_only");
    return { ...state, showChildHand: action.value, seq: state.seq + 1 };
  }
  if (action.type === "detectLies") {
    if (player !== "therapist") throw new GameError("therapist_only");
    return { ...state, detectLies: action.value, seq: state.seq + 1 };
  }
  if (action.type === "voiceAsk") {
    if (player !== "therapist") throw new GameError("therapist_only");
    return { ...state, voiceAsk: action.value, seq: state.seq + 1 };
  }
  if (state.status !== "playing") throw new GameError("game_over");

  const other = opponentOf(player);
  const myTurn = state.turn === player;
  const myHand = state.hands[player];
  let next: GameState = { ...state, seq: state.seq + 1 };

  switch (action.type) {
    case "request": {
      // The asker shows (or clears) on screen what they asked for out loud.
      if (!myTurn) throw new GameError("not_your_turn");
      if (action.cardId !== null) assertCardInGame(state, action.cardId);
      next.request = action.cardId;
      next.answer = null;
      if (action.cardId) next.log = pushLog(next.log, { kind: "request", by: player, cardId: action.cardId });
      break;
    }
    case "give": {
      // The player who was asked hands one of their own cards to the asker.
      if (myTurn) throw new GameError("not_your_turn");
      if (!myHand.includes(action.cardId)) throw new GameError("not_in_hand");
      next.hands = {
        ...state.hands,
        [player]: myHand.filter((c) => c !== action.cardId),
        [other]: [...state.hands[other], action.cardId],
      } as Record<PlayerId, string[]>;
      next.answer = "gave";
      next.request = null;
      next.log = pushLog(next.log, { kind: "give", by: player, cardId: action.cardId });
      break;
    }
    case "no": {
      if (myTurn) throw new GameError("not_your_turn");
      next.answer = "no";
      next.log = pushLog(next.log, { kind: "no", by: player });
      break;
    }
    case "draw": {
      // The asker draws; anyone whose hand is empty may also draw.
      if (!myTurn && myHand.length > 0) throw new GameError("not_your_turn");
      if (state.deck.length === 0) throw new GameError("deck_empty");
      const [drawn, ...rest] = state.deck;
      next.deck = rest;
      next.hands = { ...state.hands, [player]: [...myHand, drawn] } as Record<PlayerId, string[]>;
      next.log = pushLog(next.log, { kind: "draw", by: player, cardId: drawn });
      if (myTurn) {
        // Drawing from the pile ends the asker's turn, like at a real table.
        const to = opponentOf(player);
        next.turn = to;
        next.request = null;
        next.answer = null;
        next.log = pushLog(next.log, { kind: "turn", to });
      }
      break;
    }
    case "layDown": {
      // You can only put down a quartet you really hold, like showing 4 cards.
      const cards = myHand.filter((c) => categoryOf(c) === action.categoryId);
      if (cards.length !== 4) throw new GameError("not_a_quartet");
      next.hands = {
        ...state.hands,
        [player]: myHand.filter((c) => categoryOf(c) !== action.categoryId),
      } as Record<PlayerId, string[]>;
      next.quartets = {
        ...state.quartets,
        [player]: [...state.quartets[player], action.categoryId],
      } as Record<PlayerId, string[]>;
      next.log = pushLog(next.log, { kind: "quartet", by: player, categoryId: action.categoryId });
      next = finishIfDone(next);
      break;
    }
    case "endTurn": {
      // The asker says "done"; the therapist may also move the turn on
      // (e.g. to help a stuck child).
      if (!myTurn && player !== "therapist") throw new GameError("not_your_turn");
      const to = opponentOf(state.turn);
      next.turn = to;
      next.request = null;
      next.answer = null;
      next.log = pushLog(next.log, { kind: "turn", to });
      break;
    }
  }
  return next;
}

/** What one player is allowed to see. */
export type PlayerView = {
  me: PlayerId;
  myHand: string[];
  opponentCardCount: number;
  /** Only for the therapist, and only when "show the child's cards" is on. */
  opponentHand: string[] | null;
  deckCount: number;
  categoryIds: string[];
  quartets: Record<PlayerId, string[]>;
  turn: PlayerId;
  request: string | null;
  answer: GameState["answer"];
  showChildHand: boolean;
  detectLies: boolean;
  voiceAsk: boolean;
  /**
   * Therapist only, when "detect lies" is on: the child just said "אין לי"
   * to the card shown on screen; does the child actually hold it?
   */
  lieCheck: { cardId: string; has: boolean } | null;
  status: GameState["status"];
  winner: GameState["winner"];
  seq: number;
  log: LogEntry[];
};

export function viewFor(state: GameState, me: PlayerId): PlayerView {
  const other = opponentOf(me);
  return {
    me,
    myHand: sortHand(state.hands[me]),
    opponentCardCount: state.hands[other].length,
    opponentHand: me === "therapist" && state.showChildHand ? sortHand(state.hands[other]) : null,
    deckCount: state.deck.length,
    categoryIds: state.categoryIds,
    quartets: state.quartets,
    turn: state.turn,
    request: state.request,
    answer: state.answer,
    showChildHand: state.showChildHand,
    detectLies: state.detectLies,
    voiceAsk: state.voiceAsk,
    lieCheck:
      me === "therapist" &&
      state.detectLies &&
      state.turn === "therapist" &&
      state.answer === "no" &&
      state.request
        ? { cardId: state.request, has: state.hands.child.includes(state.request) }
        : null,
    status: state.status,
    winner: state.winner,
    seq: state.seq,
    // You see which card you drew, never which card the other side drew.
    log: state.log.map((e) =>
      e.kind === "draw" && e.by !== me ? { kind: "draw", by: e.by } : e,
    ),
  };
}

/**
 * Therapist-only check, when "detect lies" is on and the child just said
 * "אין לי": does the child hold the card the therapist asked for out loud?
 */
export function checkChildHas(state: GameState, player: PlayerId, cardId: string): boolean {
  if (player !== "therapist" || !state.detectLies) throw new GameError("therapist_only");
  return state.hands.child.includes(cardId);
}

/** Categories still in play (not yet laid down by anyone). */
export function openCategories(view: Pick<PlayerView, "categoryIds" | "quartets">): string[] {
  const done = new Set([...view.quartets.therapist, ...view.quartets.child]);
  return view.categoryIds.filter((c) => !done.has(c));
}

// ---------------------------------------------------------------------------

function assertCardInGame(state: GameState, cardId: string) {
  let cat: string;
  try {
    cat = categoryOf(cardId);
  } catch {
    throw new GameError("unknown_card");
  }
  if (!state.categoryIds.includes(cat)) throw new GameError("unknown_card");
}

function sortHand(hand: string[]): string[] {
  return [...hand].sort();
}

function pushLog(log: LogEntry[], entry: LogEntry): LogEntry[] {
  return [...log, entry].slice(-MAX_LOG);
}

function finishIfDone(state: GameState): GameState {
  const t = state.quartets.therapist.length;
  const c = state.quartets.child.length;
  if (t + c < state.categoryIds.length) return state;
  const winner: PlayerId | "tie" = t === c ? "tie" : t > c ? "therapist" : "child";
  return {
    ...state,
    status: "finished",
    winner,
    request: null,
    answer: null,
    log: pushLog(state.log, { kind: "finished", winner }),
  };
}

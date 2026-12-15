// Pure, deterministic quartets (רביעיות) game engine for two players.
//
// Classic rules:
// - On your turn you ask the other player for a specific card from a
//   category you already hold at least one card of.
// - If they have it, they hand it over and you ask again.
// - If not, you draw a card from the pile. If you drew the very card you
//   asked for, you go again; otherwise the turn passes.
// - Whenever someone holds all 4 cards of a category, the quartet is laid down.
// - A player whose hand runs out draws from the pile (if any).
// - The game ends when every quartet has been laid down. Most quartets wins.
//
// The server holds the full state; clients only ever receive a PlayerView,
// so the child can't see the therapist's hand and vice versa.

import { CATEGORIES, categoryOf } from "./cards";

export type PlayerId = "therapist" | "child";
export const PLAYERS: PlayerId[] = ["therapist", "child"];

export function opponentOf(p: PlayerId): PlayerId {
  return p === "therapist" ? "child" : "therapist";
}

export type LogEntry =
  | { kind: "ask"; by: PlayerId; cardId: string; got: boolean }
  | { kind: "draw"; by: PlayerId; luckyDraw: boolean } // luckyDraw: drew the asked card
  | { kind: "quartet"; by: PlayerId; categoryId: string }
  | { kind: "turn"; to: PlayerId }
  | { kind: "finished"; winner: PlayerId | "tie" };

export type GameState = {
  categoryIds: string[];
  deck: string[];
  hands: Record<PlayerId, string[]>;
  quartets: Record<PlayerId, string[]>;
  turn: PlayerId;
  status: "playing" | "finished";
  winner: PlayerId | "tie" | null;
  log: LogEntry[];
};

export type GameAction = { type: "ask"; cardId: string };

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
      | "category_not_held"
      | "already_have_card",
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

export function newGame(opts: GameOptions = {}): GameState {
  const random = opts.random ?? Math.random;
  const categoryCount = Math.min(
    CATEGORIES.length,
    Math.max(2, opts.categoryCount ?? 6),
  );
  const handSize = opts.handSize ?? 5;
  const categories = shuffle(CATEGORIES, random).slice(0, categoryCount);
  const deck = shuffle(
    categories.flatMap((c) => c.cards.map((card) => card.id)),
    random,
  );
  const dealt = Math.min(handSize, Math.floor(deck.length / 2));

  let state: GameState = {
    categoryIds: categories.map((c) => c.id),
    deck: deck.slice(dealt * 2),
    hands: {
      therapist: deck.slice(0, dealt),
      child: deck.slice(dealt, dealt * 2),
    },
    quartets: { therapist: [], child: [] },
    turn: opts.firstPlayer ?? "child",
    status: "playing",
    winner: null,
    log: [],
  };
  // A lucky deal can already contain a full quartet.
  for (const p of PLAYERS) state = collectQuartets(state, p);
  return settle(state);
}

export function applyAction(
  state: GameState,
  player: PlayerId,
  action: GameAction,
): GameState {
  if (state.status !== "playing") throw new GameError("game_over");
  if (state.turn !== player) throw new GameError("not_your_turn");

  const { cardId } = action;
  let categoryId: string;
  try {
    categoryId = categoryOf(cardId);
  } catch {
    throw new GameError("unknown_card");
  }
  if (!state.categoryIds.includes(categoryId)) {
    throw new GameError("unknown_card");
  }
  const myHand = state.hands[player];
  if (myHand.includes(cardId)) throw new GameError("already_have_card");
  if (!myHand.some((c) => categoryOf(c) === categoryId)) {
    throw new GameError("category_not_held");
  }

  const other = opponentOf(player);
  const otherHand = state.hands[other];
  let next: GameState;

  if (otherHand.includes(cardId)) {
    next = {
      ...state,
      hands: {
        ...state.hands,
        [player]: [...myHand, cardId],
        [other]: otherHand.filter((c) => c !== cardId),
      } as Record<PlayerId, string[]>,
      log: pushLog(state.log, { kind: "ask", by: player, cardId, got: true }),
    };
    next = collectQuartets(next, player);
    // Asker keeps the turn.
  } else {
    next = {
      ...state,
      log: pushLog(state.log, { kind: "ask", by: player, cardId, got: false }),
    };
    if (next.deck.length > 0) {
      const [drawn, ...rest] = next.deck;
      const lucky = drawn === cardId;
      next = {
        ...next,
        deck: rest,
        hands: { ...next.hands, [player]: [...next.hands[player], drawn] } as Record<
          PlayerId,
          string[]
        >,
        log: pushLog(next.log, { kind: "draw", by: player, luckyDraw: lucky }),
      };
      next = collectQuartets(next, player);
      if (!lucky) next = passTurn(next);
    } else {
      next = passTurn(next);
    }
  }

  return settle(next);
}

/** What one player is allowed to see. */
export type PlayerView = {
  me: PlayerId;
  myHand: string[];
  opponentCardCount: number;
  deckCount: number;
  categoryIds: string[];
  quartets: Record<PlayerId, string[]>;
  turn: PlayerId;
  status: GameState["status"];
  winner: GameState["winner"];
  log: LogEntry[];
};

export function viewFor(state: GameState, me: PlayerId): PlayerView {
  return {
    me,
    myHand: sortHand(state.hands[me]),
    opponentCardCount: state.hands[opponentOf(me)].length,
    deckCount: state.deck.length,
    categoryIds: state.categoryIds,
    quartets: state.quartets,
    turn: state.turn,
    status: state.status,
    winner: state.winner,
    log: state.log,
  };
}

/** Cards the player may legally ask for right now. */
export function askableCards(view: PlayerView): string[] {
  const heldCats = new Set(view.myHand.map(categoryOf));
  return CATEGORIES.filter((c) => heldCats.has(c.id)).flatMap((c) =>
    c.cards.map((card) => card.id).filter((id) => !view.myHand.includes(id)),
  );
}

// ---------------------------------------------------------------------------

function sortHand(hand: string[]): string[] {
  return [...hand].sort();
}

function pushLog(log: LogEntry[], entry: LogEntry): LogEntry[] {
  return [...log, entry].slice(-MAX_LOG);
}

function passTurn(state: GameState): GameState {
  const to = opponentOf(state.turn);
  return { ...state, turn: to, log: pushLog(state.log, { kind: "turn", to }) };
}

function collectQuartets(state: GameState, player: PlayerId): GameState {
  let next = state;
  const counts = new Map<string, number>();
  for (const c of next.hands[player]) {
    const cat = categoryOf(c);
    counts.set(cat, (counts.get(cat) ?? 0) + 1);
  }
  for (const [cat, n] of counts) {
    if (n === 4) {
      next = {
        ...next,
        hands: {
          ...next.hands,
          [player]: next.hands[player].filter((c) => categoryOf(c) !== cat),
        } as Record<PlayerId, string[]>,
        quartets: {
          ...next.quartets,
          [player]: [...next.quartets[player], cat],
        } as Record<PlayerId, string[]>,
        log: pushLog(next.log, { kind: "quartet", by: player, categoryId: cat }),
      };
    }
  }
  return next;
}

/**
 * Restore invariants after any move: refill empty hands from the pile,
 * skip a player who can't play, and detect the end of the game.
 */
function settle(state: GameState): GameState {
  let next = state;
  for (let guard = 0; guard < 10; guard++) {
    const total = next.quartets.therapist.length + next.quartets.child.length;
    if (total === next.categoryIds.length) {
      const t = next.quartets.therapist.length;
      const c = next.quartets.child.length;
      const winner: PlayerId | "tie" = t === c ? "tie" : t > c ? "therapist" : "child";
      return {
        ...next,
        status: "finished",
        winner,
        log: pushLog(next.log, { kind: "finished", winner }),
      };
    }

    let changed = false;
    for (const p of PLAYERS) {
      if (next.hands[p].length === 0 && next.deck.length > 0) {
        const [drawn, ...rest] = next.deck;
        next = {
          ...next,
          deck: rest,
          hands: { ...next.hands, [p]: [drawn] } as Record<PlayerId, string[]>,
        };
        changed = true;
      }
    }
    if (next.hands[next.turn].length === 0) {
      next = passTurn(next);
      changed = true;
    }
    if (!changed) return next;
  }
  return next;
}

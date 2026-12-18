// "צבעוני" for two players at a "real card table".
//
// Rules (as yuval asked, like the classic shedding game):
// - 8 cards each; one number card is turned face up to start.
// - On your turn put down a card of the same colour or the same number /
//   symbol, or a "שנה צבע" at any time. Otherwise click the pile and draw one
//   card; the turn then passes.
// - עצור: the other player misses a turn (with two players: you play again).
// - שנה כיוון: with two players this also comes back to you (you play again).
// - +2: the other player draws 2, unless they answer with a +2 of their own;
//   then the next one draws 4, and so on.
// - שנה צבע: you choose the colour that is played next.
// - "Last card!" is said out loud only; the screen doesn't do it for you.
// - First to get rid of all cards wins.
//
// The computer is not the referee unless the therapist turns on "check
// cards": by default any card can be put down, and the other player has to
// notice a card that doesn't fit and send it back ("לא מתאים"). A player can
// also take back their own last card. Only the latest card can be sent back,
// and only until the next player does something.

import { type Color, COLORS, fullDeck, isCard, parseCard, sortHand } from "./cards";
import { type PlayerId, opponentOf } from "@/lib/quartets/engine";

export const HAND_SIZE = 8;

export type LogEntry =
  | { kind: "play"; by: PlayerId; cardId: string }
  | { kind: "color"; by: PlayerId; color: Color }
  | { kind: "draw"; by: PlayerId; cardId?: string } // cardId hidden from the other side
  | { kind: "back"; by: PlayerId; cardId: string; owner: PlayerId } // a card sent back to its owner's hand
  | { kind: "turn"; to: PlayerId }
  | { kind: "finished"; winner: PlayerId };

/** What a card put down changed, so it can be sent back. */
type Undo = {
  color: Color;
  turn: PlayerId;
  pendingDraw: number;
  choosingColor: boolean;
};

export type ColorsState = {
  game: "colors";
  deck: string[];
  /** Face-up pile; the last card is on top. */
  discard: string[];
  hands: Record<PlayerId, string[]>;
  turn: PlayerId;
  /** The colour to follow (the top card's colour, or the one chosen after "שנה צבע"). */
  color: Color;
  /** Cards the player whose turn it is must draw (from +2 cards). */
  pendingDraw: number;
  /** The player whose turn it is just put down "שנה צבע" and picks a colour. */
  choosingColor: boolean;
  /** The latest card put down, while it can still be sent back. */
  lastPlay: { by: PlayerId; cardId: string; undo: Undo } | null;
  /** Therapist option: only cards that fit can be put down. */
  autoCheck: boolean;
  /** Therapist option: see the child's cards. */
  showChildHand: boolean;
  status: "playing" | "finished";
  winner: PlayerId | null;
  seq: number;
  log: LogEntry[];
};

export type ColorsAction =
  | { type: "play"; cardId: string }
  | { type: "pickColor"; color: Color }
  | { type: "draw" }
  | { type: "sendBack" }
  | { type: "passTurn" }
  | { type: "autoCheck"; value: boolean }
  | { type: "showChildHand"; value: boolean };

export type ColorsErrorCode =
  | "not_your_turn"
  | "game_over"
  | "not_in_hand"
  | "doesnt_fit"
  | "pick_color_first"
  | "deck_empty"
  | "nothing_to_send_back"
  | "therapist_only";

export class ColorsError extends Error {
  constructor(public code: ColorsErrorCode) {
    super(code);
  }
}

const MAX_LOG = 30;

function shuffle<T>(items: T[], random: () => number): T[] {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export function newColorsGame(
  opts: { random?: () => number; firstPlayer?: PlayerId } = {},
  prev?: ColorsState,
): ColorsState {
  const random = opts.random ?? Math.random;
  const deck = shuffle(fullDeck(), random);
  const therapist = deck.splice(0, HAND_SIZE);
  const child = deck.splice(0, HAND_SIZE);
  // Start with a plain number card face up.
  const startAt = deck.findIndex((id) => /^\d$/.test(parseCard(id).value));
  const [start] = deck.splice(startAt, 1);
  return {
    game: "colors",
    deck,
    discard: [start],
    hands: { therapist, child },
    turn: opts.firstPlayer ?? "child",
    color: parseCard(start).color as Color,
    pendingDraw: 0,
    choosingColor: false,
    lastPlay: null,
    autoCheck: prev?.autoCheck ?? false,
    showChildHand: prev?.showChildHand ?? false,
    status: "playing",
    winner: null,
    seq: (prev?.seq ?? 0) + 1,
    log: [],
  };
}

export function upgradeColors(raw: unknown): ColorsState {
  const s = raw as Partial<ColorsState> | null;
  if (s && s.game === "colors" && Array.isArray(s.deck)) return s as ColorsState;
  return newColorsGame();
}

/** Does this card fit on the table right now? (Used only when "check cards" is on, and for hints.) */
export function fits(cardId: string, s: Pick<ColorsState, "discard" | "color" | "pendingDraw">): boolean {
  const card = parseCard(cardId);
  const top = parseCard(s.discard[s.discard.length - 1]);
  if (s.pendingDraw > 0) return card.value === "plus2";
  if (card.color === "w") return true;
  return card.color === s.color || (top.color !== "w" && card.value === top.value);
}

export function applyColorsAction(state: ColorsState, player: PlayerId, action: ColorsAction): ColorsState {
  if (action.type === "autoCheck" || action.type === "showChildHand") {
    if (player !== "therapist") throw new ColorsError("therapist_only");
    return { ...state, [action.type]: action.value, seq: state.seq + 1 };
  }

  // Sending back is possible even right after the last card ended the game.
  if (action.type === "sendBack") return sendBack(state, player);

  if (state.status !== "playing") throw new ColorsError("game_over");
  const myTurn = state.turn === player;
  const other = opponentOf(player);
  const myHand = state.hands[player];
  const next: ColorsState = { ...state, seq: state.seq + 1 };

  switch (action.type) {
    case "play": {
      if (!myTurn) throw new ColorsError("not_your_turn");
      if (state.choosingColor) throw new ColorsError("pick_color_first");
      if (!isCard(action.cardId) || !myHand.includes(action.cardId)) throw new ColorsError("not_in_hand");
      if (state.autoCheck && !fits(action.cardId, state)) throw new ColorsError("doesnt_fit");

      const card = parseCard(action.cardId);
      const undo: Undo = {
        color: state.color,
        turn: state.turn,
        pendingDraw: state.pendingDraw,
        choosingColor: state.choosingColor,
      };
      next.hands = { ...state.hands, [player]: myHand.filter((c) => c !== action.cardId) } as ColorsState["hands"];
      next.discard = [...state.discard, action.cardId];
      next.lastPlay = { by: player, cardId: action.cardId, undo };
      next.log = pushLog(state.log, { kind: "play", by: player, cardId: action.cardId });
      if (card.color !== "w") next.color = card.color;
      // Any card other than +2 ends a +2 chain (when not checked, the other
      // side may send it back instead).
      next.pendingDraw = card.value === "plus2" ? state.pendingDraw + 2 : 0;

      if (next.hands[player].length === 0) {
        next.status = "finished";
        next.winner = player;
        next.choosingColor = false;
        next.log = pushLog(next.log, { kind: "finished", winner: player });
        break;
      }
      if (card.value === "color") {
        next.choosingColor = true; // turn moves on once a colour is chosen
      } else if (card.value === "stop" || card.value === "dir") {
        // Two players: the other one is skipped, so I play again.
      } else {
        next.turn = other;
        next.log = pushLog(next.log, { kind: "turn", to: other });
      }
      break;
    }
    case "pickColor": {
      if (!myTurn || !state.choosingColor) throw new ColorsError("not_your_turn");
      if (!COLORS.includes(action.color)) throw new ColorsError("not_in_hand");
      next.color = action.color;
      next.choosingColor = false;
      next.turn = other;
      next.log = pushLog(pushLog(state.log, { kind: "color", by: player, color: action.color }), { kind: "turn", to: other });
      break;
    }
    case "draw": {
      if (!myTurn) throw new ColorsError("not_your_turn");
      if (state.choosingColor) throw new ColorsError("pick_color_first");
      let deck = state.deck;
      let discard = state.discard;
      if (deck.length === 0) {
        // Turn the played cards (all but the top one) into a new pile.
        deck = shuffle(discard.slice(0, -1), Math.random);
        discard = discard.slice(-1);
      }
      if (deck.length === 0) throw new ColorsError("deck_empty");
      const [drawn, ...rest] = deck;
      next.deck = rest;
      next.discard = discard;
      next.hands = { ...state.hands, [player]: [...myHand, drawn] } as ColorsState["hands"];
      next.lastPlay = null;
      next.log = pushLog(state.log, { kind: "draw", by: player, cardId: drawn });
      if (state.pendingDraw > 0) {
        // Drawing the +2 cards one by one; the turn passes after the last.
        next.pendingDraw = state.pendingDraw - 1;
        if (next.pendingDraw === 0) passTo(next, other);
      } else {
        passTo(next, other);
      }
      break;
    }
    case "passTurn": {
      // The therapist can move a stuck turn on; anyone may pass when there is nothing to draw.
      const nothingToDraw = state.deck.length === 0 && state.discard.length <= 1;
      if (player !== "therapist" && !(myTurn && nothingToDraw)) throw new ColorsError("not_your_turn");
      next.choosingColor = false;
      next.pendingDraw = 0;
      next.lastPlay = null;
      next.log = state.log;
      passTo(next, opponentOf(state.turn));
      break;
    }
  }
  return next;
}

function sendBack(state: ColorsState, player: PlayerId): ColorsState {
  const lp = state.lastPlay;
  if (!lp) throw new ColorsError("nothing_to_send_back");
  return {
    ...state,
    seq: state.seq + 1,
    hands: { ...state.hands, [lp.by]: [...state.hands[lp.by], lp.cardId] } as ColorsState["hands"],
    discard: state.discard.slice(0, -1),
    ...lp.undo,
    lastPlay: null,
    status: "playing",
    winner: null,
    log: pushLog(state.log, { kind: "back", by: player, cardId: lp.cardId, owner: lp.by }),
  };
}

function passTo(s: ColorsState, to: PlayerId) {
  s.turn = to;
  s.log = pushLog(s.log, { kind: "turn", to });
}

function pushLog(log: LogEntry[], entry: LogEntry): LogEntry[] {
  return [...log, entry].slice(-MAX_LOG);
}

/** What one player is allowed to see. */
export type ColorsView = {
  me: PlayerId;
  myHand: string[];
  opponentCardCount: number;
  /** Only for the therapist, and only when "show the child's cards" is on. */
  opponentHand: string[] | null;
  deckCount: number;
  /** The few top cards of the face-up pile, top last. */
  discardTop: string[];
  color: Color;
  pendingDraw: number;
  choosingColor: boolean;
  lastPlay: { by: PlayerId; cardId: string } | null;
  turn: PlayerId;
  autoCheck: boolean;
  showChildHand: boolean;
  status: ColorsState["status"];
  winner: PlayerId | null;
  seq: number;
  log: LogEntry[];
};

export function colorsViewFor(state: ColorsState, me: PlayerId): ColorsView {
  const other = opponentOf(me);
  return {
    me,
    myHand: sortHand(state.hands[me]),
    opponentCardCount: state.hands[other].length,
    opponentHand: me === "therapist" && state.showChildHand ? sortHand(state.hands[other]) : null,
    deckCount: state.deck.length,
    discardTop: state.discard.slice(-4),
    color: state.color,
    pendingDraw: state.pendingDraw,
    choosingColor: state.choosingColor,
    lastPlay: state.lastPlay ? { by: state.lastPlay.by, cardId: state.lastPlay.cardId } : null,
    turn: state.turn,
    autoCheck: state.autoCheck,
    showChildHand: state.showChildHand,
    status: state.status,
    winner: state.winner,
    seq: state.seq,
    log: state.log.map((e) => (e.kind === "draw" && e.by !== me ? { kind: "draw", by: e.by } : e)),
  };
}

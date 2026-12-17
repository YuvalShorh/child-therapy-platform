import { describe, expect, it } from "vitest";
import { categoryOf } from "./cards";
import {
  GameError,
  type GameState,
  applyAction,
  askableCards,
  newGame,
  viewFor,
} from "./engine";

function seeded(seed: number) {
  // Small deterministic PRNG (mulberry32).
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function allCards(s: GameState) {
  return [
    ...s.deck,
    ...s.hands.therapist,
    ...s.hands.child,
    ...[...s.quartets.therapist, ...s.quartets.child].flatMap((cat) =>
      [0, 1, 2, 3].map((i) => `${cat}:${i}`),
    ),
  ];
}

function base(): GameState {
  return {
    categoryIds: ["farm", "sea"],
    deck: ["sea:3", "farm:3"],
    hands: {
      therapist: ["farm:0", "sea:0", "sea:1"],
      child: ["farm:1", "farm:2", "sea:2"],
    },
    quartets: { therapist: [], child: [] },
    turn: "child",
    status: "playing",
    winner: null,
    log: [],
  };
}

describe("newGame", () => {
  it("deals every card exactly once", () => {
    const s = newGame({ random: seeded(1), categoryCount: 6, handSize: 5 });
    const cards = allCards(s);
    expect(cards).toHaveLength(24);
    expect(new Set(cards).size).toBe(24);
    expect(s.status).toBe("playing");
  });

  it("starts with the child by default", () => {
    expect(newGame({ random: seeded(2) }).turn).toBe("child");
  });
});

describe("applyAction", () => {
  it("takes the card from the opponent and keeps the turn", () => {
    const s = applyAction(base(), "child", { type: "ask", cardId: "farm:0" });
    expect(s.hands.child).toContain("farm:0");
    expect(s.hands.therapist).not.toContain("farm:0");
    expect(s.turn).toBe("child");
  });

  it("draws and passes the turn when the opponent lacks the card", () => {
    const s = applyAction(base(), "child", { type: "ask", cardId: "sea:3" });
    // The top of the pile is sea:3, which is exactly what was asked: lucky draw.
    expect(s.turn).toBe("child");
    const s2 = applyAction(
      { ...base(), deck: ["farm:3", "sea:3"] },
      "child",
      { type: "ask", cardId: "sea:3" },
    );
    expect(s2.hands.child).toContain("farm:3");
    expect(s2.turn).toBe("therapist");
  });

  it("lays down a completed quartet", () => {
    const start: GameState = { ...base(), deck: ["sea:3"], hands: {
      therapist: ["farm:0", "sea:0", "sea:1"],
      child: ["farm:1", "farm:2", "farm:3", "sea:2"],
    } };
    const s = applyAction(start, "child", { type: "ask", cardId: "farm:0" });
    expect(s.quartets.child).toEqual(["farm"]);
    expect(s.hands.child.some((c) => categoryOf(c) === "farm")).toBe(false);
  });

  it("rejects illegal moves", () => {
    expect(() => applyAction(base(), "therapist", { type: "ask", cardId: "farm:1" }))
      .toThrow(GameError);
    expect(() => applyAction(base(), "child", { type: "ask", cardId: "farm:1" }))
      .toThrow("already_have_card");
    expect(() => applyAction(base(), "child", { type: "ask", cardId: "pets:0" }))
      .toThrow("unknown_card");
    const noSea: GameState = { ...base(), hands: { ...base().hands, child: ["farm:1"] } };
    expect(() => applyAction(noSea, "child", { type: "ask", cardId: "sea:0" }))
      .toThrow("category_not_held");
  });

  it("random full games always finish with every card accounted for", () => {
    for (let seed = 1; seed <= 200; seed++) {
      const rnd = seeded(seed);
      let s = newGame({ random: rnd, categoryCount: 1 + (seed % 8), handSize: 1 + (seed % 7) });
      const total = allCards(s).length;
      for (let i = 0; i < 1000 && s.status === "playing"; i++) {
        const options = askableCards(viewFor(s, s.turn));
        expect(options.length).toBeGreaterThan(0);
        const cardId = options[Math.floor(rnd() * options.length)];
        s = applyAction(s, s.turn, { type: "ask", cardId });
        expect(allCards(s)).toHaveLength(total);
      }
      expect(s.status).toBe("finished");
      expect(s.winner).not.toBeNull();
    }
  });
});

describe("viewFor", () => {
  it("hides the opponent's hand", () => {
    const v = viewFor(base(), "child");
    expect(v.myHand).toEqual(["farm:1", "farm:2", "sea:2"]);
    expect(v.opponentCardCount).toBe(3);
    expect(JSON.stringify(v)).not.toContain("farm:0");
  });
});

import { normalizeSupabaseUrl } from "@/lib/env";
describe("normalizeSupabaseUrl", () => {
  it("strips common paste mistakes", () => {
    for (const u of ["https://a.supabase.co", "https://a.supabase.co/", " https://a.supabase.co/rest/v1/ "]) {
      expect(normalizeSupabaseUrl(u)).toBe("https://a.supabase.co");
    }
  });
});

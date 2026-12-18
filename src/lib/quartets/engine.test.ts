import { describe, expect, it } from "vitest";
import { categoryOf } from "./cards";
import {
  type GameState,
  applyAction,
  checkChildHas,
  newGame,
  upgradeState,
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
    mode: "table",
    categoryIds: ["farm", "sea"],
    deck: ["sea:3", "farm:3"],
    hands: {
      therapist: ["farm:0", "sea:0", "sea:1"],
      child: ["farm:1", "farm:2", "sea:2"],
    },
    quartets: { therapist: [], child: [] },
    turn: "child",
    request: null,
    answer: null,
    showChildHand: false,
    detectLies: false,
    voiceAsk: false,
    status: "playing",
    winner: null,
    seq: 1,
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

  it("starts with the child by default and lays nothing down by itself", () => {
    const s = newGame({ random: seeded(2) });
    expect(s.turn).toBe("child");
    expect(s.quartets).toEqual({ therapist: [], child: [] });
  });

  it("keeps the therapist's settings on a new deal", () => {
    const s = newGame({ random: seeded(3) }, { ...base(), showChildHand: true });
    expect(s.showChildHand).toBe(true);
  });

  it("replaces games saved by the old automatic version", () => {
    expect(upgradeState({ deck: [], hands: {} }).mode).toBe("table");
    const b = base();
    expect(upgradeState(b)).toEqual(b);
    const { detectLies: _, ...older } = b;
    void _;
    expect(upgradeState(older).detectLies).toBe(false);
  });
});

describe("table actions", () => {
  it("nothing moves until the asked player hands a card over", () => {
    let s = applyAction(base(), "child", { type: "request", cardId: "farm:0" });
    expect(s.request).toBe("farm:0");
    expect(s.hands.therapist).toContain("farm:0");
    s = applyAction(s, "therapist", { type: "give", cardId: "farm:0" });
    expect(s.hands.child).toContain("farm:0");
    expect(s.hands.therapist).not.toContain("farm:0");
    expect(s.answer).toBe("gave");
    expect(s.turn).toBe("child"); // the turn does not move by itself
  });

  it("no referee: the asked player may say 'no' even when they have it", () => {
    const s = applyAction(base(), "therapist", { type: "no" });
    expect(s.answer).toBe("no");
    expect(s.hands.therapist).toContain("farm:0");
  });

  it("drawing is a click by the asker, and then the turn passes by itself", () => {
    expect(() => applyAction(base(), "therapist", { type: "draw" })).toThrow("not_your_turn");
    let s = applyAction(base(), "child", { type: "request", cardId: "farm:0" });
    s = applyAction(s, "therapist", { type: "no" });
    s = applyAction(s, "child", { type: "draw" });
    expect(s.hands.child).toContain("sea:3");
    expect(s.deck).toEqual(["farm:3"]);
    expect(s.turn).toBe("therapist");
    expect(s.request).toBeNull();
    expect(s.answer).toBeNull();
  });

  it("the asker can also end the turn without drawing", () => {
    const s = applyAction(base(), "child", { type: "endTurn" });
    expect(s.turn).toBe("therapist");
  });

  it("a player with an empty hand may draw even out of turn", () => {
    const s = applyAction({ ...base(), hands: { ...base().hands, therapist: [] } }, "therapist", { type: "draw" });
    expect(s.hands.therapist).toEqual(["sea:3"]);
    expect(s.turn).toBe("child"); // not their turn, so nothing passes
  });

  it("quartets are laid down only by hand, and only real ones", () => {
    const start: GameState = {
      ...base(),
      hands: { therapist: ["sea:0", "sea:1"], child: ["farm:0", "farm:1", "farm:2", "farm:3", "sea:2"] },
      deck: ["sea:3"],
    };
    expect(() => applyAction(start, "child", { type: "layDown", categoryId: "sea" })).toThrow("not_a_quartet");
    const s = applyAction(start, "child", { type: "layDown", categoryId: "farm" });
    expect(s.quartets.child).toEqual(["farm"]);
    expect(s.hands.child).toEqual(["sea:2"]);
    expect(s.status).toBe("playing");
  });

  it("the game ends when every quartet is on the table", () => {
    let s: GameState = {
      ...base(),
      deck: [],
      quartets: { therapist: ["sea"], child: [] },
      hands: { therapist: [], child: ["farm:0", "farm:1", "farm:2", "farm:3"] },
    };
    s = applyAction(s, "child", { type: "layDown", categoryId: "farm" });
    expect(s.status).toBe("finished");
    expect(s.winner).toBe("tie");
  });

  it("guards whose action it is", () => {
    expect(() => applyAction(base(), "therapist", { type: "request", cardId: "farm:1" })).toThrow("not_your_turn");
    expect(() => applyAction(base(), "child", { type: "give", cardId: "farm:1" })).toThrow("not_your_turn");
    expect(() => applyAction(base(), "therapist", { type: "give", cardId: "farm:1" })).toThrow("not_in_hand");
    expect(() => applyAction(base(), "child", { type: "request", cardId: "pets:0" })).toThrow("unknown_card");
    expect(() => applyAction(base(), "child", { type: "showChildHand", value: true })).toThrow("therapist_only");
    // The therapist can move a stuck turn along; the child cannot.
    expect(applyAction(base(), "therapist", { type: "endTurn" }).turn).toBe("therapist");
    expect(() => applyAction({ ...base(), turn: "therapist" }, "child", { type: "endTurn" })).toThrow("not_your_turn");
  });

  it("random full games played by hand always finish with every card accounted for", () => {
    for (let seed = 1; seed <= 100; seed++) {
      const rnd = seeded(seed);
      let s = newGame({ random: rnd, categoryCount: 2 + (seed % 7), handSize: 1 + (seed % 7) });
      const total = allCards(s).length;
      for (let i = 0; i < 3000 && s.status === "playing"; i++) {
        const asker = s.turn;
        const asked = asker === "child" ? "therapist" : "child";
        for (const p of [asker, asked] as const) {
          const full = [...new Set(s.hands[p].map(categoryOf))].find(
            (c) => s.hands[p].filter((x) => categoryOf(x) === c).length === 4,
          );
          if (full) s = applyAction(s, p, { type: "layDown", categoryId: full });
        }
        if (s.status !== "playing") break;
        const wanted = s.hands[asker].length ? categoryOf(s.hands[asker][0]) : null;
        const match = s.hands[asked].find((c) => categoryOf(c) === wanted);
        if (match) s = applyAction(s, asked, { type: "give", cardId: match });
        else {
          s = applyAction(s, asked, { type: "no" });
          s = applyAction(s, asker, s.deck.length ? { type: "draw" } : { type: "endTurn" });
        }
        expect(allCards(s)).toHaveLength(total);
      }
      expect(s.status).toBe("finished");
    }
  });
});

describe("detect lies (therapist option)", () => {
  const childSaysNo = (s: GameState) => {
    s = { ...s, turn: "therapist" };
    s = applyAction(s, "therapist", { type: "request", cardId: "farm:1" });
    return applyAction(s, "child", { type: "no" });
  };

  it("is off by default: nobody is told anything", () => {
    const s = childSaysNo(base());
    expect(viewFor(s, "therapist").lieCheck).toBeNull();
    expect(() => checkChildHas(s, "therapist", "farm:1")).toThrow("therapist_only");
  });

  it("tells only the therapist when the child said 'no' but has the card", () => {
    let s = applyAction(base(), "therapist", { type: "detectLies", value: true });
    s = childSaysNo(s);
    expect(viewFor(s, "therapist").lieCheck).toEqual({ cardId: "farm:1", has: true });
    expect(viewFor(s, "child").lieCheck).toBeNull();
    expect(checkChildHas(s, "therapist", "farm:1")).toBe(true);
    expect(checkChildHas(s, "therapist", "farm:0")).toBe(false);
    expect(() => checkChildHas(s, "child", "farm:0")).toThrow("therapist_only");
    expect(() => applyAction(s, "child", { type: "detectLies", value: false })).toThrow("therapist_only");
  });

  it("voice asking is a therapist setting that survives a new deal", () => {
    expect(() => applyAction(base(), "child", { type: "voiceAsk", value: true })).toThrow("therapist_only");
    const s = applyAction(base(), "therapist", { type: "voiceAsk", value: true });
    expect(viewFor(s, "child").voiceAsk).toBe(true);
    expect(newGame({}, s).voiceAsk).toBe(true);
  });

  it("survives a new deal", () => {
    const s = applyAction(base(), "therapist", { type: "detectLies", value: true });
    expect(newGame({}, s).detectLies).toBe(true);
  });
});

describe("viewFor", () => {
  it("hides the opponent's hand and the card they drew", () => {
    const s = applyAction(base(), "child", { type: "draw" });
    const v = viewFor(s, "therapist");
    expect(v.opponentHand).toBeNull();
    expect(JSON.stringify(v)).not.toContain("farm:1");
    expect(JSON.stringify(v)).not.toContain("sea:3");
    expect(JSON.stringify(viewFor(s, "child"))).toContain("sea:3");
  });

  it("shows the child's cards to the therapist only when turned on", () => {
    const s = applyAction(base(), "therapist", { type: "showChildHand", value: true });
    expect(viewFor(s, "therapist").opponentHand).toEqual(["farm:1", "farm:2", "sea:2"]);
    expect(viewFor(s, "child").opponentHand).toBeNull();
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

import { matchSpokenCard } from "./cards";
describe("matchSpokenCard", () => {
  const all = ["farm", "safari", "sea", "birds", "insects", "pets", "forest", "reptiles"];
  it("finds the animal in a spoken question", () => {
    expect(matchSpokenCard(["יש לך פרה?"], all)).toBe("farm:0");
    expect(matchSpokenCard(["יש לך את הפרה"], all)).toBe("farm:0");
    expect(matchSpokenCard(["יש לך ג'ירפה"], all)).toBe("safari:2");
    expect(matchSpokenCard(["יש לך גירפה"], all)).toBe("safari:2");
    expect(matchSpokenCard(["יש לך פרת משה רבנו"], all)).toBe("insects:2");
  });
  it("does not confuse similar words", () => {
    expect(matchSpokenCard(["יש לך צבי"], all)).toBe("forest:2");
    expect(matchSpokenCard(["יש לך צב ים"], all)).toBe("sea:3");
  });
  it("only looks at categories in play, and tries the next guess", () => {
    expect(matchSpokenCard(["יש לך פרה"], ["sea"])).toBeNull();
    expect(matchSpokenCard(["משהו אחר", "יש לך דולפין"], ["sea"])).toBe("sea:0");
    expect(matchSpokenCard(["שלום"], all)).toBeNull();
  });
});

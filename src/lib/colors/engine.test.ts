import { describe, expect, it } from "vitest";
import { fullDeck } from "./cards";
import { type ColorsState, HAND_SIZE, applyColorsAction, colorsViewFor, fits, newColorsGame, upgradeColors } from "./engine";

function base(over: Partial<ColorsState> = {}): ColorsState {
  return {
    game: "colors",
    deck: ["g:1:a", "g:2:a", "g:3:a", "g:4:a"],
    discard: ["r:5:a"],
    hands: {
      child: ["r:7:a", "b:5:a", "y:9:a", "r:stop:a", "r:plus2:a", "w:color:1"],
      therapist: ["y:1:a", "r:plus2:b", "b:dir:a"],
    },
    turn: "child",
    color: "r",
    pendingDraw: 0,
    choosingColor: false,
    lastPlay: null,
    autoCheck: false,
    showChildHand: false,
    status: "playing",
    winner: null,
    seq: 1,
    log: [],
    ...over,
  };
}

describe("newColorsGame", () => {
  it("deals 8 each, a number card on top, every card once", () => {
    const s = newColorsGame();
    expect(s.hands.child).toHaveLength(HAND_SIZE);
    expect(s.hands.therapist).toHaveLength(HAND_SIZE);
    expect(s.discard[0]).toMatch(/^[rygb]:\d:/);
    const all = [...s.deck, ...s.discard, ...s.hands.child, ...s.hands.therapist].sort();
    expect(all).toEqual(fullDeck().sort());
    expect(s.turn).toBe("child");
  });
  it("replaces a broken saved game", () => {
    expect(upgradeColors(null).game).toBe("colors");
  });
});

describe("playing cards", () => {
  it("a number card passes the turn and sets the colour", () => {
    const s = applyColorsAction(base(), "child", { type: "play", cardId: "b:5:a" });
    expect(s.turn).toBe("therapist");
    expect(s.color).toBe("b");
    expect(s.discard.at(-1)).toBe("b:5:a");
    expect(s.hands.child).not.toContain("b:5:a");
  });
  it("stop and change-direction let the same player go again", () => {
    let s = applyColorsAction(base(), "child", { type: "play", cardId: "r:stop:a" });
    expect(s.turn).toBe("child");
    s = applyColorsAction(base({ turn: "therapist" }), "therapist", { type: "play", cardId: "b:dir:a" });
    expect(s.turn).toBe("therapist");
  });
  it("change colour waits for a colour, then passes the turn", () => {
    let s = applyColorsAction(base(), "child", { type: "play", cardId: "w:color:1" });
    expect(s.choosingColor).toBe(true);
    expect(s.turn).toBe("child");
    expect(() => applyColorsAction(s, "child", { type: "draw" })).toThrow("pick_color_first");
    s = applyColorsAction(s, "child", { type: "pickColor", color: "g" });
    expect(s.color).toBe("g");
    expect(s.turn).toBe("therapist");
  });
  it("+2 stacks, then the next player draws them one by one", () => {
    let s = applyColorsAction(base(), "child", { type: "play", cardId: "r:plus2:a" });
    expect(s.pendingDraw).toBe(2);
    s = applyColorsAction(s, "therapist", { type: "play", cardId: "r:plus2:b" });
    expect(s.pendingDraw).toBe(4);
    expect(s.turn).toBe("child");
    for (let i = 0; i < 3; i++) {
      s = applyColorsAction(s, "child", { type: "draw" });
      expect(s.turn).toBe("child");
    }
    s = applyColorsAction(s, "child", { type: "draw" });
    expect(s.pendingDraw).toBe(0);
    expect(s.turn).toBe("therapist");
  });
  it("only the player whose turn it is may play", () => {
    expect(() => applyColorsAction(base(), "therapist", { type: "play", cardId: "y:1:a" })).toThrow("not_your_turn");
  });
  it("with no checking a card that doesn't fit can be put down", () => {
    const s = applyColorsAction(base(), "child", { type: "play", cardId: "y:9:a" });
    expect(s.discard.at(-1)).toBe("y:9:a");
  });
  it("with checking on, a card that doesn't fit is refused", () => {
    expect(() => applyColorsAction(base({ autoCheck: true }), "child", { type: "play", cardId: "y:9:a" })).toThrow("doesnt_fit");
    expect(fits("b:5:a", base())).toBe(true); // same number
    expect(fits("r:7:a", base())).toBe(true); // same colour
    expect(fits("w:color:1", base())).toBe(true);
    expect(fits("r:7:a", base({ pendingDraw: 2 }))).toBe(false);
  });
  it("the last card wins", () => {
    const s = applyColorsAction(base({ hands: { child: ["r:7:a"], therapist: ["y:1:a"] } }), "child", { type: "play", cardId: "r:7:a" });
    expect(s.status).toBe("finished");
    expect(s.winner).toBe("child");
  });
});

describe("drawing", () => {
  it("draws one card and passes the turn", () => {
    const s = applyColorsAction(base(), "child", { type: "draw" });
    expect(s.hands.child).toContain("g:1:a");
    expect(s.turn).toBe("therapist");
  });
  it("reshuffles the played cards when the pile is empty", () => {
    const s = applyColorsAction(base({ deck: [], discard: ["g:1:a", "g:2:a", "r:5:a"] }), "child", { type: "draw" });
    expect(s.discard).toEqual(["r:5:a"]);
    expect(s.deck).toHaveLength(1);
  });
});

describe("sending a card back", () => {
  it("the other player sends back a card that doesn't fit", () => {
    let s = applyColorsAction(base(), "child", { type: "play", cardId: "y:9:a" });
    s = applyColorsAction(s, "therapist", { type: "sendBack" });
    expect(s.hands.child).toContain("y:9:a");
    expect(s.discard).toEqual(["r:5:a"]);
    expect(s.turn).toBe("child");
    expect(s.color).toBe("r");
  });
  it("undoes a +2 and a chosen colour", () => {
    let s = applyColorsAction(base(), "child", { type: "play", cardId: "w:color:1" });
    s = applyColorsAction(s, "child", { type: "pickColor", color: "b" });
    s = applyColorsAction(s, "therapist", { type: "sendBack" });
    expect(s).toMatchObject({ color: "r", turn: "child", choosingColor: false });
    s = applyColorsAction(base(), "child", { type: "play", cardId: "r:plus2:a" });
    s = applyColorsAction(s, "therapist", { type: "sendBack" });
    expect(s.pendingDraw).toBe(0);
  });
  it("reopens a game won with a card that didn't fit", () => {
    let s = applyColorsAction(base({ hands: { child: ["y:9:a"], therapist: ["y:1:a"] } }), "child", { type: "play", cardId: "y:9:a" });
    s = applyColorsAction(s, "therapist", { type: "sendBack" });
    expect(s.status).toBe("playing");
    expect(s.winner).toBeNull();
  });
  it("is not possible once the next player drew", () => {
    let s = applyColorsAction(base(), "child", { type: "play", cardId: "b:5:a" });
    s = applyColorsAction(s, "therapist", { type: "draw" });
    expect(() => applyColorsAction(s, "therapist", { type: "sendBack" })).toThrow("nothing_to_send_back");
  });
});

describe("views and settings", () => {
  it("hides the other hand and the other side's drawn card", () => {
    const s = applyColorsAction(base(), "child", { type: "draw" });
    const v = colorsViewFor(s, "therapist");
    expect(v.opponentHand).toBeNull();
    expect(v.opponentCardCount).toBe(7);
    expect(v.log.find((e) => e.kind === "draw")).toEqual({ kind: "draw", by: "child" });
  });
  it("only the therapist changes settings", () => {
    expect(() => applyColorsAction(base(), "child", { type: "autoCheck", value: true })).toThrow("therapist_only");
    const s = applyColorsAction(base(), "therapist", { type: "showChildHand", value: true });
    expect(colorsViewFor(s, "therapist").opponentHand).toHaveLength(6);
  });
});

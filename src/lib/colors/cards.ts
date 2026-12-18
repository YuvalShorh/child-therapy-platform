// "צבעוני": a shedding card game for two (match the colour or the number,
// get rid of all your cards). Our own cards and names.
//
// Card ids: "<color>:<value>:<copy>", e.g. "r:7:a", "b:stop:b", "w:color:3".

export type Color = "r" | "y" | "g" | "b";
export const COLORS: Color[] = ["r", "y", "g", "b"];

export type Value = "1" | "2" | "3" | "4" | "5" | "6" | "7" | "8" | "9" | "stop" | "dir" | "plus2" | "color";
export const NUMBERS: Value[] = ["1", "2", "3", "4", "5", "6", "7", "8", "9"];
export const ACTIONS: Value[] = ["stop", "dir", "plus2"];

export type Card = { id: string; color: Color | "w"; value: Value };

export const COLOR_INFO: Record<Color, { name: string; hex: string; dark: string }> = {
  r: { name: "אדום", hex: "#ef4444", dark: "#b91c1c" },
  y: { name: "צהוב", hex: "#facc15", dark: "#a16207" },
  g: { name: "ירוק", hex: "#22c55e", dark: "#15803d" },
  b: { name: "כחול", hex: "#3b82f6", dark: "#1d4ed8" },
};

export const VALUE_NAME: Record<Value, string> = {
  "1": "1", "2": "2", "3": "3", "4": "4", "5": "5", "6": "6", "7": "7", "8": "8", "9": "9",
  stop: "עצור",
  dir: "שנה כיוון",
  plus2: "+2",
  color: "שנה צבע",
};

/** The full deck: every number and action twice in each colour, plus 4 colour changers. */
export function fullDeck(): string[] {
  const ids: string[] = [];
  for (const c of COLORS) {
    for (const v of [...NUMBERS, ...ACTIONS]) {
      ids.push(`${c}:${v}:a`, `${c}:${v}:b`);
    }
  }
  for (let i = 1; i <= 4; i++) ids.push(`w:color:${i}`);
  return ids;
}

const ALL = new Set(fullDeck());

export function isCard(id: string): boolean {
  return ALL.has(id);
}

export function parseCard(id: string): Card {
  if (!ALL.has(id)) throw new Error(`unknown card ${id}`);
  const [color, value] = id.split(":") as [Card["color"], Value];
  return { id, color, value };
}

export function cardName(id: string): string {
  const c = parseCard(id);
  if (c.color === "w") return VALUE_NAME.color;
  return `${VALUE_NAME[c.value]} ${COLOR_INFO[c.color].name}`;
}

const ORDER: Value[] = [...NUMBERS, ...ACTIONS, "color"];

/** Hand order: by colour, then number, actions last; colour changers at the end. */
export function sortHand(hand: string[]): string[] {
  const rank = (id: string) => {
    const c = parseCard(id);
    const ci = c.color === "w" ? 4 : COLORS.indexOf(c.color);
    return ci * 100 + ORDER.indexOf(c.value);
  };
  return [...hand].sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
}

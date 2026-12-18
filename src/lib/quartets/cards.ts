// Animal-themed quartets deck. Each category ("רביעייה") has exactly 4 cards.
// Card art is emoji for now, so there are no image licensing issues; it can
// be swapped for illustrations later without touching the game logic.

export type Card = {
  id: string; // `${categoryId}:${index}`
  categoryId: string;
  name: string;
  emoji: string;
};

export type Category = {
  id: string;
  name: string;
  color: string; // card frame colour (Tailwind-compatible hex)
  cards: Card[];
};

type RawCategory = {
  id: string;
  name: string;
  color: string;
  cards: [string, string][]; // [name, emoji]
};

const RAW: RawCategory[] = [
  {
    id: "farm",
    name: "חיות משק",
    color: "#d97706",
    cards: [
      ["פרה", "🐄"],
      ["כבשה", "🐑"],
      ["תרנגולת", "🐔"],
      ["סוס", "🐴"],
    ],
  },
  {
    id: "safari",
    name: "חיות ספארי",
    color: "#ca8a04",
    cards: [
      ["אריה", "🦁"],
      ["פיל", "🐘"],
      ["ג'ירפה", "🦒"],
      ["זברה", "🦓"],
    ],
  },
  {
    id: "sea",
    name: "חיות ים",
    color: "#0284c7",
    cards: [
      ["דולפין", "🐬"],
      ["לווייתן", "🐋"],
      ["תמנון", "🐙"],
      ["צב ים", "🐢"],
    ],
  },
  {
    id: "birds",
    name: "ציפורים",
    color: "#16a34a",
    cards: [
      ["תוכי", "🦜"],
      ["ינשוף", "🦉"],
      ["פינגווין", "🐧"],
      ["נשר", "🦅"],
    ],
  },
  {
    id: "insects",
    name: "חרקים",
    color: "#db2777",
    cards: [
      ["פרפר", "🦋"],
      ["דבורה", "🐝"],
      ["פרת משה רבנו", "🐞"],
      ["נמלה", "🐜"],
    ],
  },
  {
    id: "pets",
    name: "חיות מחמד",
    color: "#9333ea",
    cards: [
      ["כלב", "🐶"],
      ["חתול", "🐱"],
      ["ארנב", "🐰"],
      ["אוגר", "🐹"],
    ],
  },
  {
    id: "forest",
    name: "חיות יער",
    color: "#15803d",
    cards: [
      ["דוב", "🐻"],
      ["שועל", "🦊"],
      ["צבי", "🦌"],
      ["סנאי", "🐿️"],
    ],
  },
  {
    id: "reptiles",
    name: "זוחלים ודו־חיים",
    color: "#65a30d",
    cards: [
      ["צפרדע", "🐸"],
      ["נחש", "🐍"],
      ["תנין", "🐊"],
      ["לטאה", "🦎"],
    ],
  },
];

export const CATEGORIES: Category[] = RAW.map((c) => ({
  id: c.id,
  name: c.name,
  color: c.color,
  cards: c.cards.map(([name, emoji], i) => ({
    id: `${c.id}:${i}`,
    categoryId: c.id,
    name,
    emoji,
  })),
}));

const CARD_INDEX = new Map<string, Card>(
  CATEGORIES.flatMap((c) => c.cards.map((card) => [card.id, card] as const)),
);
const CATEGORY_INDEX = new Map(CATEGORIES.map((c) => [c.id, c] as const));

export function getCard(id: string): Card {
  const card = CARD_INDEX.get(id);
  if (!card) throw new Error(`Unknown card: ${id}`);
  return card;
}

export function getCategory(id: string): Category {
  const cat = CATEGORY_INDEX.get(id);
  if (!cat) throw new Error(`Unknown category: ${id}`);
  return cat;
}

export function categoryOf(cardId: string): string {
  return getCard(cardId).categoryId;
}

// ---------------------------------------------------------------------------
// Voice asking: find which card a player named out loud ("יש לך פרה?").

/** Other ways a name may come back from speech recognition. */
const ALIASES: Record<string, string[]> = {
  "insects:2": ["פרת משה רבינו"],
  "sea:1": ["לויתן"],
  "sea:3": ["צב הים"],
  "birds:2": ["פינגוין"],
  "farm:2": ["תרנגול"],
};

function normalize(text: string): string[] {
  return text
    .replace(/[\u0591-\u05C7]/g, "") // niqqud
    .replace(/['"׳״`]/g, "") // ג'ירפה -> גירפה
    .replace(/[^\u05D0-\u05EAa-z0-9]+/gi, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
}

const PREFIXES = "הובלמש";

function containsPhrase(words: string[], phrase: string[]): boolean {
  for (let i = 0; i + phrase.length <= words.length; i++) {
    const first = words[i];
    const firstOk =
      first === phrase[0] ||
      (first.length === phrase[0].length + 1 && PREFIXES.includes(first[0]) && first.slice(1) === phrase[0]);
    if (firstOk && phrase.slice(1).every((w, j) => words[i + 1 + j] === w)) return true;
  }
  return false;
}

/**
 * Given what speech recognition heard (best guesses first), return the card
 * that was named, looking only at the given categories. Longest name wins,
 * so "צב ים" beats "צבי" and "פרת משה רבנו" beats nothing else by accident.
 */
export function matchSpokenCard(heard: string[], categoryIds: string[]): string | null {
  const candidates = CATEGORIES.filter((c) => categoryIds.includes(c.id))
    .flatMap((c) => c.cards)
    .flatMap((card) => [card.name, ...(ALIASES[card.id] ?? [])].map((n) => ({ id: card.id, words: normalize(n) })))
    .sort((a, b) => b.words.join(" ").length - a.words.join(" ").length);
  for (const text of heard) {
    const words = normalize(text);
    const hit = candidates.find((c) => containsPhrase(words, c.words));
    if (hit) return hit.id;
  }
  return null;
}

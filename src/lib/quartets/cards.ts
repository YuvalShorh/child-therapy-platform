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

// Shared between server and browser (no secrets here).

/** What fills the screen: just the cameras, or one of the games. */
export type Activity = "video" | "quartets" | "colors";

export const ACTIVITIES: { id: Activity; label: string; icon: string }[] = [
  { id: "video", label: "רק מצלמות", icon: "🎥" },
  { id: "quartets", label: "רביעיות", icon: "🃏" },
  { id: "colors", label: "צבעוני", icon: "🌈" },
];

export function isActivity(v: unknown): v is Activity {
  return ACTIVITIES.some((a) => a.id === v);
}

/** The meeting as a whole, apart from any one game. */
export type RoomState = {
  activity: Activity;
  /** When the therapist opened the room for this meeting (ISO), for the meeting clock. */
  openedAt: string | null;
  /** The therapist ended the meeting; the child sees a goodbye screen. */
  ended: boolean;
};

export type RoomView = RoomState & { now: string };

export const DEFAULT_ROOM: RoomState = { activity: "video", openedAt: null, ended: false };

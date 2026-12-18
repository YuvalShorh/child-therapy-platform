import "server-only";
import { after } from "next/server";
import { type ColorsState, newColorsGame, upgradeColors } from "@/lib/colors/engine";
import { type GameState, newGame, upgradeState } from "@/lib/quartets/engine";
import { DEFAULT_ROOM, type RoomState, isActivity } from "@/lib/room-types";
import { createAdminClient } from "@/lib/supabase/server";

export function channelName(sessionId: string) {
  return `session:${sessionId}`;
}

/**
 * Everything saved for one session, in game_states.state:
 * the meeting itself (what is on screen, the clock) and each game's own state,
 * so switching to cameras and back continues the game where it stopped.
 */
export type Stored = { room: RoomState; quartets: GameState; colors?: ColorsState };

type Row = { stored: Stored; version: number };

/** Older rows held only the quartets game. */
function upgradeStored(raw: unknown): Stored {
  const o = raw as Record<string, unknown> | null;
  if (o && typeof o === "object" && "room" in o) {
    const room = { ...DEFAULT_ROOM, ...(o.room as Partial<RoomState>) };
    if (!isActivity(room.activity)) room.activity = "video";
    return { room, quartets: upgradeState(o.quartets), colors: o.colors ? upgradeColors(o.colors) : undefined };
  }
  return { room: { ...DEFAULT_ROOM }, quartets: upgradeState(raw) };
}

async function load(sessionId: string): Promise<Row> {
  const admin = createAdminClient();
  const { data, error } = await admin
    .from("game_states")
    .select("state, version")
    .eq("session_id", sessionId)
    .maybeSingle();
  if (error) throw error;
  if (data) return { stored: upgradeStored(data.state), version: data.version as number };

  const stored: Stored = { room: { ...DEFAULT_ROOM }, quartets: newGame() };
  const { error: insertError } = await admin
    .from("game_states")
    .insert({ session_id: sessionId, state: stored, version: 1 });
  // Another request may have created it at the same moment: just re-read.
  if (insertError && insertError.code !== "23505") throw insertError;
  if (insertError) return load(sessionId);
  return { stored, version: 1 };
}

export async function getStored(sessionId: string): Promise<Stored> {
  return (await load(sessionId)).stored;
}

export async function getGame(sessionId: string): Promise<GameState> {
  return (await getStored(sessionId)).quartets;
}

/** "צבעוני" is dealt the first time it is opened. */
export async function getColors(sessionId: string): Promise<ColorsState> {
  return (await getStored(sessionId)).colors ?? (await updateColors(sessionId, (s) => s));
}

export async function updateColors(
  sessionId: string,
  change: (state: ColorsState) => ColorsState,
): Promise<ColorsState> {
  const next = await update(sessionId, "game", (s) => {
    const cur = s.colors ?? newColorsGame();
    const colors = change(cur);
    return colors === s.colors ? s : { ...s, colors };
  });
  return next.colors!;
}

export async function getRoom(sessionId: string): Promise<RoomState> {
  return (await getStored(sessionId)).room;
}

/**
 * Apply a change with optimistic locking (compare-and-swap on `version`),
 * then tell both browsers what changed so they refetch their own view.
 * Returning the same object from `change` means "nothing to save".
 */
async function update(
  sessionId: string,
  event: "game" | "room",
  change: (stored: Stored) => Stored,
): Promise<Stored> {
  const admin = createAdminClient();
  for (let attempt = 0; attempt < 5; attempt++) {
    const { stored, version } = await load(sessionId);
    const next = change(stored);
    if (next === stored) return stored;
    const { data, error } = await admin
      .from("game_states")
      .update({ state: next, version: version + 1, updated_at: new Date().toISOString() })
      .eq("session_id", sessionId)
      .eq("version", version)
      .select("version");
    if (error) throw error;
    if (data && data.length === 1) {
      // Tell the other screen once this reply is on its way, so the player
      // who clicked doesn't wait for the broadcast.
      const v = version + 1;
      after(() => notify(sessionId, event, v));
      return next;
    }
  }
  throw new Error("Game state is busy, please retry");
}

export async function updateGame(
  sessionId: string,
  change: (state: GameState) => GameState,
): Promise<GameState> {
  const next = await update(sessionId, "game", (s) => ({ ...s, quartets: change(s.quartets) }));
  return next.quartets;
}

export async function updateRoom(
  sessionId: string,
  change: (room: RoomState) => RoomState,
): Promise<RoomState> {
  const next = await update(sessionId, "room", (s) => {
    const room = change(s.room);
    return room === s.room ? s : { ...s, room };
  });
  return next.room;
}

async function notify(sessionId: string, event: "game" | "room", version: number) {
  // The broadcast carries no game data, only "something changed", so it is
  // safe on a public channel. Each browser then fetches its own private view.
  const admin = createAdminClient();
  const channel = admin.channel(channelName(sessionId));
  try {
    await channel.httpSend(event, { version });
  } catch (e) {
    console.error("realtime notify failed", e);
  } finally {
    await admin.removeChannel(channel);
  }
}

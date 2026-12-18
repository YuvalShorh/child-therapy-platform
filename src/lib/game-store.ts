import "server-only";
import { after } from "next/server";
import { type GameState, newGame, upgradeState } from "@/lib/quartets/engine";
import { createAdminClient } from "@/lib/supabase/server";

export function channelName(sessionId: string) {
  return `session:${sessionId}`;
}

type Row = { state: GameState; version: number };

async function load(sessionId: string): Promise<Row> {
  const admin = createAdminClient();
  const { data, error } = await admin
    .from("game_states")
    .select("state, version")
    .eq("session_id", sessionId)
    .maybeSingle();
  if (error) throw error;
  if (data) return { state: upgradeState(data.state), version: data.version as number };

  const state = newGame();
  const { error: insertError } = await admin
    .from("game_states")
    .insert({ session_id: sessionId, state, version: 1 });
  // Another request may have created it at the same moment: just re-read.
  if (insertError && insertError.code !== "23505") throw insertError;
  if (insertError) return load(sessionId);
  return { state, version: 1 };
}

export async function getGame(sessionId: string): Promise<GameState> {
  return (await load(sessionId)).state;
}

/**
 * Apply a change with optimistic locking (compare-and-swap on `version`),
 * then tell both browsers to refetch their own view.
 */
export async function updateGame(
  sessionId: string,
  change: (state: GameState) => GameState,
): Promise<GameState> {
  const admin = createAdminClient();
  for (let attempt = 0; attempt < 5; attempt++) {
    const { state, version } = await load(sessionId);
    const next = change(state);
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
      after(() => notify(sessionId, v));
      return next;
    }
  }
  throw new Error("Game state is busy, please retry");
}

async function notify(sessionId: string, version: number) {
  // The broadcast carries no game data, only "something changed", so it is
  // safe on a public channel. Each browser then fetches its own private view.
  const admin = createAdminClient();
  const channel = admin.channel(channelName(sessionId));
  try {
    await channel.httpSend("game", { version });
  } catch (e) {
    console.error("realtime notify failed", e);
  } finally {
    await admin.removeChannel(channel);
  }
}

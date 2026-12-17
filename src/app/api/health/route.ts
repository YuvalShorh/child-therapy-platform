import { RoomServiceClient } from "livekit-server-sdk";
import { createAdminClient } from "@/lib/supabase/server";

// Setup check: says which pieces are configured and working, never the values.
export async function GET() {
  const checks: Record<string, string> = {};
  const has = (n: string) => (process.env[n] ? "set" : "MISSING");
  for (const n of [
    "NEXT_PUBLIC_SUPABASE_URL",
    "NEXT_PUBLIC_SUPABASE_ANON_KEY",
    "SUPABASE_SERVICE_ROLE_KEY",
    "NEXT_PUBLIC_LIVEKIT_URL",
    "LIVEKIT_API_KEY",
    "LIVEKIT_API_SECRET",
  ]) checks[n] = has(n);

  const key = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
  checks.serviceKeyKind = key.startsWith("sb_secret_")
    ? "secret key (ok)"
    : key.startsWith("sb_publishable_")
      ? "WRONG: this is the publishable key, use the secret key"
      : key.startsWith("eyJ")
        ? "legacy JWT key"
        : "unknown";
  checks.livekitUrl = (process.env.NEXT_PUBLIC_LIVEKIT_URL ?? "").startsWith("wss://")
    ? "ok"
    : "WRONG: must start with wss://";

  for (const table of ["therapy_sessions", "game_states"]) {
    try {
      const { error } = await createAdminClient().from(table).select("*").limit(1);
      checks[`admin:${table}`] = error ? `ERROR ${error.code}: ${error.message}` : "ok";
    } catch (e) {
      checks[`admin:${table}`] = `ERROR ${(e as Error).message}`;
    }
  }
  // Verifies that the LiveKit URL, key and secret belong to the same project.
  try {
    const host = (process.env.NEXT_PUBLIC_LIVEKIT_URL ?? "").trim().replace(/^wss:/, "https:");
    const rooms = await new RoomServiceClient(
      host,
      process.env.LIVEKIT_API_KEY?.trim(),
      process.env.LIVEKIT_API_SECRET?.trim(),
    ).listRooms();
    checks.livekit = `ok (${rooms.length} active rooms)`;
  } catch (e) {
    checks.livekit = `ERROR ${(e as Error).message}`;
  }
  return Response.json(checks);
}

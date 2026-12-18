import "server-only";
import { randomBytes } from "node:crypto";
import type { PlayerId } from "@/lib/quartets/engine";
import { createAdminClient, currentTherapistId } from "@/lib/supabase/server";

/**
 * How a browser proves who it is:
 * - the therapist: signed-in Supabase cookie + the session id they own
 * - the child: the secret join token from the link (no account)
 */
import type { Credential } from "@/lib/participant-types";
export type { Credential };

export type Participant = {
  sessionId: string;
  role: PlayerId;
  displayName: string;
};

export function newJoinToken(): string {
  return randomBytes(18).toString("base64url");
}

export function parseCredential(input: unknown): Credential | null {
  if (!input || typeof input !== "object") return null;
  const o = input as Record<string, unknown>;
  if (typeof o.joinToken === "string" && o.joinToken.length >= 20) {
    return { joinToken: o.joinToken };
  }
  if (typeof o.sessionId === "string" && /^[0-9a-f-]{36}$/i.test(o.sessionId)) {
    return { sessionId: o.sessionId };
  }
  return null;
}

export async function resolveParticipant(cred: Credential): Promise<Participant | null> {
  const admin = createAdminClient();

  if ("joinToken" in cred) {
    const { data, error } = await admin
      .from("therapy_sessions")
      .select("id, child_nickname, expires_at")
      .eq("join_token", cred.joinToken)
      .maybeSingle();
    if (error) console.error("resolveParticipant(child) failed", error);
    if (!data || new Date(data.expires_at) < new Date()) return null;
    return {
      sessionId: data.id,
      role: "child",
      displayName: data.child_nickname || "מטופל/ת",
    };
  }

  const therapistId = await currentTherapistId();
  if (!therapistId) return null;
  const { data, error } = await admin
    .from("therapy_sessions")
    .select("id, therapist_id")
    .eq("id", cred.sessionId)
    .maybeSingle();
  if (error) console.error("resolveParticipant(therapist) failed", error);
  if (!data || data.therapist_id !== therapistId) return null;
  return { sessionId: data.id, role: "therapist", displayName: "מטפל/ת" };
}

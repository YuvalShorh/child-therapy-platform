import { randomUUID } from "node:crypto";
import { AccessToken } from "livekit-server-sdk";
import { publicEnv, serverEnv } from "@/lib/env";
import { parseCredential, resolveParticipant } from "@/lib/participant";

// Issues a short-lived LiveKit token for this session's video room.
// The room name is the session id, so only people holding a valid
// credential for the session can join it. Nothing is recorded.
export async function POST(request: Request) {
  const cred = parseCredential(await request.json().catch(() => null));
  if (!cred) return Response.json({ error: "bad_request" }, { status: 400 });

  const participant = await resolveParticipant(cred);
  if (!participant) return Response.json({ error: "forbidden" }, { status: 403 });

  const at = new AccessToken(serverEnv.livekitApiKey(), serverEnv.livekitApiSecret(), {
    // A fresh identity on every join: if a dropped connection is still
    // lingering in the room, the rejoin doesn't collide with it.
    identity: `${participant.role}-${randomUUID().slice(0, 8)}`,
    attributes: { role: participant.role },
    name: participant.displayName,
    ttl: "3h",
  });
  at.addGrant({
    room: participant.sessionId,
    roomJoin: true,
    canPublish: true,
    canSubscribe: true,
    canPublishData: false,
  });

  return Response.json({
    token: await at.toJwt(),
    url: publicEnv.livekitUrl(),
    role: participant.role,
  });
}

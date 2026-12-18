import { getRoom, updateRoom } from "@/lib/game-store";
import { parseCredential, resolveParticipant } from "@/lib/participant";
import { endMeeting, therapistEnters } from "@/lib/room";
import { type RoomState, isActivity } from "@/lib/room-types";

// The meeting itself (not any one game):
//   { ...credential, op: "view" }                 -> what's on screen, meeting clock
//   { ...credential, op: "enter" }                -> therapist: start the clock if needed
//   { ...credential, op: "show", activity }       -> therapist: cameras only / a game
//   { ...credential, op: "end" }                  -> therapist: end the meeting
export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const cred = parseCredential(body);
  if (!body || !cred) return Response.json({ error: "bad_request" }, { status: 400 });

  const participant = await resolveParticipant(cred);
  if (!participant) return Response.json({ error: "forbidden" }, { status: 403 });
  const { sessionId, role } = participant;
  const reply = (room: RoomState) => Response.json({ ...room, now: new Date().toISOString() });

  if (body.op === "view") return reply(await getRoom(sessionId));
  if (role !== "therapist") return Response.json({ error: "therapist_only" }, { status: 403 });

  switch (body.op) {
    case "enter":
      return reply(await updateRoom(sessionId, (r) => therapistEnters(r, new Date())));
    case "show": {
      const activity = body.activity;
      if (!isActivity(activity)) return Response.json({ error: "bad_request" }, { status: 400 });
      return reply(
        await updateRoom(sessionId, (r) =>
          r.activity === activity && !r.ended ? r : { ...therapistEnters(r, new Date()), activity },
        ),
      );
    }
    case "end":
      return reply(await updateRoom(sessionId, () => endMeeting()));
    default:
      return Response.json({ error: "bad_request" }, { status: 400 });
  }
}

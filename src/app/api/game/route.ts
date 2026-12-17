import { getGame, updateGame } from "@/lib/game-store";
import { parseCredential, resolveParticipant } from "@/lib/participant";
import { GameError, applyAction, newGame, viewFor } from "@/lib/quartets/engine";

// One endpoint for the game:
//   { ...credential, op: "view" }                 -> my view of the game
//   { ...credential, op: "ask", cardId: "..." }   -> make a move
//   { ...credential, op: "new" }                  -> deal a new game
export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const cred = parseCredential(body);
  if (!body || !cred) return Response.json({ error: "bad_request" }, { status: 400 });

  const participant = await resolveParticipant(cred);
  if (!participant) return Response.json({ error: "forbidden" }, { status: 403 });
  const { sessionId, role } = participant;

  try {
    switch (body.op) {
      case "view":
        return Response.json(viewFor(await getGame(sessionId), role));
      case "ask": {
        if (typeof body.cardId !== "string") {
          return Response.json({ error: "bad_request" }, { status: 400 });
        }
        const cardId = body.cardId;
        const state = await updateGame(sessionId, (s) =>
          applyAction(s, role, { type: "ask", cardId }),
        );
        return Response.json(viewFor(state, role));
      }
      case "new": {
        const state = await updateGame(sessionId, (s) => {
          // The child may only start over once a game has ended;
          // the therapist can reshuffle at any time.
          if (role === "child" && s.status !== "finished") throw new GameError("not_your_turn");
          return newGame();
        });
        return Response.json(viewFor(state, role));
      }
      default:
        return Response.json({ error: "bad_request" }, { status: 400 });
    }
  } catch (e) {
    if (e instanceof GameError) return Response.json({ error: e.code }, { status: 409 });
    throw e;
  }
}

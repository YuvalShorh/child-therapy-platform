import { getGame, updateGame } from "@/lib/game-store";
import { parseCredential, resolveParticipant } from "@/lib/participant";
import {
  type GameAction,
  GameError,
  applyAction,
  checkChildHas,
  newGame,
  viewFor,
} from "@/lib/quartets/engine";

// One endpoint for the game:
//   { ...credential, op: "view" }                     -> my view of the game
//   { ...credential, op: "act", action: {...} }       -> do something at the table
//   { ...credential, op: "new" }                      -> deal a new game
//   { ...credential, op: "check", cardId }            -> therapist: does the child hold it?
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
      case "act": {
        const action = parseAction(body.action);
        if (!action) return Response.json({ error: "bad_request" }, { status: 400 });
        const state = await updateGame(sessionId, (s) => applyAction(s, role, action));
        return Response.json(viewFor(state, role));
      }
      case "check": {
        if (typeof body.cardId !== "string") {
          return Response.json({ error: "bad_request" }, { status: 400 });
        }
        const has = checkChildHas(await getGame(sessionId), role, body.cardId);
        return Response.json({ has });
      }
      case "new": {
        const state = await updateGame(sessionId, (s) => {
          // The child may only start over once a game has ended;
          // the therapist can reshuffle at any time.
          if (role === "child" && s.status !== "finished") throw new GameError("not_your_turn");
          return newGame({}, s);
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

function parseAction(raw: unknown): GameAction | null {
  if (!raw || typeof raw !== "object") return null;
  const a = raw as Record<string, unknown>;
  const str = (v: unknown) => (typeof v === "string" && v.length < 40 ? v : null);
  switch (a.type) {
    case "request":
      return a.cardId === null ? { type: "request", cardId: null } : str(a.cardId) ? { type: "request", cardId: a.cardId as string } : null;
    case "give":
      return str(a.cardId) ? { type: "give", cardId: a.cardId as string } : null;
    case "layDown":
      return str(a.categoryId) ? { type: "layDown", categoryId: a.categoryId as string } : null;
    case "showChildHand":
    case "detectLies":
    case "voiceAsk":
      return typeof a.value === "boolean" ? { type: a.type, value: a.value } : null;
    case "no":
    case "draw":
    case "endTurn":
      return { type: a.type };
    default:
      return null;
  }
}

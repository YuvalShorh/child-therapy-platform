import { type Color, COLORS } from "@/lib/colors/cards";
import { type ColorsAction, ColorsError, applyColorsAction, colorsViewFor, newColorsGame } from "@/lib/colors/engine";
import { getColors, updateColors } from "@/lib/game-store";
import { parseCredential, resolveParticipant } from "@/lib/participant";

// The "צבעוני" card game:
//   { ...credential, op: "view" }                 -> my view of the game
//   { ...credential, op: "act", action: {...} }   -> do something at the table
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
        return Response.json(colorsViewFor(await getColors(sessionId), role));
      case "act": {
        const action = parseAction(body.action);
        if (!action) return Response.json({ error: "bad_request" }, { status: 400 });
        const state = await updateColors(sessionId, (s) => applyColorsAction(s, role, action));
        return Response.json(colorsViewFor(state, role));
      }
      case "new": {
        const state = await updateColors(sessionId, (s) => {
          // The child may only start over once a game has ended.
          if (role === "child" && s.status !== "finished") throw new ColorsError("not_your_turn");
          return newColorsGame({}, s);
        });
        return Response.json(colorsViewFor(state, role));
      }
      default:
        return Response.json({ error: "bad_request" }, { status: 400 });
    }
  } catch (e) {
    if (e instanceof ColorsError) return Response.json({ error: e.code }, { status: 409 });
    throw e;
  }
}

function parseAction(raw: unknown): ColorsAction | null {
  if (!raw || typeof raw !== "object") return null;
  const a = raw as Record<string, unknown>;
  switch (a.type) {
    case "play":
      return typeof a.cardId === "string" && a.cardId.length < 20 ? { type: "play", cardId: a.cardId } : null;
    case "pickColor":
      return COLORS.includes(a.color as Color) ? { type: "pickColor", color: a.color as Color } : null;
    case "autoCheck":
    case "showChildHand":
      return typeof a.value === "boolean" ? { type: a.type, value: a.value } : null;
    case "draw":
    case "sendBack":
    case "passTurn":
      return { type: a.type };
    default:
      return null;
  }
}

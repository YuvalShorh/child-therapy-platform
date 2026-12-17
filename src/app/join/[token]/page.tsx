import Room from "@/components/Room";
import { resolveParticipant } from "@/lib/participant";

export const metadata = { referrer: "no-referrer" as const };

// The child's entry point: the secret token in the link is the only
// credential. No sign-up, no personal details.
export default async function ChildJoin({ params }: PageProps<"/join/[token]">) {
  const { token } = await params;
  const participant = await resolveParticipant({ joinToken: token });

  if (!participant) {
    return (
      <main className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
        <div className="text-6xl">🦉</div>
        <h1 className="text-2xl font-bold">הקישור לא תקין או שפג תוקפו</h1>
        <p className="text-gray-600">כדאי לבקש מהמטפל/ת קישור חדש.</p>
      </main>
    );
  }

  return (
    <Room
      sessionId={participant.sessionId}
      joinToken={token}
      names={{ therapist: "המטפל/ת", child: participant.displayName }}
    />
  );
}

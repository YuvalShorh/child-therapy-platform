"use client";

import { useMemo } from "react";
import type { PlayerId } from "@/lib/quartets/engine";
import type { Credential } from "@/lib/participant-types";
import QuartetsBoard from "./QuartetsBoard";
import VideoPanel from "./VideoPanel";

type Props = {
  sessionId: string;
  joinToken?: string;
  names: Record<PlayerId, string>;
};

// The session screen: video on one side, the shared game on the other.
// Desktop first; on narrow screens the two stack vertically.
export default function Room({ sessionId, joinToken, names }: Props) {
  const credential: Credential = useMemo(
    () => (joinToken ? { joinToken } : { sessionId }),
    [joinToken, sessionId],
  );
  return (
    <main className="grid flex-1 gap-4 p-4 lg:h-dvh lg:grid-cols-[minmax(320px,2fr)_3fr]">
      <section className="min-h-[60vh] lg:min-h-0">
        <VideoPanel credential={credential} />
      </section>
      <section className="min-h-0 overflow-auto">
        <QuartetsBoard credential={credential} sessionId={sessionId} names={names} />
      </section>
    </main>
  );
}

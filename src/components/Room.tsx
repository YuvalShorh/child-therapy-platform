"use client";

import { useMemo } from "react";
import type { PlayerId } from "@/lib/quartets/engine";
import type { Credential } from "@/lib/participant-types";
import QuartetsBoard from "./QuartetsBoard";
import RoomLayout from "./RoomLayout";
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
    <RoomLayout
      video={<VideoPanel credential={credential} />}
      game={<QuartetsBoard credential={credential} sessionId={sessionId} names={names} />}
    />
  );
}

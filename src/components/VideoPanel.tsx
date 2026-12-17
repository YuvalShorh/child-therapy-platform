"use client";

import "@livekit/components-styles";
import {
  LiveKitRoom,
  ParticipantTile,
  RoomAudioRenderer,
  TrackToggle,
  useTracks,
} from "@livekit/components-react";
import { Track } from "livekit-client";
import { useEffect, useState } from "react";
import type { Credential } from "@/lib/participant-types";

export default function VideoPanel({ credential }: { credential: Credential }) {
  const [conn, setConn] = useState<{ token: string; url: string } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/livekit/token", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(credential),
    })
      .then(async (r) => {
        if (!r.ok) throw new Error(String(r.status));
        return r.json();
      })
      .then((d) => !cancelled && setConn({ token: d.token, url: d.url }))
      .catch(() => !cancelled && setError("לא הצלחנו להתחבר לשיחת הווידאו"));
    return () => {
      cancelled = true;
    };
  }, [credential]);

  if (error) return <div className="p-6 text-center text-red-600">{error}</div>;
  if (!conn) return <div className="p-6 text-center text-gray-500">מתחברים לשיחה…</div>;

  return (
    <LiveKitRoom
      serverUrl={conn.url}
      token={conn.token}
      audio
      video
      data-lk-theme="default"
      className="video-panel flex h-full flex-col gap-2 bg-gray-900 p-2"
      onMediaDeviceFailure={() => setError("אין גישה למצלמה או למיקרופון. צריך לאשר גישה בדפדפן.")}
    >
      <Tiles />
      <div className="flex justify-center gap-2" dir="ltr">
        <TrackToggle source={Track.Source.Microphone} showIcon>
          מיקרופון
        </TrackToggle>
        <TrackToggle source={Track.Source.Camera} showIcon>
          מצלמה
        </TrackToggle>
      </div>
      <RoomAudioRenderer />
    </LiveKitRoom>
  );
}

function Tiles() {
  const tracks = useTracks([{ source: Track.Source.Camera, withPlaceholder: true }], {
    onlySubscribed: false,
  });
  // The other person on top (large), myself below (small).
  const other = tracks.find((t) => !t.participant.isLocal);
  const me = tracks.find((t) => t.participant.isLocal);
  return (
    <div className="grid min-h-0 flex-1 grid-rows-[2fr_1fr] gap-2">
      {other ? (
        <ParticipantTile trackRef={other} className="min-h-0 overflow-hidden rounded-xl" />
      ) : (
        <div className="flex items-center justify-center rounded-xl bg-gray-800 text-gray-300">
          מחכים שהצד השני יצטרף…
        </div>
      )}
      {me && <ParticipantTile trackRef={me} className="min-h-0 overflow-hidden rounded-xl" />}
    </div>
  );
}

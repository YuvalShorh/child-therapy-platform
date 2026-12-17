"use client";

import "@livekit/components-styles";
import {
  LiveKitRoom,
  ParticipantTile,
  RoomAudioRenderer,
  TrackToggle,
  useConnectionState,
  useTracks,
} from "@livekit/components-react";
import { ConnectionState, Track } from "livekit-client";
import { useEffect, useState } from "react";
import type { Credential } from "@/lib/participant-types";

export default function VideoPanel({ credential }: { credential: Credential }) {
  const [conn, setConn] = useState<{ token: string; url: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [deviceWarning, setDeviceWarning] = useState<string | null>(null);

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
      className="video-panel flex h-full min-h-0 flex-col gap-2 bg-gray-900 p-2"
      onError={(e) => {
        console.error("LiveKit error", e);
        setError(`לא הצלחנו להתחבר לשיחת הווידאו (${e.message})`);
      }}
      onMediaDeviceFailure={(failure, kind) => {
        console.error("media device failure", failure, kind);
        setDeviceWarning(
          "אין גישה למצלמה או למיקרופון. צריך לאשר גישה בדפדפן (סמל המנעול ליד הכתובת), " +
            "ולוודא שהמצלמה לא תפוסה בחלון או בתוכנה אחרת.",
        );
      }}
    >
      <ConnectionBanner />
      {deviceWarning && (
        <div className="rounded-lg bg-amber-100 p-2 text-center text-sm text-amber-900">
          {deviceWarning}
        </div>
      )}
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
    <div className="grid min-h-0 flex-1 grid-rows-[minmax(0,3fr)_minmax(0,2fr)] gap-2">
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

function ConnectionBanner() {
  const state = useConnectionState();
  if (state === ConnectionState.Connected) return null;
  const text =
    state === ConnectionState.Connecting
      ? "מתחברים לשיחה…"
      : state === ConnectionState.Reconnecting || state === ConnectionState.SignalReconnecting
        ? "החיבור נקטע, מתחברים מחדש…"
        : "לא מחוברים לשיחה";
  return <div className="rounded-lg bg-gray-700 p-2 text-center text-sm text-white">{text}</div>;
}

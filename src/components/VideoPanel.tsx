"use client";

import "@livekit/components-styles";
import {
  LiveKitRoom,
  ParticipantTile,
  RoomAudioRenderer,
  TrackToggle,
  useConnectionState,
  useRoomContext,
  useTracks,
} from "@livekit/components-react";
import { ConnectionState, Track } from "livekit-client";
import { useCallback, useEffect, useState } from "react";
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
      // Join the room first, without devices. Camera and mic are turned on
      // separately (MediaStarter), so a busy or blocked camera never stops
      // you from seeing and hearing the other side.
      audio={false}
      video={false}
      data-lk-theme="default"
      className="video-panel flex h-full min-h-0 flex-col gap-2 bg-gray-900 p-2"
      onError={(e) => {
        console.error("LiveKit error", e);
        setError(`לא הצלחנו להתחבר לשיחת הווידאו (${e.message})`);
      }}
      onMediaDeviceFailure={(failure, kind) => console.error("media device failure", failure, kind)}
    >
      <ConnectionBanner />
      <MediaStarter />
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

type DeviceProblem = { camera: boolean; mic: boolean; reason: string };

/** Turns on camera and mic once connected; shows a gentle note + retry if they fail. */
function MediaStarter() {
  const room = useRoomContext();
  const state = useConnectionState();
  const [problem, setProblem] = useState<DeviceProblem | null>(null);
  const [busy, setBusy] = useState(false);

  const start = useCallback(async () => {
    setBusy(true);
    // Ask for camera and mic in ONE permission request first. Two parallel
    // requests make mobile Chrome show one prompt and silently reject the
    // other, which left the microphone never granted.
    try {
      const probe = await navigator.mediaDevices.getUserMedia({ audio: true, video: true });
      probe.getTracks().forEach((t) => t.stop());
    } catch (e) {
      console.warn("combined permission request failed", e);
    }
    // Then turn them on one after the other, never in parallel.
    const lp = room.localParticipant;
    const failed = { camera: false, mic: false };
    const reasons: string[] = [];
    try {
      await lp.setCameraEnabled(true);
    } catch (e) {
      failed.camera = true;
      reasons.push((e as Error).name);
      console.error("camera start failed", e);
    }
    try {
      await lp.setMicrophoneEnabled(true);
    } catch (e) {
      failed.mic = true;
      reasons.push((e as Error).name);
      console.error("mic start failed", e);
    }
    setProblem(failed.camera || failed.mic ? { ...failed, reason: reasons.join(", ") } : null);
    setBusy(false);
  }, [room]);

  useEffect(() => {
    // Turning devices on is an external side effect that reports back via
    // state; it can't be expressed as derived render state.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (state === ConnectionState.Connected) void start();
  }, [state, start]);

  if (!problem) return null;
  const what =
    problem.camera && problem.mic ? "למצלמה ולמיקרופון" : problem.camera ? "למצלמה" : "למיקרופון";
  return (
    <div className="flex flex-wrap items-center justify-center gap-2 rounded-lg bg-amber-100 p-2 text-center text-sm text-amber-900">
      <span>
        אין גישה {what}, אבל אפשר לראות ולשמוע את הצד השני. אולי הם פתוחים בחלון או בתוכנה אחרת, או
        שצריך לאשר גישה בדפדפן (סמל המנעול ליד הכתובת).
        {problem.reason && <span className="opacity-60" dir="ltr"> ({problem.reason})</span>}
      </span>
      <button
        onClick={() => void start()}
        disabled={busy}
        className="rounded-full bg-amber-600 px-3 py-1 font-semibold text-white hover:bg-amber-700 disabled:opacity-50"
      >
        לנסות שוב
      </button>
    </div>
  );
}

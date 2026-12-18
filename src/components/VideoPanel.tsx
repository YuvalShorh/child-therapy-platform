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
import { ConnectionState, DisconnectReason, Track } from "livekit-client";
import { useCallback, useEffect, useState } from "react";
import type { Credential } from "@/lib/participant-types";

const MAX_AUTO_RETRIES = 3;

/** stage = cameras only (the other side fills the screen, me small in the corner, like Zoom). */
export default function VideoPanel({ credential, stage = false }: { credential: Credential; stage?: boolean }) {
  const [conn, setConn] = useState<{ token: string; url: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Every attempt fetches a fresh token and mounts a brand-new room
  // connection, so a broken connection can never get "stuck".
  const [attempt, setAttempt] = useState(0);
  const [autoRetries, setAutoRetries] = useState(0);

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
      .catch((e) => !cancelled && fail(`(${(e as Error).message})`));
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [credential, attempt]);

  function retry() {
    setError(null);
    setConn(null);
    setAttempt((a) => a + 1);
  }

  function fail(detail: string) {
    console.error("video connection failed", detail);
    if (autoRetries < MAX_AUTO_RETRIES) {
      // Network blips are common (hotspots, phones). Try again quietly first.
      setAutoRetries((n) => n + 1);
      setConn(null);
      setTimeout(() => setAttempt((a) => a + 1), 1500 * (autoRetries + 1));
      return;
    }
    setError(`לא הצלחנו להתחבר לשיחת הווידאו ${detail}`);
  }

  if (error) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 rounded-2xl bg-gray-900 p-6 text-center text-white">
        <span>{error}</span>
        <span className="text-sm text-gray-300">כדאי לבדוק שהאינטרנט מחובר ולנסות שוב.</span>
        <button
          onClick={() => {
            setAutoRetries(0);
            retry();
          }}
          className="rounded-full bg-amber-600 px-5 py-2 font-semibold hover:bg-amber-700"
        >
          להתחבר שוב
        </button>
      </div>
    );
  }
  if (!conn) {
    return (
      <div className="flex h-full items-center justify-center rounded-2xl bg-gray-900 p-6 text-center text-gray-300">
        {autoRetries > 0 ? "מנסים להתחבר שוב…" : "מתחברים לשיחה…"}
      </div>
    );
  }

  return (
    <LiveKitRoom
      key={attempt}
      serverUrl={conn.url}
      token={conn.token}
      // Join the room first, without devices. Camera and mic are turned on
      // separately (MediaStarter), so a busy or blocked camera never stops
      // you from seeing and hearing the other side.
      audio={false}
      video={false}
      data-lk-theme="default"
      className="video-panel flex h-full min-h-0 flex-col gap-2 bg-gray-900 p-2"
      onConnected={() => setAutoRetries(0)}
      onError={(e) => fail(`(${e.message})`)}
      onDisconnected={(reason) => {
        // Dropped for good (LiveKit already tried to resume): start over
        // with a fresh connection instead of leaving a dead room on screen.
        console.warn("disconnected", reason);
        if (reason !== DisconnectReason.CLIENT_INITIATED) fail(`(disconnected: ${reason})`);
      }}
      onMediaDeviceFailure={(failure, kind) => console.error("media device failure", failure, kind)}
    >
      <ConnectionBanner />
      <MediaStarter />
      <Tiles stage={stage} />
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

function Tiles({ stage }: { stage: boolean }) {
  const tracks = useTracks([{ source: Track.Source.Camera, withPlaceholder: true }], {
    onlySubscribed: false,
  });
  // The other person on top (large), myself below (small).
  // If a dropped connection is still lingering, prefer the remote person
  // whose camera is on, else the one who joined last.
  const remotes = tracks.filter((t) => !t.participant.isLocal);
  const other =
    [...remotes].reverse().find((t) => t.publication && !t.publication.isMuted) ??
    remotes[remotes.length - 1];
  const me = tracks.find((t) => t.participant.isLocal);
  const waiting = (
    <div className="flex h-full items-center justify-center rounded-xl bg-gray-800 text-gray-300">
      מחכים שהצד השני יצטרף…
    </div>
  );
  if (stage) {
    return (
      <div className="relative min-h-0 flex-1">
        {other ? <ParticipantTile trackRef={other} className="h-full overflow-hidden rounded-xl" /> : waiting}
        {me && (
          <div className="absolute bottom-3 left-3 aspect-video w-[22%] max-w-80 min-w-36 overflow-hidden rounded-xl shadow-2xl ring-2 ring-white/30">
            <ParticipantTile trackRef={me} className="h-full overflow-hidden" />
          </div>
        )}
      </div>
    );
  }
  return (
    <div className="grid min-h-0 flex-1 grid-rows-[minmax(0,3fr)_minmax(0,2fr)] gap-2">
      {other ? (
        <ParticipantTile trackRef={other} className="min-h-0 overflow-hidden rounded-xl" />
      ) : (
        waiting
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

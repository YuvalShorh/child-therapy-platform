"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { PlayerId } from "@/lib/quartets/engine";
import type { Credential } from "@/lib/participant-types";
import type { Activity, RoomView } from "@/lib/room-types";
import { getBrowserClient } from "@/lib/supabase/browser";
import ColorsBoard from "./ColorsBoard";
import QuartetsBoard from "./QuartetsBoard";
import RoomLayout from "./RoomLayout";
import TherapistMenu, { SettingsSlot } from "./TherapistMenu";
import VideoPanel from "./VideoPanel";

type Props = {
  sessionId: string;
  joinToken?: string;
  names: Record<PlayerId, string>;
};

// The session screen. It opens with just the cameras; the therapist picks
// a game from the side menu and both screens switch to it together.
export default function Room({ sessionId, joinToken, names }: Props) {
  const credential: Credential = useMemo(
    () => (joinToken ? { joinToken } : { sessionId }),
    [joinToken, sessionId],
  );
  const isTherapist = !joinToken;
  const router = useRouter();
  const [room, setRoom] = useState<RoomView | null>(null);
  const [clockSkew, setClockSkew] = useState(0);
  const [busy, setBusy] = useState(false);
  const [gameSignal, setGameSignal] = useState(0);
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  // The child sees a goodbye only when the meeting ends while they are here
  // (not when they open the link before the next meeting has begun).
  const [saidGoodbye, setSaidGoodbye] = useState(false);
  const lastEnded = useRef<boolean | null>(null);

  const call = useCallback(
    async (body: Record<string, unknown>) => {
      const r = await fetch("/api/room", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...credential, ...body }),
      });
      if (!r.ok) throw new Error(String(r.status));
      const view = (await r.json()) as RoomView;
      setClockSkew(new Date(view.now).getTime() - Date.now());
      setRoom(view);
      if (lastEnded.current === false && view.ended) setSaidGoodbye(true);
      if (!view.ended) setSaidGoodbye(false);
      lastEnded.current = view.ended;
      return view;
    },
    [credential],
  );

  // First load (the therapist entering starts the meeting clock), then live
  // updates: the server only says "room/game changed" and we refetch.
  useEffect(() => {
    const load = () => call({ op: isTherapist ? "enter" : "view" }).catch((e) => console.error("room load failed", e));
    load();
    const supabase = getBrowserClient();
    const channel = supabase
      .channel(`session:${sessionId}`)
      .on("broadcast", { event: "room" }, () => void call({ op: "view" }).catch(() => {}))
      .on("broadcast", { event: "game" }, () => setGameSignal((n) => n + 1))
      .subscribe();
    const onFocus = () => void call({ op: "view" }).catch(() => {});
    window.addEventListener("focus", onFocus);
    return () => {
      window.removeEventListener("focus", onFocus);
      supabase.removeChannel(channel);
    };
  }, [call, isTherapist, sessionId]);

  async function run(body: Record<string, unknown>) {
    setBusy(true);
    try {
      return await call(body);
    } finally {
      setBusy(false);
    }
  }

  function show(activity: Activity) {
    // Switch at once on this screen; the server confirms.
    setRoom((r) => (r ? { ...r, activity } : r));
    run({ op: "show", activity }).catch(() => void call({ op: "view" }).catch(() => {}));
  }

  async function end() {
    try {
      await run({ op: "end" });
      router.push("/dashboard");
    } catch (e) {
      console.error("ending the meeting failed", e);
    }
  }

  if (saidGoodbye && !isTherapist) {
    return (
      <main className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
        <div className="text-6xl">👋</div>
        <h1 className="text-2xl font-bold">הפגישה הסתיימה</h1>
        <p className="text-gray-600">תודה ולהתראות בפעם הבאה!</p>
      </main>
    );
  }

  const activity = room?.activity ?? "video";
  return (
    <SettingsSlot.Provider value={slot}>
      <RoomLayout
        stage={activity === "video"}
        video={<VideoPanel credential={credential} stage={activity === "video"} />}
        game={
          activity === "quartets" ? (
            <QuartetsBoard credential={credential} names={names} signal={gameSignal} />
          ) : activity === "colors" ? (
            <ColorsBoard credential={credential} names={names} signal={gameSignal} />
          ) : null
        }
      />
      {isTherapist && room && (
        <TherapistMenu room={room} clockSkew={clockSkew} busy={busy} onShow={show} onEnd={end} onSlot={setSlot} />
      )}
    </SettingsSlot.Provider>
  );
}

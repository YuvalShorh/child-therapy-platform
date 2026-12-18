import type { RoomState } from "@/lib/room-types";

/** A meeting left open longer than this is treated as over: the clock starts again. */
export const MEETING_MAX_MS = 6 * 60 * 60 * 1000;

/**
 * The therapist entering the room starts the meeting clock, unless a meeting
 * is already running (e.g. they only reloaded the page).
 */
export function therapistEnters(room: RoomState, now: Date): RoomState {
  const running =
    !room.ended &&
    room.openedAt !== null &&
    now.getTime() - new Date(room.openedAt).getTime() < MEETING_MAX_MS;
  if (running) return room;
  return { ...room, ended: false, openedAt: now.toISOString() };
}

export function endMeeting(): RoomState {
  return { activity: "video", openedAt: null, ended: true };
}

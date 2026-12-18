import { describe, expect, it } from "vitest";
import { MEETING_MAX_MS, endMeeting, therapistEnters } from "./room";
import { DEFAULT_ROOM } from "./room-types";

const now = new Date("2026-12-18T10:00:00Z");

describe("meeting clock", () => {
  it("starts when the therapist first enters", () => {
    const r = therapistEnters(DEFAULT_ROOM, now);
    expect(r.openedAt).toBe(now.toISOString());
    expect(r.ended).toBe(false);
  });

  it("keeps running when the therapist reloads", () => {
    const started = therapistEnters(DEFAULT_ROOM, now);
    const later = new Date(now.getTime() + 20 * 60 * 1000);
    expect(therapistEnters(started, later)).toBe(started);
  });

  it("starts again after the meeting was ended", () => {
    const ended = endMeeting();
    expect(ended.activity).toBe("video");
    const later = new Date(now.getTime() + 60 * 1000);
    const r = therapistEnters(ended, later);
    expect(r.ended).toBe(false);
    expect(r.openedAt).toBe(later.toISOString());
  });

  it("starts again when an old meeting was never ended", () => {
    const started = therapistEnters(DEFAULT_ROOM, now);
    const nextWeek = new Date(now.getTime() + MEETING_MAX_MS + 1);
    expect(therapistEnters(started, nextWeek).openedAt).toBe(nextWeek.toISOString());
  });
});

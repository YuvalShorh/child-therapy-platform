import type { ReactNode } from "react";

// Whole session on one screen, no page scrolling.
// - stage (cameras only): the video fills the window.
// - with a game, desktop/tablet (md+): video column beside the game, both
//   exactly the height of the window; only the game scrolls if it must.
//   Phone: video on top (half the screen), game below.
// The video is always the first child, so switching layouts never
// reconnects the call.
export default function RoomLayout({ video, game, stage }: { video: ReactNode; game: ReactNode; stage: boolean }) {
  const main = stage
    ? "flex h-dvh flex-col overflow-hidden p-3"
    : "flex flex-1 flex-col gap-3 p-3 md:grid md:h-dvh md:grid-cols-[minmax(260px,2fr)_3fr] md:overflow-hidden";
  return (
    <main className={main}>
      <section className={stage ? "min-h-0 flex-1" : "h-[50dvh] min-h-0 md:h-auto"}>{video}</section>
      {game && <section className="min-h-0 md:overflow-auto">{game}</section>}
    </main>
  );
}

import type { ReactNode } from "react";

// Whole session on one screen, no page scrolling:
// - desktop/tablet (md+): video column beside the game, both exactly the
//   height of the window; only the game scrolls internally if it must.
// - phone: video on top (half the screen), game below.
export default function RoomLayout({ video, game }: { video: ReactNode; game: ReactNode }) {
  return (
    <main className="flex flex-1 flex-col gap-3 p-3 md:grid md:h-dvh md:grid-cols-[minmax(260px,2fr)_3fr] md:overflow-hidden">
      <section className="h-[50dvh] min-h-0 md:h-auto">{video}</section>
      <section className="min-h-0 md:overflow-auto">{game}</section>
    </main>
  );
}

import Link from "next/link";

export default function Home() {
  return (
    <main className="mx-auto flex max-w-2xl flex-1 flex-col items-center justify-center gap-6 p-8 text-center">
      <div className="text-6xl">🦁🐬🦋</div>
      <h1 className="text-4xl font-bold">חדר משחק טיפולי</h1>
      <p className="text-lg text-gray-600">
        פגישות טיפול רגשי לילדים מרחוק: שיחת וידאו מאובטחת ומשחק רביעיות משותף, באותו המסך.
        הילד/ה נכנס/ת מקישור, בלי הרשמה.
      </p>
      <Link
        href="/dashboard"
        className="rounded-full bg-amber-600 px-8 py-3 text-lg font-semibold text-white hover:bg-amber-700"
      >
        כניסה למטפלים
      </Link>
    </main>
  );
}

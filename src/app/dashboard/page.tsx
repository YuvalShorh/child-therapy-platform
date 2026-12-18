import Link from "next/link";
import { createUserClient } from "@/lib/supabase/server";
import { createSession, deleteSession, signOut } from "./actions";
import CopyLink from "./CopyLink";

type SessionRow = {
  id: string;
  child_nickname: string | null;
  join_token: string;
  created_at: string;
  expires_at: string;
};

const dateFmt = new Intl.DateTimeFormat("he-IL", {
  dateStyle: "short",
  timeStyle: "short",
  timeZone: "Asia/Jerusalem",
});

function isExpired(expiresAt: string) {
  return new Date(expiresAt).getTime() < Date.now();
}

export default async function Dashboard({ searchParams }: PageProps<"/dashboard">) {
  const { error: errorCode } = await searchParams;
  const supabase = await createUserClient();
  const { data, error: listError } = await supabase
    .from("therapy_sessions")
    .select("id, child_nickname, join_token, created_at, expires_at")
    .order("created_at", { ascending: false })
    .limit(50);
  if (listError) console.error("list sessions failed", listError);
  const sessions = (data ?? []) as SessionRow[];
  const problem = typeof errorCode === "string" ? errorCode : listError?.code;

  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-8 p-8">
      <header className="flex items-center justify-between">
        <h1 className="text-3xl font-bold">הפגישות שלי</h1>
        <form action={signOut}>
          <button className="text-sm text-gray-500 underline">התנתקות</button>
        </form>
      </header>

      {problem && (
        <div className="rounded-xl bg-red-50 p-4 text-red-800">
          {problem === "42501"
            ? "למסד הנתונים חסרות הרשאות. צריך להריץ ב-Supabase את הקובץ supabase/migrations/0002_grants.sql."
            : problem === "PGRST205" || problem === "42P01"
              ? "הטבלאות לא קיימות במסד הנתונים. צריך להריץ ב-Supabase את supabase/migrations/0001_init.sql."
              : `משהו השתבש ביצירת הפגישה (קוד: ${problem}).`}
        </div>
      )}

      <form
        action={createSession}
        className="flex flex-col gap-3 rounded-2xl bg-white p-5 shadow-sm sm:flex-row sm:items-end"
      >
        <label className="flex flex-1 flex-col gap-1">
          <span className="font-medium">כינוי למטופל/ת (לא חובה)</span>
          <input
            name="nickname"
            maxLength={40}
            placeholder="למשל: נועה"
            className="rounded-lg border border-gray-300 px-3 py-2"
          />
          <span className="text-xs text-gray-500">
            לשמירה על פרטיות, עדיף כינוי או שם פרטי בלבד. הכינוי מוצג בשיחה.
          </span>
        </label>
        <button className="rounded-full bg-amber-600 px-6 py-2.5 font-semibold text-white hover:bg-amber-700">
          פגישה חדשה
        </button>
      </form>

      <ul className="flex flex-col gap-3">
        {sessions.length === 0 && (
          <li className="text-center text-gray-500">עדיין אין פגישות. אפשר ליצור אחת למעלה.</li>
        )}
        {sessions.map((s) => {
          const expired = isExpired(s.expires_at);
          return (
            <li
              key={s.id}
              className="flex flex-wrap items-center gap-3 rounded-2xl bg-white p-4 shadow-sm"
            >
              <div className="flex flex-1 flex-col">
                <span className="font-semibold">{s.child_nickname || "ללא כינוי"}</span>
                <span className="text-xs text-gray-500">
                  נוצרה {dateFmt.format(new Date(s.created_at))} ·{" "}
                  {expired ? "הקישור פג תוקף" : `הקישור בתוקף עד ${dateFmt.format(new Date(s.expires_at))}`}
                </span>
              </div>
              {!expired && <CopyLink token={s.join_token} />}
              {!expired && (
                <Link
                  href={`/room/${s.id}`}
                  className="rounded-full bg-amber-600 px-4 py-1.5 text-sm font-semibold text-white hover:bg-amber-700"
                >
                  כניסה לחדר
                </Link>
              )}
              <form action={deleteSession}>
                <input type="hidden" name="id" value={s.id} />
                <button className="text-sm text-red-600 underline">מחיקה</button>
              </form>
            </li>
          );
        })}
      </ul>
    </main>
  );
}

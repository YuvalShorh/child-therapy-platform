# חדר משחק טיפולי

פלטפורמה לטיפול רגשי בילדים מרחוק: שיחת וידאו מאובטחת ומשחק רביעיות משותף בזמן אמת, באותו מסך.
המטפל/ת יוצר/ת פגישה ושולח/ת קישור. הילד/ה נכנס/ת מהקישור בלי הרשמה.

## הסטאק

| חלק | טכנולוגיה | למה |
| --- | --- | --- |
| אתר | Next.js 16 (App Router), Tailwind, עברית RTL | מתארח בחינם ב-Vercel |
| וידאו | LiveKit Cloud | WebRTC מוצפן, חבילה חינמית |
| חשבונות מטפלים, נתונים, סנכרון | Supabase (Auth, Postgres, Realtime) | חבילה חינמית |

## איך זה בנוי

- `src/lib/quartets/` מנוע המשחק: לוגיקה טהורה עם בדיקות (`npm test`).
  השרת מחזיק את מצב המשחק המלא, וכל צד מקבל רק את התצוגה שלו (`viewFor`), כך שאי אפשר לראות את הקלפים של הצד השני.
- `src/app/api/game` כל מהלך עובר דרך השרת, שמאמת אותו, שומר (עם נעילה אופטימית על `version`) ומשדר ב-Supabase Realtime הודעת "משהו השתנה" בלבד, בלי נתונים. כל דפדפן מושך את התצוגה שלו מחדש.
- `src/app/api/livekit/token` מנפיק טוקן וידאו קצר מועד לחדר ששמו הוא מזהה הפגישה.
- הזדהות: המטפל/ת מחובר/ת ל-Supabase Auth. הילד/ה מזוהה רק לפי הטוקן הסודי שבקישור (`/join/<token>`), שתקף 7 ימים.
- `supabase/migrations/` הסכמה. RLS פעיל: מטפל/ת רואה רק את הפגישות שלו/ה, ולטבלת מצב המשחק אין גישה מהדפדפן בכלל.

### פרטיות (תיקון 13 לחוק הגנת הפרטיות)

- על הילד/ה נשמר רק כינוי אופציונלי שהמטפל/ת בוחר/ת.
- השיחות לא מוקלטות ולא עוברות דרך השרת שלנו (LiveKit מעביר את המדיה).
- מחיקת פגישה מוחקת גם את מצב המשחק שלה.

## הקמה

1. **Supabase**: ליצור פרויקט ב-[supabase.com](https://supabase.com) (אזור מומלץ: Frankfurt, הכי קרוב לישראל).
   - SQL Editor: להריץ את `supabase/migrations/0001_init.sql`.
   - Authentication → URL Configuration: להגדיר את Site URL לכתובת האתר, ולהוסיף `https://<האתר>/auth/callback` ל-Redirect URLs.
2. **LiveKit Cloud**: ליצור פרויקט ב-[cloud.livekit.io](https://cloud.livekit.io), וב-Settings → Keys ליצור מפתח.
3. להעתיק את `.env.example` ל-`.env.local` ולמלא.
   ב-Supabase אפשר להשתמש במפתחות החדשים (publishable / secret) או בישנים (anon / service_role).
4. `npm install && npm run dev`, ואז http://localhost:3000.
5. **Vercel**: לייבא את המאגר ולהגדיר את אותם משתני סביבה.

## פקודות

```bash
npm run dev     # שרת פיתוח
npm test        # בדיקות מנוע המשחק
npm run lint
npm run build
```

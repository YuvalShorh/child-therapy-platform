// Central place for environment variables, so a missing key fails with a
// clear Hebrew/English message instead of a cryptic SDK error.

function required(name: string, value: string | undefined): string {
  if (!value) {
    throw new Error(
      `Missing environment variable ${name}. Copy .env.example to .env.local and fill it in.`,
    );
  }
  return value;
}

/** Accepts common paste mistakes: trailing slash, "/rest/v1/", spaces. */
export function normalizeSupabaseUrl(url: string): string {
  return url.trim().replace(/\/+$/, "").replace(/\/rest\/v1$/, "");
}

// NEXT_PUBLIC_* must be referenced literally so Next.js can inline them.
export const publicEnv = {
  supabaseUrl: () =>
    normalizeSupabaseUrl(
      required("NEXT_PUBLIC_SUPABASE_URL", process.env.NEXT_PUBLIC_SUPABASE_URL),
    ),
  supabaseAnonKey: () =>
    required(
      "NEXT_PUBLIC_SUPABASE_ANON_KEY",
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    ),
  livekitUrl: () =>
    required("NEXT_PUBLIC_LIVEKIT_URL", process.env.NEXT_PUBLIC_LIVEKIT_URL),
};

export const serverEnv = {
  supabaseServiceRoleKey: () =>
    required("SUPABASE_SERVICE_ROLE_KEY", process.env.SUPABASE_SERVICE_ROLE_KEY),
  livekitApiKey: () => required("LIVEKIT_API_KEY", process.env.LIVEKIT_API_KEY),
  livekitApiSecret: () =>
    required("LIVEKIT_API_SECRET", process.env.LIVEKIT_API_SECRET),
};

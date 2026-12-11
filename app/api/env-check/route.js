// Quick check that the site's settings are present (shows true/false only, never the values).
export async function GET() {
  return Response.json(
    {
      vercelEnv: process.env.VERCEL_ENV || "unknown",
      ok: true,
      hasSupabaseUrl: !!process.env.NEXT_PUBLIC_SUPABASE_URL,
      hasAnonKey: !!process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
      hasDatabaseUrl: !!process.env.DATABASE_URL,
      hasCopierMasterKey: (process.env.COPIER_MASTER_KEY || "").length >= 24,
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}

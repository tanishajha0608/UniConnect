import { NextResponse } from "next/server";
import { connectDB } from "@/lib/db";

export const dynamic = "force-dynamic";

/**
 * Setup check: which settings are present (never their values) and whether the
 * database answers. Open /api/health on a deployment to see what's missing.
 */
export async function GET() {
  const has = (k: string) => !!process.env[k];
  const settings = {
    MONGODB_URI: has("MONGODB_URI"),
    APP_URL: has("APP_URL"),
    RESEND_API_KEY: has("RESEND_API_KEY"),
    EMAIL_FROM: has("EMAIL_FROM"),
    ADMIN_EMAILS: has("ADMIN_EMAILS"),
    CRON_SECRET: has("CRON_SECRET"),
    VAPID_KEYS: has("NEXT_PUBLIC_VAPID_PUBLIC_KEY") && has("VAPID_PRIVATE_KEY"),
  };
  let database = "not configured";
  if (settings.MONGODB_URI) {
    try {
      const conn = await connectDB();
      await conn.connection.db?.admin().ping();
      database = "ok";
    } catch (e) {
      database = `error: ${(e as Error).name}`;
    }
  }
  const ok = database === "ok" && settings.APP_URL && settings.RESEND_API_KEY && settings.EMAIL_FROM;
  return NextResponse.json({ ok, database, settings }, { status: ok ? 200 : 503 });
}

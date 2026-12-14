import { NextResponse, type NextRequest } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { autocomplete, placesEnabled } from "@/lib/google-places";

// Per-instance limiter so one person (or a bug) can't run up the Google bill.
const hits = new Map<string, number[]>();
const LIMIT_PER_MINUTE = 30;

export async function GET(req: NextRequest) {
  if (!placesEnabled()) return NextResponse.json({ error: "Address search is off" }, { status: 404 });
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in" }, { status: 401 });

  const key = String(user._id);
  const now = Date.now();
  const recent = (hits.get(key) ?? []).filter((t) => now - t < 60_000);
  if (recent.length >= LIMIT_PER_MINUTE) return NextResponse.json({ error: "Slow down" }, { status: 429 });
  recent.push(now);
  hits.set(key, recent);

  const q = (req.nextUrl.searchParams.get("q") ?? "").trim().slice(0, 100);
  const session = (req.nextUrl.searchParams.get("session") ?? "").slice(0, 64);
  if (q.length < 3 || !/^[\w-]{8,64}$/.test(session)) return NextResponse.json({ suggestions: [] });
  try {
    return NextResponse.json({ suggestions: await autocomplete(q, session) });
  } catch (e) {
    console.error(e);
    return NextResponse.json({ error: "Search failed" }, { status: 502 });
  }
}

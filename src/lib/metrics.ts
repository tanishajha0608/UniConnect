import "server-only";
import { connectDB } from "./db";
import { Event, Rating } from "./models";

export type VariantFunnel = {
  variant: string;
  riders: number;
  tripsPosted: number;
  tripsWithMatches: number;
  requests: number;
  tripsMatched: number;
  medianMinutesToMatch: number | null;
};

export type Metrics = {
  days: number;
  funnels: VariantFunnel[];
  completedPerWeek: { week: string; rides: number }[];
  avgSavingsPerRiderCents: number | null;
  repeatRate: number | null;
  driverRides: number;
};

function median(xs: number[]): number | null {
  if (xs.length === 0) return null;
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : Math.round((s[mid - 1] + s[mid]) / 2);
}

/** PRD metrics from the event log, split by match-threshold variant where it applies. */
export async function computeMetrics(days = 30): Promise<Metrics> {
  await connectDB();
  const since = new Date(Date.now() - days * 86400_000);
  const v = "$variants.match_threshold";

  const [posted, shown, requests, accepted, booked, paidUp] = await Promise.all([
    Event.aggregate<{ _id: string; trips: number; users: unknown[] }>([
      { $match: { name: "trip_posted", at: { $gte: since } } },
      { $group: { _id: v, trips: { $sum: 1 }, users: { $addToSet: "$user" } } },
    ]),
    Event.aggregate<{ _id: string; trips: number }>([
      { $match: { name: "matches_shown", at: { $gte: since }, "props.count": { $gt: 0 } } },
      { $group: { _id: { v, trip: "$trip" } } },
      { $group: { _id: "$_id.v", trips: { $sum: 1 } } },
    ]),
    Event.aggregate<{ _id: string; n: number }>([
      { $match: { name: "request_sent", at: { $gte: since } } },
      { $group: { _id: v, n: { $sum: 1 } } },
    ]),
    Event.aggregate<{ _id: string; n: number; minutes: number[] }>([
      { $match: { name: "request_accepted", at: { $gte: since } } },
      { $group: { _id: v, n: { $sum: 1 }, minutes: { $push: "$props.minutesToMatch" } } },
    ]),
    Event.find({ name: "ride_booked", at: { $gte: since } }, { props: 1 }).lean(),
    Event.find({ name: "ride_paid_up", at: { $gte: new Date(Date.now() - 56 * 86400_000) } }, { at: 1, props: 1 }).lean(),
  ]);

  const variants = [...new Set([...posted, ...shown, ...requests, ...accepted].map((r) => r._id ?? "none"))].sort();
  const pick = <T extends { _id: string }>(rows: T[], key: string) => rows.find((r) => (r._id ?? "none") === key);
  const funnels = variants.map((key) => ({
    variant: key,
    riders: pick(posted, key)?.users.length ?? 0,
    tripsPosted: pick(posted, key)?.trips ?? 0,
    tripsWithMatches: pick(shown, key)?.trips ?? 0,
    requests: pick(requests, key)?.n ?? 0,
    tripsMatched: pick(accepted, key)?.n ?? 0,
    medianMinutesToMatch: median((pick(accepted, key)?.minutes ?? []).filter((x) => typeof x === "number")),
  }));

  const weeks = new Map<string, number>();
  for (let i = 7; i >= 0; i--) {
    const d = new Date(Date.now() - i * 7 * 86400_000);
    weeks.set(weekStart(d), 0);
  }
  for (const e of paidUp) {
    const k = weekStart(new Date(e.at));
    if (weeks.has(k)) weeks.set(k, (weeks.get(k) ?? 0) + 1);
  }

  let savings = 0;
  let riders = 0;
  for (const b of booked as { props?: { savingsCents?: number; members?: number } }[]) {
    savings += b.props?.savingsCents ?? 0;
    riders += b.props?.members ?? 0;
  }

  const repeat = await Event.aggregate<{ users: number; repeaters: number }>([
    { $match: { name: "trip_posted", at: { $gte: new Date(Date.now() - 60 * 86400_000) } } },
    { $group: { _id: "$user", n: { $sum: 1 } } },
    { $group: { _id: null, users: { $sum: 1 }, repeaters: { $sum: { $cond: [{ $gte: ["$n", 2] }, 1, 0] } } } },
  ]);

  return {
    days,
    funnels,
    completedPerWeek: [...weeks].map(([week, rides]) => ({ week, rides })),
    avgSavingsPerRiderCents: riders ? Math.round(savings / riders) : null,
    repeatRate: repeat[0]?.users ? repeat[0].repeaters / repeat[0].users : null,
    driverRides: (booked as { props?: { driver?: boolean } }[]).filter((b) => b.props?.driver).length,
  };
}

/** Monday of the week, Riverside time, as YYYY-MM-DD. */
function weekStart(d: Date): string {
  const local = new Date(d.toLocaleString("en-US", { timeZone: "America/Los_Angeles" }));
  const day = (local.getDay() + 6) % 7;
  local.setDate(local.getDate() - day);
  return `${local.getFullYear()}-${String(local.getMonth() + 1).padStart(2, "0")}-${String(local.getDate()).padStart(2, "0")}`;
}

/** Ratings of 1 or 2 stars in the last month, newest first, for admin review. */
export async function recentLowRatings(days = 30) {
  await connectDB();
  return Rating.find({ stars: { $lte: 2 }, createdAt: { $gte: new Date(Date.now() - days * 86400_000) } })
    .sort({ createdAt: -1 })
    .limit(50)
    .lean();
}

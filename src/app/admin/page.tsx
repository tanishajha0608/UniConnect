import { notFound } from "next/navigation";
import { resolveReport, setSuspended } from "@/app/actions";
import { Badge, Card } from "@/components/ui";
import { isAdmin, requireUser } from "@/lib/auth";
import { connectDB } from "@/lib/db";
import { MATCH_THRESHOLD_EXPERIMENT, MATCH_THRESHOLDS } from "@/lib/experiments";
import { computeMetrics, recentLowRatings } from "@/lib/metrics";
import { Report, Ride, Trip, User } from "@/lib/models";
import { formatUSD } from "@/lib/split";

const pct = (n: number, d: number) => (d ? `${Math.round((n / d) * 100)}%` : "–");

export default async function AdminPage() {
  const user = await requireUser();
  if (!isAdmin(user)) notFound();
  await connectDB();
  const [reports, stats, metrics, lowRatings] = await Promise.all([
    Report.find({ status: "open" }).sort({ createdAt: 1 }).limit(100).lean(),
    Promise.all([
      User.countDocuments(),
      Trip.countDocuments(),
      Ride.countDocuments({ status: { $in: ["booked", "completed"] } }),
      Trip.countDocuments({ status: "matched" }),
    ]),
    computeMetrics(30),
    recentLowRatings(30),
  ]);
  const people = await User.find(
    { _id: { $in: [...reports.flatMap((r) => [r.reporter, r.reported]), ...lowRatings.flatMap((r) => [r.from, r.to])] } },
    { name: 1, email: 1, suspended: 1 },
  ).lean();
  const who = (id: unknown) => people.find((p) => String(p._id) === String(id));
  const [users, trips, rides, matched] = stats;

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold">Admin</h1>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          ["Verified users", users],
          ["Trips posted", trips],
          ["Trips matched", matched],
          ["Rides booked", rides],
        ].map(([label, n]) => (
          <Card key={String(label)}>
            <p className="text-2xl font-semibold">{n}</p>
            <p className="text-xs text-slate-500">{label}</p>
          </Card>
        ))}
      </div>
      <section className="space-y-3">
        <h2 className="text-lg font-semibold">Last {metrics.days} days</h2>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {[
            ["Avg savings per rider", metrics.avgSavingsPerRiderCents === null ? "–" : formatUSD(metrics.avgSavingsPerRiderCents)],
            ["Repeat posters (60 days)", metrics.repeatRate === null ? "–" : `${Math.round(metrics.repeatRate * 100)}%`],
            ["Driver rides booked", metrics.driverRides],
          ].map(([label, n]) => (
            <Card key={String(label)}>
              <p className="text-xl font-semibold">{n}</p>
              <p className="text-xs text-slate-500">{label}</p>
            </Card>
          ))}
        </div>
        <Card className="space-y-2">
          <p className="text-sm font-medium">Rides paid up per week (north star)</p>
          <div className="flex h-24 items-end gap-2" role="img" aria-label="Rides paid up per week for the last 8 weeks">
            {(() => {
              const max = Math.max(1, ...metrics.completedPerWeek.map((w) => w.rides));
              return metrics.completedPerWeek.map((w) => (
                <div key={w.week} className="flex flex-1 flex-col items-center gap-1">
                  <span className="text-xs">{w.rides}</span>
                  <div className="w-full rounded-t bg-blue-600" style={{ height: `${(w.rides / max) * 64}px` }} />
                  <span className="text-[10px] text-slate-500">{w.week.slice(5)}</span>
                </div>
              ));
            })()}
          </div>
        </Card>
        <Card className="space-y-2 overflow-x-auto">
          <p className="text-sm font-medium">
            Match cutoff test{" "}
            {MATCH_THRESHOLD_EXPERIMENT.enabled() ? (
              <Badge tone="green">Running</Badge>
            ) : (
              <Badge>Off: everyone sees {MATCH_THRESHOLDS[MATCH_THRESHOLD_EXPERIMENT.control]}+</Badge>
            )}
          </p>
          <table className="w-full text-left text-sm">
            <thead className="text-xs text-slate-500">
              <tr>
                <th className="py-1 pr-3 font-medium">Group</th>
                <th className="pr-3 font-medium">Riders</th>
                <th className="pr-3 font-medium">Trips</th>
                <th className="pr-3 font-medium">Got a match</th>
                <th className="pr-3 font-medium">Requests</th>
                <th className="pr-3 font-medium">Matched</th>
                <th className="font-medium">Median time to match</th>
              </tr>
            </thead>
            <tbody>
              {metrics.funnels.map((f) => (
                <tr key={f.variant} className="border-t border-slate-100 dark:border-slate-800">
                  <td className="py-1 pr-3">{f.variant in MATCH_THRESHOLDS ? `Cutoff ${MATCH_THRESHOLDS[f.variant as keyof typeof MATCH_THRESHOLDS]}` : f.variant}</td>
                  <td className="pr-3">{f.riders}</td>
                  <td className="pr-3">{f.tripsPosted}</td>
                  <td className="pr-3">{f.tripsWithMatches} ({pct(f.tripsWithMatches, f.tripsPosted)})</td>
                  <td className="pr-3">{f.requests}</td>
                  <td className="pr-3">{f.tripsMatched} ({pct(f.tripsMatched, f.tripsPosted)})</td>
                  <td>{f.medianMinutesToMatch === null ? "–" : f.medianMinutesToMatch < 120 ? `${f.medianMinutesToMatch} min` : `${(f.medianMinutesToMatch / 60).toFixed(1)} h`}</td>
                </tr>
              ))}
              {metrics.funnels.length === 0 && (
                <tr>
                  <td colSpan={7} className="py-2 text-slate-500">No trips posted yet.</td>
                </tr>
              )}
            </tbody>
          </table>
          <p className="text-xs text-slate-500">
            Compare &quot;Matched&quot; rates, not raw counts. With fewer than about 100 trips per group, differences are mostly noise. Turn the test on with
            EXPERIMENTS=match_threshold.
          </p>
        </Card>
      </section>

      {lowRatings.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-lg font-semibold">Low ratings ({lowRatings.length})</h2>
          {lowRatings.map((r) => (
            <Card key={String(r._id)} className="space-y-1 text-sm">
              <p>
                <strong>{who(r.to)?.name ?? "?"}</strong> ({who(r.to)?.email}) got {"★".repeat(r.stars)} from {who(r.from)?.email}
              </p>
              {r.comment && <p className="whitespace-pre-wrap rounded bg-slate-50 p-2 dark:bg-slate-950">{r.comment}</p>}
            </Card>
          ))}
        </section>
      )}

      <section className="space-y-3">
        <h2 className="text-lg font-semibold">Open reports ({reports.length})</h2>
        {reports.length === 0 && <p className="text-sm text-slate-500">Nothing to review.</p>}
        {reports.map((r) => {
          const reported = who(r.reported);
          return (
            <Card key={String(r._id)} className="space-y-2 text-sm">
              <p>
                <strong>{reported?.name ?? "?"}</strong> ({reported?.email}) reported by {who(r.reporter)?.email}{" "}
                {reported?.suspended && <Badge tone="amber">Suspended</Badge>}
              </p>
              <p className="whitespace-pre-wrap rounded bg-slate-50 p-2 dark:bg-slate-950">{r.reason}</p>
              <p className="text-xs text-slate-500">{new Date(r.createdAt).toLocaleString("en-US", { timeZone: "America/Los_Angeles" })}</p>
              <div className="flex gap-2">
                <form action={setSuspended}>
                  <input type="hidden" name="userId" value={String(r.reported)} />
                  <input type="hidden" name="suspended" value={reported?.suspended ? "false" : "true"} />
                  <button className="rounded-lg border border-red-300 px-3 py-1 text-red-700">{reported?.suspended ? "Unsuspend" : "Suspend"}</button>
                </form>
                <form action={resolveReport}>
                  <input type="hidden" name="reportId" value={String(r._id)} />
                  <button className="rounded-lg border border-slate-300 px-3 py-1">Resolve</button>
                </form>
              </div>
            </Card>
          );
        })}
      </section>
    </div>
  );
}

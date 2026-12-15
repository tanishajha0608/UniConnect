import "server-only";
import { connectDB } from "./db";
import { Trip, TripSeries, type TripSeriesDoc } from "./models";
import { upcomingWindows } from "./recurring";

/** Post any missing trips for a weekly series over the next week. Returns how many were added. */
export async function materializeSeries(series: TripSeriesDoc, now = new Date()): Promise<number> {
  let added = 0;
  for (const w of upcomingWindows({ weekdays: series.weekdays, from: series.from, to: series.to, until: series.until }, now)) {
    const res = await Trip.updateOne(
      { series: series._id, windowStart: w.start },
      {
        $setOnInsert: {
          user: series.user,
          origin: series.origin,
          destination: series.destination,
          windowStart: w.start,
          windowEnd: w.end,
          riders: series.riders,
          luggage: series.luggage,
          note: series.note,
          role: series.role,
          seats: series.seats,
          series: series._id,
          status: "open",
        },
      },
      { upsert: true },
    );
    added += res.upsertedCount;
  }
  return added;
}

/** Daily job: top up every active series and retire ones past their end date. */
export async function materializeAllSeries(now = new Date()): Promise<{ series: number; trips: number }> {
  await connectDB();
  await TripSeries.updateMany({ active: true, until: { $lt: now } }, { active: false });
  const all = (await TripSeries.find({ active: true }).lean()) as TripSeriesDoc[];
  let trips = 0;
  for (const s of all) trips += await materializeSeries(s, now);
  return { series: all.length, trips };
}

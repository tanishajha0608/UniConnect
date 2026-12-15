import { NextResponse, type NextRequest } from "next/server";
import { connectDB } from "@/lib/db";
import { appUrl } from "@/lib/mailer";
import { Ride, Trip, User, type RideDoc, type TripDoc } from "@/lib/models";
import { notifyUser } from "@/lib/notify";
import { materializeAllSeries } from "@/lib/series";
import { sendSms } from "@/lib/sms";
import { formatWindow } from "@/lib/trips";

/**
 * Runs once a day from Vercel Cron (see vercel.json; the Hobby plan allows daily
 * jobs only). Posts the coming week's recurring trips and sends ride-day reminders
 * for rides leaving in the next 24 hours.
 */
export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  await connectDB();

  const series = await materializeAllSeries();

  const now = new Date();
  const soon = new Date(now.getTime() + 24 * 3600_000);
  const trips = (await Trip.find({ status: "matched", ride: { $ne: null }, windowStart: { $gte: now, $lt: soon } }).lean()) as TripDoc[];
  const rideIds = [...new Set(trips.map((t) => String(t.ride)))];
  const rides = (await Ride.find({ _id: { $in: rideIds }, status: { $ne: "cancelled" }, remindedAt: null }).lean()) as RideDoc[];

  let reminded = 0;
  for (const ride of rides) {
    const mine = trips.filter((t) => String(t.ride) === String(ride._id));
    const first = mine.sort((a, b) => +a.windowStart - +b.windowStart)[0];
    const when = formatWindow(first.windowStart, first.windowEnd);
    const where = `${first.origin.name} to ${first.destination.name}`;
    const users = await User.find({ _id: { $in: ride.members.map((m) => m.user) }, suspended: { $ne: true } }).lean();
    for (const u of users) {
      await notifyUser(u._id, { subject: `Upcoming ride: ${where}`, text: `${when}. Check the ride chat for the pickup spot:`, path: `/rides/${ride._id}` });
      if (u.notify?.sms && u.phone && u.phoneVerifiedAt)
        await sendSms(u.phone, `UniConnect: your ride ${where} is ${when}. Details: ${appUrl(`/rides/${ride._id}`)} Reply STOP to opt out.`).catch((e) =>
          console.error(e),
        );
    }
    await Ride.updateOne({ _id: ride._id }, { remindedAt: new Date() });
    reminded++;
  }

  return NextResponse.json({ ...series, ridesReminded: reminded });
}

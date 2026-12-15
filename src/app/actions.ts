"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import crypto from "node:crypto";
import { track } from "@/lib/analytics";
import { createLoginToken, endSession, isAdmin, requireUser } from "@/lib/auth";
import { connectDB } from "@/lib/db";
import { isAllowedEmail, normalizeEmail, publicName } from "@/lib/email-rules";
import { matchThresholdFor } from "@/lib/experiments";
import { maxGasShareCents } from "@/lib/gas";
import { distanceKm } from "@/lib/geo";
import { placesEnabled, resolvePlace } from "@/lib/google-places";
import { appUrl, sendMail } from "@/lib/mailer";
import { scoreMatch, MATCH_CONFIG } from "@/lib/matching";
import {
  JoinRequest,
  Message,
  PushSub,
  Rating,
  Report,
  Ride,
  Trip,
  TripSeries,
  User,
  type RideDoc,
  type TripDoc,
  type TripSeriesDoc,
} from "@/lib/models";
import { notifyUser } from "@/lib/notify";
import { normalizeUsPhone } from "@/lib/phone";
import { findPlace } from "@/lib/places";
import { MAX_ACTIVE_SERIES, upcomingWindows } from "@/lib/recurring";
import { materializeSeries } from "@/lib/series";
import { sendSms, smsEnabled } from "@/lib/sms";
import { estimateSoloFareCents, sharesByRiders } from "@/lib/split";
import { pacificToDate } from "@/lib/time";
import { toMatchable } from "@/lib/trips";

export type FormState = { error?: string; ok?: string; devLink?: string } | undefined;

/* ---------- Sign in ---------- */

export async function requestLoginLink(_: FormState, form: FormData): Promise<FormState> {
  const email = normalizeEmail(String(form.get("email") ?? ""));
  if (!isAllowedEmail(email)) return { error: "Use your @ucr.edu email address." };

  // Setup problems show as a clear message (and the real cause in the server log) instead of a blank error page.
  let token: string | null;
  try {
    token = await createLoginToken(email);
  } catch (e) {
    console.error("[sign-in] database error:", e);
    return {
      error: process.env.MONGODB_URI
        ? "Sign-in is down: the app can't reach its database. Please try again later."
        : "Sign-in isn't set up yet: the database setting (MONGODB_URI) is missing.",
    };
  }
  if (!token) return { error: "Too many sign-in links. Try again in an hour." };
  const link = appUrl(`/api/auth/verify?token=${encodeURIComponent(token)}`);
  try {
    await sendMail({
      to: email,
      subject: "Your UniConnect sign-in link",
      text: `Tap to sign in to UniConnect:\n\n${link}\n\nThis link works once and expires in 15 minutes. If you didn't ask for it, ignore this email.`,
    });
  } catch (e) {
    console.error("[sign-in] email error:", e);
    return { error: "We couldn't send the sign-in email. Please try again in a few minutes." };
  }
  const devLink = !process.env.RESEND_API_KEY && process.env.NODE_ENV !== "production" ? link : undefined;
  return { ok: `We sent a sign-in link to ${email}. It expires in 15 minutes.`, devLink };
}

export async function signOut() {
  await endSession();
  redirect("/");
}

/* ---------- Profile ---------- */

const profileSchema = z.object({
  name: z.string().trim().min(2, "Enter your name").max(80),
  venmo: z
    .string()
    .trim()
    .max(40)
    .regex(/^@?[A-Za-z0-9_-]*$/, "Venmo handles use letters, numbers, - and _")
    .optional(),
});

export async function saveProfile(_: FormState, form: FormData): Promise<FormState> {
  const user = await requireUser({ allowIncompleteProfile: true });
  const parsed = profileSchema.safeParse({ name: form.get("name"), venmo: form.get("venmo") || undefined });
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  await User.updateOne({ _id: user._id }, { name: parsed.data.name, venmo: parsed.data.venmo?.replace(/^@/, "") });
  revalidatePath("/", "layout");
  if (!user.name) redirect("/trips");
  return { ok: "Saved." };
}

/* ---------- Trips ---------- */

const tripSchema = z
  .object({
    origin: z.string().min(1, "Pick where you're leaving from"),
    destination: z.string().min(1, "Pick where you're going"),
    originLabel: z.string().max(120).optional(),
    destinationLabel: z.string().max(120).optional(),
    originSession: z.string().max(64).optional(),
    destinationSession: z.string().max(64).optional(),
    role: z.enum(["rider", "driver"]).default("rider"),
    seats: z.coerce.number().int().min(1).max(6).optional(),
    date: z.string().optional(),
    from: z.string(),
    to: z.string(),
    riders: z.coerce.number().int().min(1).max(4),
    luggage: z.enum(["none", "carry-on", "checked"]),
    note: z.string().trim().max(280).optional(),
    repeat: z.literal("on").optional(),
    until: z.string().optional(),
  })
  .refine((v) => v.origin !== v.destination, "Pickup and destination must be different")
  .refine((v) => v.role !== "driver" || v.seats, "Say how many seats you can offer");

type Point = { placeId: string; name: string; address?: string; location: { type: "Point"; coordinates: [number, number] } };

/** A preset id, or "g:<Google place id>" from address search. */
async function resolvePoint(value: string, label: string | undefined, session: string | undefined): Promise<Point | null> {
  if (value.startsWith("g:")) {
    if (!placesEnabled()) return null;
    const p = await resolvePlace(value.slice(2), session, label ?? "");
    return p && { placeId: p.id, name: p.name, address: p.address, location: { type: "Point", coordinates: [p.lng, p.lat] } };
  }
  const p = findPlace(value);
  return p ? { placeId: p.id, name: p.name, location: { type: "Point", coordinates: [p.lng, p.lat] } } : null;
}

const pointKm = (a: Point, b: Point) =>
  distanceKm({ lng: a.location.coordinates[0], lat: a.location.coordinates[1] }, { lng: b.location.coordinates[0], lat: b.location.coordinates[1] });

export async function createTrip(_: FormState, form: FormData): Promise<FormState> {
  const user = await requireUser();
  const raw = Object.fromEntries([...form.entries()].filter(([k, v]) => k !== "weekday" && (v !== "" || k === "origin" || k === "destination")));
  const parsed = tripSchema.safeParse(raw);
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const v = parsed.data;

  const [origin, destination] = await Promise.all([
    resolvePoint(v.origin, v.originLabel, v.originSession),
    resolvePoint(v.destination, v.destinationLabel, v.destinationSession),
  ]);
  if (!origin || !destination) return { error: "We couldn't find that place. Pick one from the list, within Southern California." };
  if (pointKm(origin, destination) < 0.5) return { error: "Pickup and destination are too close together." };
  if (!/^\d{2}:\d{2}$/.test(v.from) || !/^\d{2}:\d{2}$/.test(v.to) || v.to <= v.from) return { error: "The latest time must be after the earliest time." };
  const [fh, fm] = v.from.split(":").map(Number);
  const [th, tm] = v.to.split(":").map(Number);
  if (th * 60 + tm - (fh * 60 + fm) > 6 * 60) return { error: "Keep your window to 6 hours or less." };

  const common = {
    user: user._id,
    origin,
    destination,
    riders: v.riders,
    luggage: v.luggage,
    note: v.note || undefined,
    role: v.role,
    seats: v.role === "driver" ? v.seats : undefined,
  };

  await connectDB();

  if (v.repeat) {
    const weekdays = [...new Set(form.getAll("weekday").map(Number))].filter((d) => Number.isInteger(d) && d >= 0 && d <= 6);
    if (weekdays.length === 0) return { error: "Pick at least one day to repeat on." };
    let until: Date | undefined;
    if (v.until) {
      try {
        until = pacificToDate(v.until, "23:59");
      } catch {
        return { error: "Enter a valid end date." };
      }
      if (until < new Date()) return { error: "The end date has already passed." };
    }
    if (!until || until.getTime() - Date.now() > 180 * 86400_000) until = new Date(Date.now() + 120 * 86400_000);
    const active = await TripSeries.countDocuments({ user: user._id, active: true });
    if (active >= MAX_ACTIVE_SERIES) return { error: `You have ${MAX_ACTIVE_SERIES} repeating trips. Stop one before adding another.` };
    if (upcomingWindows({ weekdays, from: v.from, to: v.to, until }, new Date(), 14).length === 0)
      return { error: "Those days and times don't fall in the next two weeks." };

    const series = (await TripSeries.create({ ...common, weekdays, from: v.from, to: v.to, until })) as TripSeriesDoc;
    await materializeSeries(series);
    const first = (await Trip.findOne({ series: series._id, status: "open" }).sort({ windowStart: 1 }).lean()) as TripDoc | null;
    track("trip_posted", { user: user._id, trip: first?._id }, { role: v.role, recurring: true, custom: origin.placeId.startsWith("g:") || destination.placeId.startsWith("g:") });
    redirect(first ? `/trips/${first._id}` : "/trips");
  }

  if (!v.date) return { error: "Pick a date." };
  let windowStart: Date, windowEnd: Date;
  try {
    windowStart = pacificToDate(v.date, v.from);
    windowEnd = pacificToDate(v.date, v.to);
  } catch {
    return { error: "Enter a valid date and times." };
  }
  if (windowEnd.getTime() < Date.now()) return { error: "That time has already passed." };

  const open = await Trip.countDocuments({ user: user._id, series: { $exists: false }, status: { $ne: "cancelled" }, windowEnd: { $gt: new Date() } });
  if (open >= 10) return { error: "You have 10 upcoming trips. Cancel one before posting more." };

  const trip = await Trip.create({ ...common, windowStart, windowEnd });
  track("trip_posted", { user: user._id, trip: trip._id }, { role: v.role, recurring: false, custom: origin.placeId.startsWith("g:") || destination.placeId.startsWith("g:") });
  redirect(`/trips/${trip._id}`);
}

export async function stopSeries(form: FormData) {
  const user = await requireUser();
  await connectDB();
  const series = await TripSeries.findOneAndUpdate({ _id: form.get("seriesId"), user: user._id }, { active: false });
  if (!series) return;
  // Unmatched future trips from the series go away; rides already arranged stay.
  const open = (await Trip.find({ series: series._id, status: "open", windowStart: { $gt: new Date() } }, { _id: 1 }).lean()) as { _id: unknown }[];
  await Trip.updateMany({ _id: { $in: open.map((t) => t._id) } }, { status: "cancelled" });
  await JoinRequest.updateMany({ $or: [{ fromTrip: { $in: open.map((t) => t._id) } }, { toTrip: { $in: open.map((t) => t._id) } }], status: "pending" }, { status: "withdrawn" });
  revalidatePath("/trips");
}

export async function cancelTrip(form: FormData) {
  const user = await requireUser();
  await connectDB();
  const trip = (await Trip.findOne({ _id: form.get("tripId"), user: user._id })) as (TripDoc & { save(): Promise<unknown> }) | null;
  if (!trip) return;
  if (trip.ride) await leaveRideInternal(String(trip.ride), String(user._id));
  await Trip.updateOne({ _id: trip._id }, { status: "cancelled", $unset: { ride: 1 } });
  await JoinRequest.updateMany({ $or: [{ fromTrip: trip._id }, { toTrip: trip._id }], status: "pending" }, { status: "withdrawn" });
  revalidatePath("/trips");
  redirect("/trips");
}

/* ---------- Requests ---------- */

export async function sendJoinRequest(form: FormData) {
  const user = await requireUser();
  await connectDB();
  const fromTrip = (await Trip.findOne({ _id: form.get("fromTrip"), user: user._id, status: { $ne: "cancelled" } }).lean()) as TripDoc | null;
  const toTrip = (await Trip.findOne({ _id: form.get("toTrip"), status: { $ne: "cancelled" } }).lean()) as TripDoc | null;
  if (!fromTrip || !toTrip) throw new Error("Trip not found");
  const other = await User.findById(toTrip.user).lean();
  if (!other || other.suspended || other.blocked?.some((b: unknown) => String(b) === String(user._id))) throw new Error("Can't request this ride");
  if (user.blocked?.some((b) => String(b) === String(toTrip.user))) throw new Error("You blocked this person");

  // Re-check the match on the server so requests can't be forged for far-off trips.
  const { minScore } = matchThresholdFor(String(user._id));
  const match = scoreMatch(toMatchable(fromTrip), toMatchable(toTrip), { ...MATCH_CONFIG, minScore });
  if (!match) throw new Error("These trips no longer match");

  await JoinRequest.updateOne(
    { fromTrip: fromTrip._id, toTrip: toTrip._id },
    { $set: { fromUser: user._id, toUser: toTrip.user, score: match.score, status: "pending" } },
    { upsert: true },
  );
  await notifyUser(other._id, {
    subject: `${publicName(user.name)} wants to split a ride to ${toTrip.destination.name}`,
    text: `${publicName(user.name)} is heading to ${toTrip.destination.name} around the same time as you (match score ${match.score}/100). Review the request:`,
    path: `/trips/${toTrip._id}`,
  });
  track("request_sent", { user: user._id, trip: fromTrip._id }, { toTrip: String(toTrip._id), score: match.score });
  revalidatePath(`/trips/${fromTrip._id}`);
}

export async function respondToRequest(form: FormData) {
  const user = await requireUser();
  await connectDB();
  const accept = form.get("decision") === "accept";
  const req = await JoinRequest.findOne({ _id: form.get("requestId"), toUser: user._id, status: "pending" });
  if (!req) return;

  if (!accept) {
    req.status = "declined";
    await req.save();
    revalidatePath(`/trips/${req.toTrip}`);
    return;
  }

  const [fromTrip, toTrip] = (await Promise.all([Trip.findById(req.fromTrip).lean(), Trip.findById(req.toTrip).lean()])) as [
    TripDoc | null,
    TripDoc | null,
  ];
  if (!fromTrip || !toTrip || fromTrip.status === "cancelled" || toTrip.status === "cancelled") {
    req.status = "withdrawn";
    await req.save();
    return;
  }

  // Join an existing ride if either side already has one; otherwise start a new ride.
  let ride = (await Ride.findById(toTrip.ride ?? fromTrip.ride)) as (RideDoc & { save(): Promise<unknown> }) | null;
  if (!ride) ride = (await Ride.create({ members: [] })) as RideDoc & { save(): Promise<unknown> };
  for (const t of [toTrip, fromTrip]) {
    if (!ride.members.some((m) => String(m.trip) === String(t._id))) {
      ride.members.push({ user: t.user, trip: t._id, riders: t.riders ?? 1, paid: false });
    }
  }
  // Capacity: a driver's car holds their open seats; otherwise a rideshare XL holds 6.
  const memberTrips = (await Trip.find({ _id: { $in: ride.members.map((m) => m.trip) } }).lean()) as TripDoc[];
  const drivers = memberTrips.filter((t) => t.role === "driver");
  if (drivers.length > 1) throw new Error("This ride already has a driver");
  const driverTrip = drivers[0];
  const passengers = ride.members
    .filter((m) => !driverTrip || String(m.trip) !== String(driverTrip._id))
    .reduce((s, m) => s + (m.riders ?? 1), 0);
  if (driverTrip ? passengers > (driverTrip.seats ?? 0) : passengers > MATCH_CONFIG.xlCarSeats) throw new Error("This ride is full");
  if (driverTrip) {
    ride.driver = driverTrip.user;
    ride.booker = driverTrip.user; // the driver collects gas money
  }
  await ride.save();
  const now = new Date();
  for (const t of [fromTrip, toTrip]) {
    if (!t.matchedAt) {
      track("request_accepted", { user: t.user, trip: t._id, ride: ride._id }, {
        minutesToMatch: Math.round((now.getTime() - new Date(t.createdAt).getTime()) / 60000),
        score: req.score,
        driver: !!driverTrip,
      });
    }
  }
  await Trip.updateMany({ _id: { $in: [fromTrip._id, toTrip._id] } }, { status: "matched", ride: ride._id });
  await Trip.updateMany({ _id: { $in: [fromTrip._id, toTrip._id] }, matchedAt: null }, { matchedAt: now });
  req.status = "accepted";
  await req.save();

  await notifyUser(fromTrip.user, {
    subject: `You're matched for ${toTrip.destination.name}`,
    text: `${publicName(user.name)} accepted your request. Plan pickup and the ${driverTrip ? "gas" : "fare"} split here:`,
    path: `/rides/${ride._id}`,
  });
  redirect(`/rides/${ride._id}`);
}

/* ---------- Rides ---------- */

async function loadMemberRide(rideId: string, userId: string) {
  await connectDB();
  const ride = await Ride.findOne({ _id: rideId, "members.user": userId });
  if (!ride) throw new Error("Ride not found");
  return ride as RideDoc & { save(): Promise<unknown> };
}

async function leaveRideInternal(rideId: string, userId: string) {
  const ride = await Ride.findById(rideId);
  if (!ride) return;
  ride.members = ride.members.filter((m: { user: unknown }) => String(m.user) !== userId);
  if (String(ride.booker) === userId || String(ride.driver) === userId) {
    ride.booker = undefined;
    ride.driver = undefined;
    ride.fareCents = undefined;
    ride.status = "planning";
  }
  if (ride.members.length < 2) {
    ride.status = "cancelled";
    await Trip.updateMany({ ride: ride._id }, { status: "open", $unset: { ride: 1 } });
  }
  await ride.save();
}

export async function leaveRide(form: FormData) {
  const user = await requireUser();
  const rideId = String(form.get("rideId"));
  await loadMemberRide(rideId, String(user._id));
  await leaveRideInternal(rideId, String(user._id));
  await Trip.updateMany({ ride: rideId, user: user._id }, { status: "open", $unset: { ride: 1 } });
  redirect("/trips");
}

export async function postMessage(form: FormData) {
  const user = await requireUser();
  const body = String(form.get("body") ?? "").trim().slice(0, 1000);
  if (!body) return;
  const ride = await loadMemberRide(String(form.get("rideId")), String(user._id));
  await Message.create({ ride: ride._id, user: user._id, body });
}

export async function becomeBooker(form: FormData) {
  const user = await requireUser();
  const ride = await loadMemberRide(String(form.get("rideId")), String(user._id));
  if (ride.driver || (ride.booker && String(ride.booker) !== String(user._id))) return;
  ride.booker = user._id;
  await ride.save();
  revalidatePath(`/rides/${ride._id}`);
}

export async function setFare(_: FormState, form: FormData): Promise<FormState> {
  const user = await requireUser();
  const ride = await loadMemberRide(String(form.get("rideId")), String(user._id));
  if (String(ride.booker) !== String(user._id)) return { error: "Only the person who booked can enter the fare." };
  const dollars = Number(String(form.get("fare") ?? "").replace(/[$,]/g, ""));
  if (!Number.isFinite(dollars) || dollars <= 0 || dollars > 1000) return { error: "Enter the total, for example 64.20" };
  const cents = Math.round(dollars * 100);
  const trips = (await Trip.find({ _id: { $in: ride.members.map((m) => m.trip) } }).lean()) as TripDoc[];
  const kmOf = (t: TripDoc) => distanceKm(toMatchable(t).origin, toMatchable(t).destination);
  if (ride.driver) {
    // Gas sharing must stay at cost, or it turns into paid driving.
    const driverTrip = trips.find((t) => String(t.user) === String(ride.driver));
    const cap = driverTrip ? maxGasShareCents(kmOf(driverTrip)) : 0;
    if (cents > cap) return { error: `Gas and tolls for this trip shouldn't be more than $${(cap / 100).toFixed(2)}. Riders only chip in for real costs.` };
  }
  ride.fareCents = cents;
  ride.status = "booked";
  for (const m of ride.members) m.paid = String(m.user) === String(user._id);
  await ride.save();
  const shares = sharesByRiders(cents, ride.members.map((m) => m.riders ?? 1));
  const savings = ride.members.map((m, i) => {
    const t = trips.find((x) => String(x._id) === String(m.trip));
    const solo = t ? estimateSoloFareCents(kmOf(t)) * (m.riders ?? 1) : 0;
    return Math.max(0, solo - shares[i]);
  });
  track("ride_booked", { user: user._id, ride: ride._id }, {
    fareCents: cents,
    members: ride.members.length,
    driver: !!ride.driver,
    savingsCents: savings.reduce((a, b) => a + b, 0),
  });
  for (const m of ride.members)
    if (String(m.user) !== String(user._id))
      await notifyUser(m.user, {
        subject: ride.driver ? "Your gas share is ready" : "Your ride share is ready",
        text: `${publicName(user.name)} entered ${ride.driver ? "the gas cost" : "the fare"}. See your share and pay them back:`,
        path: `/rides/${ride._id}`,
      });
  revalidatePath(`/rides/${ride._id}`);
  return { ok: "Saved. Everyone can see their share now." };
}

export async function markPaid(form: FormData) {
  const user = await requireUser();
  const ride = await loadMemberRide(String(form.get("rideId")), String(user._id));
  const target = String(form.get("userId"));
  // Riders mark themselves paid; the booker can confirm anyone.
  if (target !== String(user._id) && String(ride.booker) !== String(user._id)) return;
  const member = ride.members.find((m) => String(m.user) === target);
  if (member) member.paid = form.get("paid") !== "false";
  const wasCompleted = ride.status === "completed";
  if (ride.members.every((m) => m.paid)) ride.status = "completed";
  else if (ride.status === "completed") ride.status = "booked";
  await ride.save();
  if (!wasCompleted && ride.status === "completed") track("ride_paid_up", { ride: ride._id }, { members: ride.members.length, driver: !!ride.driver });
  revalidatePath(`/rides/${ride._id}`);
}

/* ---------- Ratings ---------- */

export async function rateRider(_: FormState, form: FormData): Promise<FormState> {
  const user = await requireUser();
  const ride = await loadMemberRide(String(form.get("rideId")), String(user._id));
  if (ride.status === "cancelled") return { error: "This ride was cancelled." };
  const trips = (await Trip.find({ _id: { $in: ride.members.map((m) => m.trip) } }, { windowStart: 1 }).lean()) as TripDoc[];
  const departed = trips.some((t) => new Date(t.windowStart).getTime() < Date.now());
  if (!departed) return { error: "You can rate riders after the ride." };
  const to = String(form.get("userId"));
  if (to === String(user._id) || !ride.members.some((m) => String(m.user) === to)) return { error: "You can only rate people on this ride." };
  const stars = Number(form.get("stars"));
  if (!Number.isInteger(stars) || stars < 1 || stars > 5) return { error: "Pick 1 to 5 stars." };
  const comment = String(form.get("comment") ?? "").trim().slice(0, 500) || undefined;
  await Rating.updateOne({ ride: ride._id, from: user._id, to }, { $set: { stars, comment } }, { upsert: true });
  track("rating_given", { user: user._id, ride: ride._id }, { stars });
  revalidatePath(`/rides/${ride._id}`);
  return { ok: stars <= 2 ? "Thanks. If something went wrong, please also report it so we can follow up." : "Thanks for rating." };
}

/* ---------- Notifications ---------- */

export async function saveNotificationPrefs(_: FormState, form: FormData): Promise<FormState> {
  const user = await requireUser();
  await connectDB();
  const sms = form.get("sms") === "on";
  if (sms && !user.phoneVerifiedAt) return { error: "Verify your phone number first." };
  await User.updateOne({ _id: user._id }, { notify: { email: form.get("email") === "on", push: form.get("push") === "on", sms } });
  revalidatePath("/profile");
  return { ok: "Saved." };
}

type BrowserSubscription = { endpoint: string; keys?: { p256dh?: string; auth?: string } };

export async function savePushSubscription(sub: BrowserSubscription) {
  const user = await requireUser();
  if (!/^https:\/\//.test(sub?.endpoint ?? "") || !sub.keys?.p256dh || !sub.keys?.auth) throw new Error("Bad subscription");
  await connectDB();
  await PushSub.updateOne(
    { endpoint: sub.endpoint },
    { user: user._id, endpoint: sub.endpoint, keys: { p256dh: sub.keys.p256dh, auth: sub.keys.auth } },
    { upsert: true },
  );
  if (user.notify?.push === false) await User.updateOne({ _id: user._id }, { "notify.push": true });
}

export async function deletePushSubscription(endpoint: string) {
  const user = await requireUser();
  await connectDB();
  await PushSub.deleteOne({ endpoint, user: user._id });
}

const sha256 = (s: string) => crypto.createHash("sha256").update(s).digest("hex");

export async function sendPhoneCode(_: FormState, form: FormData): Promise<FormState> {
  const user = await requireUser();
  const phone = normalizeUsPhone(String(form.get("phone") ?? ""));
  if (!phone) return { error: "Enter a US mobile number, for example 951 555 1234." };
  await connectDB();
  const last = user.phoneCode?.sentAt ? new Date(user.phoneCode.sentAt).getTime() : 0;
  if (Date.now() - last < 60_000) return { error: "Wait a minute before asking for another code." };
  const code = String(crypto.randomInt(0, 1_000_000)).padStart(6, "0");
  await User.updateOne(
    { _id: user._id },
    {
      phone,
      phoneVerifiedAt: null,
      "notify.sms": false,
      phoneCode: { hash: sha256(`${phone}:${code}`), expiresAt: new Date(Date.now() + 10 * 60_000), attempts: 0, sentAt: new Date() },
    },
  );
  await sendSms(phone, `UniConnect code: ${code}. It expires in 10 minutes. Reply STOP to opt out.`);
  revalidatePath("/profile");
  const dev = !smsEnabled() && process.env.NODE_ENV !== "production" ? ` (dev mode: ${code})` : "";
  return { ok: `We texted a 6-digit code to your phone.${dev}` };
}

export async function verifyPhoneCode(_: FormState, form: FormData): Promise<FormState> {
  const user = await requireUser();
  await connectDB();
  const pc = user.phoneCode;
  if (!user.phone || !pc?.hash || !pc.expiresAt || new Date(pc.expiresAt) < new Date()) return { error: "That code expired. Ask for a new one." };
  if ((pc.attempts ?? 0) >= 5) return { error: "Too many tries. Ask for a new code." };
  const code = String(form.get("code") ?? "").replace(/\D/g, "");
  if (sha256(`${user.phone}:${code}`) !== pc.hash) {
    await User.updateOne({ _id: user._id }, { $inc: { "phoneCode.attempts": 1 } });
    return { error: "That code doesn't match." };
  }
  await User.updateOne({ _id: user._id }, { phoneVerifiedAt: new Date(), "notify.sms": true, $unset: { phoneCode: 1 } });
  revalidatePath("/profile");
  return { ok: "Phone verified. You'll get a text on ride days." };
}

export async function removePhone() {
  const user = await requireUser();
  await connectDB();
  await User.updateOne({ _id: user._id }, { "notify.sms": false, $unset: { phone: 1, phoneVerifiedAt: 1, phoneCode: 1 } });
  revalidatePath("/profile");
}

/* ---------- Safety ---------- */

export async function reportUser(_: FormState, form: FormData): Promise<FormState> {
  const user = await requireUser();
  const reason = String(form.get("reason") ?? "").trim();
  if (reason.length < 5) return { error: "Tell us briefly what happened." };
  await connectDB();
  const reported = String(form.get("userId"));
  await Report.create({ reporter: user._id, reported, ride: form.get("rideId") || undefined, reason: reason.slice(0, 1000) });
  // Three open reports from different people suspends the account until an admin reviews it.
  const reporters = await Report.distinct("reporter", { reported, status: "open" });
  if (reporters.length >= 3) await User.updateOne({ _id: reported }, { suspended: true });
  const admins = (process.env.ADMIN_EMAILS ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  for (const to of admins)
    await sendMail({ to, subject: "New UniConnect report", text: `${reason}\n\nReview: ${appUrl("/admin")}` }).catch(() => {});
  return { ok: "Thanks. We'll review this within 24 hours. You can also block this person." };
}

export async function blockUser(form: FormData) {
  const user = await requireUser();
  await connectDB();
  const target = String(form.get("userId"));
  if (target === String(user._id)) return;
  await User.updateOne({ _id: user._id }, { $addToSet: { blocked: target } });
  revalidatePath("/", "layout");
}

export async function unblockUser(form: FormData) {
  const user = await requireUser();
  await connectDB();
  await User.updateOne({ _id: user._id }, { $pull: { blocked: String(form.get("userId")) } });
  revalidatePath("/profile");
}

/* ---------- Admin ---------- */

async function requireAdmin() {
  const user = await requireUser();
  if (!isAdmin(user)) throw new Error("Not allowed");
  await connectDB();
  return user;
}

export async function resolveReport(form: FormData) {
  await requireAdmin();
  await Report.updateOne({ _id: form.get("reportId") }, { status: "resolved" });
  revalidatePath("/admin");
}

export async function setSuspended(form: FormData) {
  await requireAdmin();
  await User.updateOne({ _id: form.get("userId") }, { suspended: form.get("suspended") === "true" });
  revalidatePath("/admin");
}

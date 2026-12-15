import { isValidObjectId } from "mongoose";
import { notFound } from "next/navigation";
import { becomeBooker, blockUser, leaveRide, markPaid, setFare } from "@/app/actions";
import { Chat } from "@/components/chat";
import { ActionForm, SubmitButton } from "@/components/forms";
import { RatingForm } from "@/components/rating-form";
import { ReportForm } from "@/components/report-form";
import { Badge, Card, Field, TrustBadge, inputClass } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { connectDB } from "@/lib/db";
import { distanceKm } from "@/lib/geo";
import { estimateGasCents, maxGasShareCents } from "@/lib/gas";
import { Rating, Ride, Trip, User, type RideDoc, type TripDoc } from "@/lib/models";
import { ratingSummaries } from "@/lib/ratings";
import { estimateSoloFareCents, formatUSD, sharesByRiders, venmoPayLink } from "@/lib/split";
import { formatWindow, hasDeparted, toMatchable } from "@/lib/trips";

export default async function RidePage({ params }: PageProps<"/rides/[id]">) {
  const { id } = await params;
  if (!isValidObjectId(id)) notFound();
  const user = await requireUser();
  await connectDB();
  const ride = (await Ride.findOne({ _id: id, "members.user": user._id }).lean()) as RideDoc | null;
  if (!ride || ride.status === "cancelled") notFound();

  const [users, trips] = await Promise.all([
    User.find({ _id: { $in: ride.members.map((m) => m.user) } }, { name: 1, venmo: 1 }).lean(),
    Trip.find({ _id: { $in: ride.members.map((m) => m.trip) } }).lean() as Promise<TripDoc[]>,
  ]);
  const userOf = (uid: unknown) => users.find((u) => String(u._id) === String(uid));
  const tripOf = (tid: unknown) => trips.find((t) => String(t._id) === String(tid));
  const meId = String(user._id);
  const isBooker = String(ride.booker) === meId;
  const booker = ride.booker ? userOf(ride.booker) : undefined;
  const shares = ride.fareCents ? sharesByRiders(ride.fareCents, ride.members.map((m) => m.riders ?? 1)) : [];
  const myTrip = tripOf(ride.members.find((m) => String(m.user) === meId)?.trip);
  const firstTrip = trips.sort((a, b) => +a.windowStart - +b.windowStart)[0];
  const totalRiders = ride.members.reduce((s, m) => s + (m.riders ?? 1), 0);
  const soloCents = myTrip ? estimateSoloFareCents(distanceKm(toMatchable(myTrip).origin, toMatchable(myTrip).destination)) : 0;
  const driverTrip = ride.driver ? trips.find((t) => String(t.user) === String(ride.driver)) : undefined;
  const driverKm = driverTrip ? distanceKm(toMatchable(driverTrip).origin, toMatchable(driverTrip).destination) : 0;
  const gasEstimate = driverTrip ? estimateGasCents(driverKm) : 0;
  const departed = hasDeparted(trips);
  const [summaries, myRatings] = await Promise.all([
    ratingSummaries(ride.members.map((m) => m.user)),
    Rating.find({ ride: ride._id, from: user._id }, { to: 1, stars: 1 }).lean(),
  ]);
  const myRatingOf = (uid: unknown) => myRatings.find((r) => String(r.to) === String(uid))?.stars as number | undefined;

  const shareText = encodeURIComponent(
    `I'm sharing a ride via UniConnect: ${firstTrip?.origin.name} to ${firstTrip?.destination.name}, ${firstTrip ? formatWindow(firstTrip.windowStart, firstTrip.windowEnd) : ""}, with ${ride.members
      .filter((m) => String(m.user) !== meId)
      .map((m) => userOf(m.user)?.name ?? "a UCR student")
      .join(", ")}.`,
  );

  return (
    <div className="space-y-6">
      <Card className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1 className="text-xl font-semibold">Ride to {firstTrip?.destination.name}</h1>
          <Badge tone={ride.status === "completed" ? "green" : ride.status === "booked" ? "blue" : "amber"}>
            {ride.status === "planning" ? "Planning" : ride.status === "booked" ? "Booked" : "Paid up"}
          </Badge>
        </div>
        <p className="text-sm text-slate-600 dark:text-slate-300">
          {totalRiders} {ride.driver ? "people" : "riders"}
          {ride.driver ? ` · ${userOf(ride.driver)?.name ?? "A member"} is driving` : totalRiders > 4 && " · book an XL"} · first window {firstTrip && formatWindow(firstTrip.windowStart, firstTrip.windowEnd)}
        </p>
        {!ride.fareCents && ride.driver && gasEstimate > 0 && (
          <p className="text-sm">
            Gas is roughly {formatUSD(gasEstimate)}, about {formatUSD(Math.round(gasEstimate / totalRiders))} each split {totalRiders} ways.
          </p>
        )}
        {!ride.fareCents && !ride.driver && soloCents > 0 && (
          <p className="text-sm">
            Estimated: about {formatUSD(soloCents)} solo, roughly {formatUSD(Math.round(soloCents / totalRiders))} per person split {totalRiders} ways.
          </p>
        )}
        <a href={`sms:?&body=${shareText}`} className="inline-block text-sm text-blue-700 underline dark:text-blue-400">Text a friend your ride details</a>
      </Card>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold">Who&apos;s riding</h2>
        {ride.members.map((m, i) => {
          const u = userOf(m.user);
          const t = tripOf(m.trip);
          const mine = String(m.user) === meId;
          return (
            <Card key={String(m.trip)} className="flex flex-wrap items-start justify-between gap-2">
              <div className="space-y-1">
                <p className="font-medium">
                  {u?.name ?? "UCR student"} {mine && <span className="text-slate-500">(you)</span>}{" "}
                  {String(ride.driver) === String(m.user) ? (
                    <Badge tone="blue">Driving</Badge>
                  ) : (
                    String(ride.booker) === String(m.user) && <Badge tone="blue">Booking</Badge>
                  )}{" "}
                  <TrustBadge summary={summaries.get(String(m.user))} />
                </p>
                {t && (
                  <p className="text-sm text-slate-600 dark:text-slate-300">
                    From {t.origin.address ?? t.origin.name} to {t.destination.address ?? t.destination.name} · {formatWindow(t.windowStart, t.windowEnd)}
                    {(m.riders ?? 1) > 1 && ` · ${m.riders} people`}
                  </p>
                )}
                {ride.fareCents && (
                  <p className="text-sm">
                    Share: <strong>{formatUSD(shares[i])}</strong> {m.paid ? <Badge tone="green">Paid</Badge> : <Badge tone="amber">Owes</Badge>}
                  </p>
                )}
              </div>
              {!mine && (
                <div className="flex flex-col items-end gap-1">
                  {isBooker && ride.fareCents && (
                    <form action={markPaid}>
                      <input type="hidden" name="rideId" value={id} />
                      <input type="hidden" name="userId" value={String(m.user)} />
                      <input type="hidden" name="paid" value={m.paid ? "false" : "true"} />
                      <button className="text-xs text-blue-700 underline dark:text-blue-400">{m.paid ? "Mark unpaid" : "Mark paid"}</button>
                    </form>
                  )}
                  <form action={blockUser}>
                    <input type="hidden" name="userId" value={String(m.user)} />
                    <button className="text-xs text-slate-500 underline">Block</button>
                  </form>
                  <ReportForm userId={String(m.user)} rideId={id} name={u?.name ?? "this rider"} />
                </div>
              )}
              {!mine && departed && (
                <div className="w-full border-t border-slate-100 pt-2 dark:border-slate-800">
                  <RatingForm rideId={id} userId={String(m.user)} name={u?.name?.split(" ")[0] ?? "them"} current={myRatingOf(m.user)} />
                </div>
              )}
            </Card>
          );
        })}
      </section>

      <Card className="space-y-3">
        <h2 className="text-lg font-semibold">{ride.driver ? "Gas split" : "Fare split"}</h2>
        {!ride.booker ? (
          <>
            <p className="text-sm text-slate-600 dark:text-slate-300">One person books the Uber or Lyft and everyone else pays them back.</p>
            <form action={becomeBooker}>
              <input type="hidden" name="rideId" value={id} />
              <SubmitButton>I&apos;ll book the ride</SubmitButton>
            </form>
          </>
        ) : isBooker ? (
          <ActionForm action={setFare} className="space-y-3">
            <input type="hidden" name="rideId" value={id} />
            {ride.driver ? (
              <Field
                label="Gas and tolls for the trip ($)"
                hint={`Our estimate is ${formatUSD(gasEstimate)} for about ${Math.round(driverKm * 1.3 / 1.609)} road miles. You can add tolls or parking, up to ${formatUSD(maxGasShareCents(driverKm))} in total. Everyone, including you, pays an equal share.`}
              >
                <input name="fare" inputMode="decimal" required defaultValue={ride.fareCents ? (ride.fareCents / 100).toFixed(2) : (gasEstimate / 100).toFixed(2)} className={inputClass} />
              </Field>
            ) : (
              <Field label="Total fare you paid ($)" hint="Enter it after the ride. Everyone's share updates right away.">
                <input name="fare" inputMode="decimal" required defaultValue={ride.fareCents ? (ride.fareCents / 100).toFixed(2) : ""} placeholder="64.20" className={inputClass} />
              </Field>
            )}
            {!user.venmo && <p className="text-xs text-amber-700 dark:text-amber-300">Add your Venmo handle in your profile so riders get a one-tap pay link.</p>}
            <SubmitButton>Save fare</SubmitButton>
          </ActionForm>
        ) : ride.fareCents ? (
          (() => {
            const i = ride.members.findIndex((m) => String(m.user) === meId);
            const mine = ride.members[i];
            return (
              <div className="space-y-2 text-sm">
                <p>
                  {ride.driver
                    ? `Gas and tolls came to ${formatUSD(ride.fareCents)}. `
                    : `${booker?.name ?? "The booker"} paid ${formatUSD(ride.fareCents)}. `}
                  Your share is <strong>{formatUSD(shares[i])}</strong>.
                </p>
                {!mine.paid && (
                  <div className="flex flex-wrap gap-2">
                    {booker?.venmo && (
                      <a href={venmoPayLink(booker.venmo, shares[i], `UniConnect ${ride.driver ? "gas" : "ride"} to ${firstTrip?.destination.name}`)} target="_blank" rel="noreferrer" className="rounded-lg bg-[#008CFF] px-4 py-2 font-medium text-white">
                        Pay @{booker.venmo} on Venmo
                      </a>
                    )}
                    <form action={markPaid}>
                      <input type="hidden" name="rideId" value={id} />
                      <input type="hidden" name="userId" value={meId} />
                      <SubmitButton variant="secondary">I&apos;ve paid</SubmitButton>
                    </form>
                  </div>
                )}
                {!booker?.venmo && !mine.paid && <p className="text-slate-500">Pay by Zelle or cash, then tap &quot;I&apos;ve paid&quot;.</p>}
              </div>
            );
          })()
        ) : (
          <p className="text-sm text-slate-600 dark:text-slate-300">
            {ride.driver
              ? `${booker?.name ?? "The driver"} enters gas and tolls after the trip, and your share appears here.`
              : `${booker?.name ?? "Someone"} is booking. Your share appears here once they enter the fare.`}
          </p>
        )}
      </Card>

      <Card className="space-y-3">
        <h2 className="text-lg font-semibold">Chat</h2>
        <Chat rideId={id} />
      </Card>

      <form action={leaveRide}>
        <input type="hidden" name="rideId" value={id} />
        <SubmitButton variant="danger">Leave this ride</SubmitButton>
      </form>
    </div>
  );
}

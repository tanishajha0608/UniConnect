import "server-only";
import { after } from "next/server";
import type { Types } from "mongoose";
import { connectDB } from "./db";
import { matchThresholdFor } from "./experiments";
import { Event } from "./models";

/**
 * Funnel events behind the PRD metrics: match rate, time to first match,
 * completed shared trips, savings, repeat use. Each event carries the user's
 * experiment variants so /admin can compare them.
 */
export type EventName =
  | "trip_posted"
  | "matches_shown"
  | "request_sent"
  | "request_accepted"
  | "ride_booked"
  | "ride_paid_up"
  | "rating_given";

type Ids = { user?: Types.ObjectId | string; trip?: Types.ObjectId | string; ride?: Types.ObjectId | string };

export function variantsFor(userId: string): Record<string, string> {
  return { match_threshold: matchThresholdFor(userId).variant };
}

/** Log an event after the response is sent. Never throws into the request. */
export function track(name: EventName, ids: Ids, props?: Record<string, unknown>) {
  after(async () => {
    try {
      await connectDB();
      await Event.create({ name, ...ids, variants: ids.user ? variantsFor(String(ids.user)) : undefined, props });
    } catch (e) {
      console.error("track failed", name, e);
    }
  });
}

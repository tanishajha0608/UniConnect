import mongoose, { Schema, models, model, type InferSchemaType, type Types } from "mongoose";

const pointSchema = new Schema(
  {
    placeId: { type: String, required: true },
    name: { type: String, required: true }, // safe to show anyone
    address: { type: String, maxlength: 200 }, // custom addresses only; shown to ride members
    location: {
      type: { type: String, enum: ["Point"], default: "Point" },
      coordinates: { type: [Number], required: true }, // [lng, lat]
    },
  },
  { _id: false },
);

const userSchema = new Schema(
  {
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    name: { type: String, trim: true, maxlength: 80 },
    venmo: { type: String, trim: true, maxlength: 40 },
    blocked: [{ type: Schema.Types.ObjectId, ref: "User" }],
    suspended: { type: Boolean, default: false },
    verifiedAt: { type: Date, required: true },
    notify: {
      email: { type: Boolean, default: true },
      push: { type: Boolean, default: true },
      sms: { type: Boolean, default: false }, // ride-day reminders only
    },
    phone: { type: String, maxlength: 20 }, // E.164, e.g. +19515551234
    phoneVerifiedAt: Date,
    phoneCode: {
      hash: String,
      expiresAt: Date,
      attempts: { type: Number, default: 0 },
      sentAt: Date,
    },
  },
  { timestamps: true },
);

const loginTokenSchema = new Schema({
  email: { type: String, required: true, index: true },
  tokenHash: { type: String, required: true, unique: true },
  expiresAt: { type: Date, required: true, index: { expires: 0 } },
  usedAt: Date,
  createdAt: { type: Date, default: Date.now },
});

const sessionSchema = new Schema({
  tokenHash: { type: String, required: true, unique: true },
  user: { type: Schema.Types.ObjectId, ref: "User", required: true },
  expiresAt: { type: Date, required: true, index: { expires: 0 } },
});

export const TRIP_STATUSES = ["open", "matched", "cancelled"] as const;

const tripSchema = new Schema(
  {
    user: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    origin: { type: pointSchema, required: true },
    destination: { type: pointSchema, required: true },
    windowStart: { type: Date, required: true, index: true },
    windowEnd: { type: Date, required: true },
    riders: { type: Number, min: 1, max: 4, default: 1 },
    luggage: { type: String, enum: ["none", "carry-on", "checked"], default: "none" },
    note: { type: String, maxlength: 280 },
    status: { type: String, enum: TRIP_STATUSES, default: "open", index: true },
    ride: { type: Schema.Types.ObjectId, ref: "Ride" },
    role: { type: String, enum: ["rider", "driver"], default: "rider" },
    seats: { type: Number, min: 1, max: 6 }, // drivers only: open seats offered
    series: { type: Schema.Types.ObjectId, ref: "TripSeries", index: true },
    matchedAt: Date, // first accepted match, for time-to-match metrics
  },
  { timestamps: true },
);
// One trip per series per departure, so the daily job can't post duplicates.
tripSchema.index({ series: 1, windowStart: 1 }, { unique: true, partialFilterExpression: { series: { $exists: true } } });
tripSchema.index({ "destination.location": "2dsphere" });
// Trips are deleted 90 days after their window ends (see the terms page).
tripSchema.index({ windowEnd: 1 }, { expireAfterSeconds: 90 * 86400 });

/** "Every Friday 3-5 pm to LA": the daily job posts each week's trips ahead of time. */
const tripSeriesSchema = new Schema(
  {
    user: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    origin: { type: pointSchema, required: true },
    destination: { type: pointSchema, required: true },
    weekdays: { type: [Number], required: true }, // 0 = Sunday
    from: { type: String, required: true }, // HH:MM Riverside time
    to: { type: String, required: true },
    until: Date,
    riders: { type: Number, min: 1, max: 4, default: 1 },
    luggage: { type: String, enum: ["none", "carry-on", "checked"], default: "none" },
    note: { type: String, maxlength: 280 },
    role: { type: String, enum: ["rider", "driver"], default: "rider" },
    seats: { type: Number, min: 1, max: 6 },
    active: { type: Boolean, default: true, index: true },
  },
  { timestamps: true },
);

const joinRequestSchema = new Schema(
  {
    fromTrip: { type: Schema.Types.ObjectId, ref: "Trip", required: true },
    toTrip: { type: Schema.Types.ObjectId, ref: "Trip", required: true },
    fromUser: { type: Schema.Types.ObjectId, ref: "User", required: true },
    toUser: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    score: Number,
    status: { type: String, enum: ["pending", "accepted", "declined", "withdrawn"], default: "pending" },
  },
  { timestamps: true },
);
joinRequestSchema.index({ fromTrip: 1, toTrip: 1 }, { unique: true });

const rideSchema = new Schema(
  {
    members: [
      {
        user: { type: Schema.Types.ObjectId, ref: "User", required: true },
        trip: { type: Schema.Types.ObjectId, ref: "Trip", required: true },
        riders: { type: Number, default: 1 },
        paid: { type: Boolean, default: false },
        _id: false,
      },
    ],
    booker: { type: Schema.Types.ObjectId, ref: "User" },
    driver: { type: Schema.Types.ObjectId, ref: "User" }, // set when a member is driving; fare = gas and tolls
    remindedAt: Date,
    fareCents: Number,
    status: { type: String, enum: ["planning", "booked", "completed", "cancelled"], default: "planning" },
  },
  { timestamps: true },
);

const messageSchema = new Schema(
  {
    ride: { type: Schema.Types.ObjectId, ref: "Ride", required: true, index: true },
    user: { type: Schema.Types.ObjectId, ref: "User", required: true },
    body: { type: String, required: true, maxlength: 1000 },
  },
  { timestamps: true },
);

const reportSchema = new Schema(
  {
    reporter: { type: Schema.Types.ObjectId, ref: "User", required: true },
    reported: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    ride: { type: Schema.Types.ObjectId, ref: "Ride" },
    reason: { type: String, required: true, maxlength: 1000 },
    status: { type: String, enum: ["open", "resolved"], default: "open", index: true },
  },
  { timestamps: true },
);

const ratingSchema = new Schema(
  {
    ride: { type: Schema.Types.ObjectId, ref: "Ride", required: true },
    from: { type: Schema.Types.ObjectId, ref: "User", required: true },
    to: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    stars: { type: Number, min: 1, max: 5, required: true },
    comment: { type: String, maxlength: 500 }, // private: only admins see it
  },
  { timestamps: true },
);
ratingSchema.index({ ride: 1, from: 1, to: 1 }, { unique: true });

const pushSubscriptionSchema = new Schema(
  {
    user: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    endpoint: { type: String, required: true, unique: true },
    keys: { p256dh: { type: String, required: true }, auth: { type: String, required: true } },
  },
  { timestamps: true },
);

/** Product analytics. Kept for a year; experiments read variant from here. */
const eventSchema = new Schema({
  name: { type: String, required: true, index: true },
  user: { type: Schema.Types.ObjectId, ref: "User", index: true },
  trip: { type: Schema.Types.ObjectId, ref: "Trip" },
  ride: { type: Schema.Types.ObjectId, ref: "Ride" },
  variants: { type: Map, of: String },
  props: Schema.Types.Mixed,
  at: { type: Date, default: Date.now, index: { expires: 365 * 86400 } },
});

export type UserDoc = InferSchemaType<typeof userSchema> & { _id: Types.ObjectId };
export type TripDoc = InferSchemaType<typeof tripSchema> & { _id: Types.ObjectId };
export type RideDoc = InferSchemaType<typeof rideSchema> & { _id: Types.ObjectId };
export type TripSeriesDoc = InferSchemaType<typeof tripSeriesSchema> & { _id: Types.ObjectId };

export const User = models.User || model("User", userSchema);
export const LoginToken = models.LoginToken || model("LoginToken", loginTokenSchema);
export const Session = models.Session || model("Session", sessionSchema);
export const Trip = models.Trip || model("Trip", tripSchema);
export const JoinRequest = models.JoinRequest || model("JoinRequest", joinRequestSchema);
export const Ride = models.Ride || model("Ride", rideSchema);
export const Message = models.Message || model("Message", messageSchema);
export const Report = models.Report || model("Report", reportSchema);
export const TripSeries = models.TripSeries || model("TripSeries", tripSeriesSchema);
export const Rating = models.Rating || model("Rating", ratingSchema);
export const PushSub = models.PushSub || model("PushSub", pushSubscriptionSchema);
export const Event = models.Event || model("Event", eventSchema);

export { mongoose };

import "server-only";
import { Types } from "mongoose";
import { Rating } from "./models";
import { summarizeRatings, type RatingSummary } from "./trust";

/** Rating summaries for several users at once, keyed by user id. */
export async function ratingSummaries(userIds: (string | Types.ObjectId)[]): Promise<Map<string, RatingSummary>> {
  const ids = [...new Set(userIds.map(String))].filter((id) => Types.ObjectId.isValid(id)).map((id) => new Types.ObjectId(id));
  const rows = await Rating.aggregate<{ _id: Types.ObjectId; stars: number[] }>([
    { $match: { to: { $in: ids } } },
    { $group: { _id: "$to", stars: { $push: "$stars" } } },
  ]);
  const out = new Map<string, RatingSummary>();
  for (const id of ids) out.set(String(id), summarizeRatings(rows.find((r) => String(r._id) === String(id))?.stars ?? []));
  return out;
}

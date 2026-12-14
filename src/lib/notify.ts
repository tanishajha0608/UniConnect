import "server-only";
import type { Types } from "mongoose";
import { appUrl, sendMail } from "./mailer";
import { User } from "./models";
import { sendPush } from "./push";

/**
 * Alerts for matches, requests and ride updates. Goes out by email and push,
 * each unless the user turned it off. SMS is reserved for ride-day reminders.
 */
export async function notifyUser(userId: Types.ObjectId | string, msg: { subject: string; text: string; path: string }) {
  const user = await User.findById(userId, { email: 1, notify: 1, suspended: 1 }).lean();
  if (!user || user.suspended) return;
  const url = appUrl(msg.path);
  await Promise.all([
    user.notify?.email === false
      ? null
      : sendMail({ to: user.email, subject: msg.subject, text: `${msg.text}\n\n${url}` }).catch((e) => console.error(e)),
    user.notify?.push === false ? null : sendPush(user._id, { title: msg.subject, body: msg.text, url: msg.path }).catch((e) => console.error(e)),
  ]);
}

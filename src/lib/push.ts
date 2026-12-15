import "server-only";
import { sendNotification, setVapidDetails } from "web-push";
import type { Types } from "mongoose";
import { PushSub } from "./models";

/** Web push through the browser's own push service: free, no third-party account. */
export function pushEnabled(): boolean {
  return !!(process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY);
}

let configured = false;
function configure() {
  if (configured) return;
  setVapidDetails(
    process.env.VAPID_SUBJECT ?? "mailto:admin@example.com",
    process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY!,
    process.env.VAPID_PRIVATE_KEY!,
  );
  configured = true;
}

export type PushPayload = { title: string; body: string; url: string };

export async function sendPush(userId: Types.ObjectId | string, payload: PushPayload): Promise<void> {
  if (!pushEnabled()) return;
  configure();
  const subs = await PushSub.find({ user: userId }).lean();
  await Promise.all(
    subs.map(async (s) => {
      try {
        await sendNotification({ endpoint: s.endpoint, keys: s.keys }, JSON.stringify(payload), { TTL: 6 * 3600 });
      } catch (e) {
        const code = (e as { statusCode?: number }).statusCode;
        // The browser dropped this subscription; forget it.
        if (code === 404 || code === 410) await PushSub.deleteOne({ _id: s._id });
        else console.error("push failed", code ?? e);
      }
    }),
  );
}

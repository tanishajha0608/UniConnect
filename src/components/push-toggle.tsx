"use client";

import { useEffect, useState } from "react";
import { deletePushSubscription, savePushSubscription } from "@/app/actions";
import { Button } from "./ui";

function urlBase64ToUint8Array(base64: string) {
  const padding = "=".repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + padding).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

/** Turns on push notifications for this browser. On iPhone it needs the app added to the Home Screen first. */
export function PushToggle({ publicKey }: { publicKey: string }) {
  const [state, setState] = useState<"loading" | "unsupported" | "ios-install" | "off" | "on" | "denied">("loading");

  useEffect(() => {
    (async () => {
      if (!("serviceWorker" in navigator) || !("PushManager" in window)) {
        const ios = /iPhone|iPad/.test(navigator.userAgent);
        setState(ios ? "ios-install" : "unsupported");
        return;
      }
      if (Notification.permission === "denied") return setState("denied");
      const reg = await navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" });
      const sub = await reg.pushManager.getSubscription();
      setState(sub ? "on" : "off");
    })().catch(() => setState("unsupported"));
  }, []);

  async function enable() {
    const reg = await navigator.serviceWorker.ready;
    try {
      const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(publicKey) });
      await savePushSubscription(JSON.parse(JSON.stringify(sub)));
      setState("on");
    } catch {
      setState(Notification.permission === "denied" ? "denied" : "off");
    }
  }

  async function disable() {
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.getSubscription();
    if (sub) {
      await deletePushSubscription(sub.endpoint);
      await sub.unsubscribe();
    }
    setState("off");
  }

  const note = "text-xs text-slate-500";
  if (state === "loading") return null;
  if (state === "unsupported") return <p className={note}>This browser can&apos;t show push notifications.</p>;
  if (state === "ios-install")
    return <p className={note}>On iPhone, tap Share, then &quot;Add to Home Screen&quot;, and open UniConnect from there to turn on notifications.</p>;
  if (state === "denied") return <p className={note}>Notifications are blocked for this site. Allow them in your browser settings.</p>;
  return state === "on" ? (
    <div className="flex items-center gap-3">
      <span className="text-sm text-green-700 dark:text-green-300">On for this device</span>
      <Button type="button" variant="secondary" onClick={disable}>Turn off</Button>
    </div>
  ) : (
    <Button type="button" onClick={enable}>Turn on for this device</Button>
  );
}

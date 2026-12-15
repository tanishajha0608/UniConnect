"use client";

import { removePhone, saveNotificationPrefs, sendPhoneCode, verifyPhoneCode } from "@/app/actions";
import { ActionForm, SubmitButton } from "./forms";
import { PushToggle } from "./push-toggle";
import { Button, Field, inputClass } from "./ui";

type Props = {
  prefs: { email: boolean; push: boolean; sms: boolean };
  pushKey: string | null;
  smsAvailable: boolean;
  phone: string | null; // masked
  phoneVerified: boolean;
  codePending: boolean;
};

export function NotificationSettings({ prefs, pushKey, smsAvailable, phone, phoneVerified, codePending }: Props) {
  return (
    <div className="space-y-5">
      <ActionForm action={saveNotificationPrefs} className="space-y-2">
        <p className="text-sm text-slate-600 dark:text-slate-300">Ride requests, matches, fare updates and ride-day reminders.</p>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" name="email" defaultChecked={prefs.email} /> Email
        </label>
        {pushKey && (
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" name="push" defaultChecked={prefs.push} /> Push notifications on devices you turn on below
          </label>
        )}
        {!pushKey && <input type="hidden" name="push" value={prefs.push ? "on" : ""} />}
        {smsAvailable && (
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" name="sms" defaultChecked={prefs.sms} disabled={!phoneVerified} /> Text me on ride days
            {!phoneVerified && <span className="text-xs text-slate-500">(verify your phone below)</span>}
          </label>
        )}
        <SubmitButton variant="secondary">Save preferences</SubmitButton>
      </ActionForm>

      {pushKey && (
        <div className="space-y-1">
          <p className="text-sm font-medium">Push on this device</p>
          <PushToggle publicKey={pushKey} />
        </div>
      )}

      {smsAvailable && (
        <div className="space-y-2">
          <p className="text-sm font-medium">Ride-day texts</p>
          {phone && phoneVerified ? (
            <div className="flex items-center gap-3 text-sm">
              <span>{phone} verified</span>
              <form action={removePhone}>
                <Button variant="secondary">Remove</Button>
              </form>
            </div>
          ) : (
            <>
              <ActionForm action={sendPhoneCode} className="flex flex-wrap items-end gap-2">
                <div className="min-w-48 flex-1">
                  <Field label="Mobile number" hint="US numbers only. One text on each ride day, never marketing.">
                    <input name="phone" type="tel" inputMode="tel" autoComplete="tel" placeholder="951 555 1234" required className={inputClass} />
                  </Field>
                </div>
                <SubmitButton variant="secondary">{codePending ? "Send a new code" : "Text me a code"}</SubmitButton>
              </ActionForm>
              {codePending && (
                <ActionForm action={verifyPhoneCode} className="flex flex-wrap items-end gap-2">
                  <div className="w-40">
                    <Field label="6-digit code">
                      <input name="code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} required className={inputClass} />
                    </Field>
                  </div>
                  <SubmitButton>Verify</SubmitButton>
                </ActionForm>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}

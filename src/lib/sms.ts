import "server-only";

/**
 * SMS through Twilio, used only for ride-day reminders and phone verification.
 * It costs money per message (about $0.012 with carrier fees in 2026), so it
 * stays off until all three Twilio variables are set.
 */
export function smsEnabled(): boolean {
  return !!(process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN && (process.env.TWILIO_FROM || process.env.TWILIO_MESSAGING_SERVICE_SID));
}

export async function sendSms(to: string, body: string): Promise<void> {
  if (!smsEnabled()) {
    if (process.env.NODE_ENV !== "production") console.log(`\n[sms:dev] to=${to}\n${body}\n`);
    return;
  }
  const sid = process.env.TWILIO_ACCOUNT_SID!;
  const params = new URLSearchParams({ To: to, Body: body });
  if (process.env.TWILIO_MESSAGING_SERVICE_SID) params.set("MessagingServiceSid", process.env.TWILIO_MESSAGING_SERVICE_SID);
  else params.set("From", process.env.TWILIO_FROM!);
  const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, {
    method: "POST",
    headers: {
      Authorization: `Basic ${Buffer.from(`${sid}:${process.env.TWILIO_AUTH_TOKEN}`).toString("base64")}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: params,
  });
  if (!res.ok) throw new Error(`SMS failed: ${res.status} ${await res.text()}`);
}

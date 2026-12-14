import { saveProfile, signOut, unblockUser } from "@/app/actions";
import { ActionForm, SubmitButton } from "@/components/forms";
import { NotificationSettings } from "@/components/notification-settings";
import { Button, Card, Field, Notice, TrustBadge, inputClass } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { User } from "@/lib/models";
import { maskPhone } from "@/lib/phone";
import { pushEnabled } from "@/lib/push";
import { ratingSummaries } from "@/lib/ratings";
import { smsEnabled } from "@/lib/sms";

export default async function ProfilePage({ searchParams }: PageProps<"/profile">) {
  const user = await requireUser({ allowIncompleteProfile: true });
  const { welcome } = await searchParams;
  const blocked = await User.find({ _id: { $in: user.blocked ?? [] } }, { name: 1 }).lean();
  const myRating = (await ratingSummaries([user._id])).get(String(user._id));
  const codePending = !!(user.phoneCode?.expiresAt && new Date(user.phoneCode.expiresAt) > new Date());
  return (
    <div className="space-y-6">
      <Card className="space-y-4">
        <h1 className="text-xl font-semibold">Your profile</h1>
        {welcome && !user.name && <Notice kind="ok">You&apos;re verified as {user.email}. Add your name to start posting trips.</Notice>}
        <ActionForm action={saveProfile}>
          <Field label="Full name" hint="Others see your first name and last initial until you're matched.">
            <input name="name" required defaultValue={user.name ?? ""} className={inputClass} />
          </Field>
          <Field label="Venmo handle (optional)" hint="So riders can pay you back if you book the ride.">
            <input name="venmo" defaultValue={user.venmo ?? ""} placeholder="@your-handle" className={inputClass} />
          </Field>
          <SubmitButton>Save</SubmitButton>
        </ActionForm>
        <p className="text-xs text-slate-500">Signed in as {user.email}</p>
        {myRating && myRating.count > 0 && (
          <p className="text-sm">
            {myRating.average === null ? (
              <span className="text-slate-500">You have {myRating.count} rating{myRating.count > 1 ? "s" : ""}. Your average shows after 3.</span>
            ) : (
              <>Your rating: <TrustBadge summary={myRating} /></>
            )}
          </p>
        )}
      </Card>

      {user.name && (
        <Card className="space-y-3">
          <h2 className="font-semibold">Notifications</h2>
          <NotificationSettings
            prefs={{ email: user.notify?.email !== false, push: user.notify?.push !== false, sms: !!user.notify?.sms }}
            pushKey={pushEnabled() ? process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY! : null}
            smsAvailable={smsEnabled() || process.env.NODE_ENV !== "production"}
            phone={user.phone ? maskPhone(user.phone) : null}
            phoneVerified={!!user.phoneVerifiedAt}
            codePending={codePending}
          />
        </Card>
      )}

      {blocked.length > 0 && (
        <Card className="space-y-2">
          <h2 className="font-semibold">Blocked</h2>
          {blocked.map((b) => (
            <form key={String(b._id)} action={unblockUser} className="flex items-center justify-between">
              <span className="text-sm">{b.name ?? "UCR student"}</span>
              <input type="hidden" name="userId" value={String(b._id)} />
              <Button variant="secondary">Unblock</Button>
            </form>
          ))}
        </Card>
      )}

      <form action={signOut}>
        <Button variant="secondary">Sign out</Button>
      </form>
    </div>
  );
}

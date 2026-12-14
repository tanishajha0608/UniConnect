import { TripForm } from "@/components/trip-form";
import { Card } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { placesEnabled } from "@/lib/google-places";
import { PLACES, PLACE_GROUPS } from "@/lib/places";

export default async function NewTripPage() {
  await requireUser();
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/Los_Angeles" });
  return (
    <Card className="space-y-4">
      <h1 className="text-xl font-semibold">Post a trip</h1>
      <TripForm
        presets={PLACES.map(({ id, name, group }) => ({ id, name, group }))}
        groups={PLACE_GROUPS}
        today={today}
        searchEnabled={placesEnabled()}
      />
    </Card>
  );
}

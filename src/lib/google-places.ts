import "server-only";
import { distanceKm } from "./geo";
import { publicLabel } from "./place-label";

/**
 * Google Places (New) for custom pickup and destination addresses. Autocomplete
 * runs with a session token and ends with one Place Details call asking only
 * for Essentials fields, so a whole search is billed as one cheap session.
 * Without GOOGLE_MAPS_API_KEY the app falls back to the preset places.
 */
export function placesEnabled(): boolean {
  return !!process.env.GOOGLE_MAPS_API_KEY;
}

const UCR = { lat: 33.9737, lng: -117.3281 };
/** Custom places must be within this distance of campus. */
export const MAX_CUSTOM_PLACE_KM = 250;

export type Suggestion = { placeId: string; main: string; secondary: string };

export async function autocomplete(input: string, sessionToken: string): Promise<Suggestion[]> {
  const res = await fetch("https://places.googleapis.com/v1/places:autocomplete", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Goog-Api-Key": process.env.GOOGLE_MAPS_API_KEY! },
    body: JSON.stringify({
      input,
      sessionToken,
      includedRegionCodes: ["us"],
      locationBias: { circle: { center: { latitude: UCR.lat, longitude: UCR.lng }, radius: 50000 } },
    }),
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`Places autocomplete failed: ${res.status}`);
  const data = (await res.json()) as {
    suggestions?: { placePrediction?: { placeId: string; structuredFormat?: { mainText?: { text: string }; secondaryText?: { text: string } }; text?: { text: string } } }[];
  };
  return (data.suggestions ?? [])
    .map((s) => s.placePrediction)
    .filter((p): p is NonNullable<typeof p> => !!p)
    .slice(0, 5)
    .map((p) => ({
      placeId: p.placeId,
      main: p.structuredFormat?.mainText?.text ?? p.text?.text ?? "",
      secondary: p.structuredFormat?.secondaryText?.text ?? "",
    }));
}

type Details = {
  id: string;
  location: { latitude: number; longitude: number };
  shortFormattedAddress?: string;
  types?: string[];
  addressComponents?: { shortText: string; longText: string; types: string[] }[];
};

export type CustomPlace = { id: string; name: string; address?: string; lat: number; lng: number };

/** Look up a place the user picked. `main` is the label autocomplete showed them. */
export async function resolvePlace(placeId: string, sessionToken: string | undefined, main: string): Promise<CustomPlace | null> {
  if (!/^[A-Za-z0-9_-]{10,300}$/.test(placeId)) return null;
  const q = sessionToken ? `?sessionToken=${encodeURIComponent(sessionToken)}` : "";
  const res = await fetch(`https://places.googleapis.com/v1/places/${placeId}${q}`, {
    headers: {
      "X-Goog-Api-Key": process.env.GOOGLE_MAPS_API_KEY!,
      "X-Goog-FieldMask": "id,location,shortFormattedAddress,types,addressComponents",
    },
    cache: "no-store",
  });
  if (!res.ok) return null;
  const d = (await res.json()) as Details;
  const lat = d.location.latitude;
  const lng = d.location.longitude;
  if (distanceKm(UCR, { lat, lng }) > MAX_CUSTOM_PLACE_KM) return null;
  const comp = (t: string) => d.addressComponents?.find((c) => c.types.includes(t))?.longText;
  const locality = comp("neighborhood") ?? comp("locality") ?? comp("sublocality");
  return { id: `g:${d.id}`, name: publicLabel(main, d.types ?? [], locality), address: d.shortFormattedAddress?.slice(0, 200), lat, lng };
}

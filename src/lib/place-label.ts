const ADDRESS_TYPES = ["street_address", "premise", "subpremise", "route", "street_number", "plus_code"];

/** Public label for a place: a business or landmark keeps its name; a home address only shows the area. */
export function publicLabel(main: string, types: string[], locality: string | undefined): string {
  const clean = main.replace(/\s+/g, " ").trim().slice(0, 80);
  const isAddress = types.some((t) => ADDRESS_TYPES.includes(t)) || /^\d+\s/.test(clean);
  if (isAddress) return locality ? `Near ${locality}` : "Custom address";
  return clean || (locality ? `Near ${locality}` : "Custom place");
}

/** Normalise a US number to E.164 (+1XXXXXXXXXX), or null if it isn't one. */
export function normalizeUsPhone(raw: string): string | null {
  const digits = raw.replace(/\D/g, "");
  const ten = digits.length === 11 && digits.startsWith("1") ? digits.slice(1) : digits;
  if (!/^[2-9]\d{2}[2-9]\d{6}$/.test(ten)) return null;
  return `+1${ten}`;
}

export function maskPhone(e164: string): string {
  return `(•••) •••-${e164.slice(-4)}`;
}

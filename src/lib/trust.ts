/** A rider's rating summary is only shown once enough people have rated them. */
export const TRUST_CONFIG = { minRatingsToShow: 3, trustedMinRatings: 3, trustedMinAverage: 4.5 };

export type RatingSummary = { count: number; average: number | null; trusted: boolean };

export function summarizeRatings(stars: number[], cfg = TRUST_CONFIG): RatingSummary {
  const count = stars.length;
  if (count < cfg.minRatingsToShow) return { count, average: null, trusted: false };
  const average = Math.round((stars.reduce((a, b) => a + b, 0) / count) * 10) / 10;
  return { count, average, trusted: count >= cfg.trustedMinRatings && average >= cfg.trustedMinAverage };
}

/**
 * Driver mode: riders chip in for gas and tolls only, so it stays cost sharing
 * rather than paid driving. Defaults reflect Riverside prices in December 2026
 * (AAA, about $5.06 a gallon) and an average car; tune them here.
 */
export const GAS_CONFIG = {
  pricePerGallon: 5.0,
  milesPerGallon: 28,
  /** Straight-line to road distance. */
  roadFactor: 1.3,
  /** Drivers may enter more than the estimate (traffic, tolls, parking), up to this cap. */
  maxMultiple: 2,
  maxExtraCents: 4000,
};

const KM_PER_MILE = 1.609344;

export function roadMiles(straightKm: number, cfg = GAS_CONFIG): number {
  return (straightKm * cfg.roadFactor) / KM_PER_MILE;
}

/** Estimated fuel cost in cents for a one-way trip. */
export function estimateGasCents(straightKm: number, cfg = GAS_CONFIG): number {
  return Math.round((roadMiles(straightKm, cfg) / cfg.milesPerGallon) * cfg.pricePerGallon * 100);
}

/** Most a driver can ask the group to share: keeps it to real costs. */
export function maxGasShareCents(straightKm: number, cfg = GAS_CONFIG): number {
  const est = estimateGasCents(straightKm, cfg);
  return Math.max(est * cfg.maxMultiple, est + cfg.maxExtraCents);
}

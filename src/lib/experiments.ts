import crypto from "node:crypto";

/**
 * Server-side A/B tests. A user's variant comes from a hash of their id and the
 * experiment name, so it is stable across requests and needs no storage. Every
 * event logged for that user carries the variant, so /admin can compare funnels.
 */
export type Experiment<V extends string> = {
  name: string;
  /** Variants and their share of users; shares are relative weights. */
  variants: Record<V, number>;
  /** Variant everyone gets while the experiment is switched off. */
  control: V;
  /** Turn on with EXPERIMENTS=name1,name2 so a deploy can't start a test by accident. */
  enabled: () => boolean;
};

const enabledList = () =>
  (process.env.EXPERIMENTS ?? "").split(",").map((s) => s.trim()).filter(Boolean);

export const MATCH_THRESHOLD_EXPERIMENT: Experiment<"cutoff50" | "cutoff40"> = {
  name: "match_threshold",
  variants: { cutoff50: 50, cutoff40: 50 },
  control: "cutoff50",
  enabled: () => enabledList().includes("match_threshold"),
};

/** Minimum score shown to a user, by variant. */
export const MATCH_THRESHOLDS = { cutoff50: 50, cutoff40: 40 } as const;

/** A number in [0, 1) that is stable for this user and experiment. */
export function bucket(userId: string, experimentName: string): number {
  const h = crypto.createHash("sha256").update(`${experimentName}:${userId}`).digest();
  return h.readUInt32BE(0) / 2 ** 32;
}

export function assignVariant<V extends string>(exp: Experiment<V>, userId: string): V {
  if (!exp.enabled()) return exp.control;
  const entries = Object.entries(exp.variants) as [V, number][];
  const total = entries.reduce((s, [, w]) => s + w, 0);
  let x = bucket(userId, exp.name) * total;
  for (const [v, w] of entries) {
    if (x < w) return v;
    x -= w;
  }
  return entries[entries.length - 1][0];
}

/** The match cutoff this user should see. */
export function matchThresholdFor(userId: string): { variant: "cutoff50" | "cutoff40"; minScore: number } {
  const variant = assignVariant(MATCH_THRESHOLD_EXPERIMENT, userId);
  return { variant, minScore: MATCH_THRESHOLDS[variant] };
}

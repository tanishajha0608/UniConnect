import { afterEach, describe, expect, it } from "vitest";
import { assignVariant, bucket, matchThresholdFor, MATCH_THRESHOLD_EXPERIMENT } from "../experiments";
import { estimateGasCents, maxGasShareCents, roadMiles } from "../gas";
import { scoreMatch, type MatchableTrip } from "../matching";
import { maskPhone, normalizeUsPhone } from "../phone";
import { publicLabel } from "../place-label";
import { describeWeekdays, pacificDay, upcomingWindows } from "../recurring";
import { summarizeRatings } from "../trust";

const bell = { name: "UCR Bell Tower", lat: 33.9737, lng: -117.3281 };
const ont = { name: "ONT", lat: 34.056, lng: -117.6 };
const at = (h: number, m = 0) => new Date(Date.UTC(2026, 11, 18, h + 8, m));
const trip = (over: Partial<MatchableTrip>): MatchableTrip => ({
  id: Math.random().toString(36),
  userId: Math.random().toString(36),
  origin: bell,
  destination: ont,
  windowStart: at(9),
  windowEnd: at(11),
  riders: 1,
  ...over,
});

describe("experiments", () => {
  afterEach(() => {
    delete process.env.EXPERIMENTS;
  });
  it("gives everyone the control cutoff while the test is off", () => {
    for (let i = 0; i < 50; i++) expect(matchThresholdFor(`u${i}`)).toEqual({ variant: "cutoff50", minScore: 50 });
  });
  it("splits users roughly evenly and stably once on", () => {
    process.env.EXPERIMENTS = "match_threshold";
    const counts = { cutoff50: 0, cutoff40: 0 };
    for (let i = 0; i < 2000; i++) counts[assignVariant(MATCH_THRESHOLD_EXPERIMENT, `user-${i}`)]++;
    expect(counts.cutoff40).toBeGreaterThan(850);
    expect(counts.cutoff50).toBeGreaterThan(850);
    expect(assignVariant(MATCH_THRESHOLD_EXPERIMENT, "abc")).toBe(assignVariant(MATCH_THRESHOLD_EXPERIMENT, "abc"));
  });
  it("buckets into [0, 1)", () => {
    const b = bucket("x", "y");
    expect(b).toBeGreaterThanOrEqual(0);
    expect(b).toBeLessThan(1);
  });
});

describe("driver matching", () => {
  it("never pairs two drivers", () => {
    expect(scoreMatch(trip({ role: "driver", seats: 3 }), trip({ role: "driver", seats: 3 }))).toBeNull();
  });
  it("pairs a rider with a driver who has room, without an XL", () => {
    const m = scoreMatch(trip({ riders: 3 }), trip({ role: "driver", seats: 3 }));
    expect(m).not.toBeNull();
    expect(m!.needsXL).toBe(false);
    expect(m!.reasons.some((r) => r.includes("split gas"))).toBe(true);
  });
  it("rejects a group bigger than the driver's open seats", () => {
    expect(scoreMatch(trip({ riders: 3 }), trip({ role: "driver", seats: 2 }))).toBeNull();
    expect(scoreMatch(trip({ role: "driver", seats: 2 }), trip({ riders: 3 }))).toBeNull();
  });
  it("uses a lower cutoff when given one", () => {
    // 150 min apart and a destination ~15 km from ONT: scores in the 40s.
    const far = trip({ windowStart: at(13, 30), windowEnd: at(14), destination: { name: "Fontana", lat: 34.056, lng: -117.44 } });
    expect(scoreMatch(trip({}), far)).toBeNull();
    expect(scoreMatch(trip({}), far, { ...defaultCfg(), minScore: 40 })).not.toBeNull();
  });
});

function defaultCfg() {
  return { maxTimeGapMin: 180, maxDestKm: 25, maxOriginKm: 25, minScore: 50, weights: { time: 35, destination: 25, origin: 15, detour: 15, groupFit: 10 }, standardCarSeats: 4, xlCarSeats: 6 };
}

describe("gas split", () => {
  it("estimates fuel from road miles", () => {
    // UCR to ONT is about 27 km straight, ~22 road miles, ~$3.90 at $5/gal and 28 mpg.
    const cents = estimateGasCents(27);
    expect(roadMiles(27)).toBeCloseTo(21.8, 0);
    expect(cents).toBeGreaterThan(350);
    expect(cents).toBeLessThan(450);
  });
  it("caps what a driver can ask at real costs plus tolls", () => {
    expect(maxGasShareCents(27)).toBe(estimateGasCents(27) + 4000);
    expect(maxGasShareCents(500)).toBe(estimateGasCents(500) * 2);
  });
});

describe("recurring trips", () => {
  // Monday 15 Dec 2026, 10:00 Pacific
  const now = new Date("2026-12-15T18:00:00Z");
  it("knows the Riverside weekday", () => {
    expect(pacificDay(now)).toEqual({ date: "2026-12-15", weekday: 2 });
  });
  it("lists the next week's windows on chosen days", () => {
    const w = upcomingWindows({ weekdays: [5], from: "15:00", to: "17:00" }, now);
    expect(w).toHaveLength(1);
    expect(w[0].start.toISOString()).toBe("2026-12-18T23:00:00.000Z");
  });
  it("skips today's window once it has ended and respects the end date", () => {
    expect(upcomingWindows({ weekdays: [2], from: "07:00", to: "08:00" }, now).map((x) => x.start.toISOString())).toEqual(["2026-12-22T15:00:00.000Z"]);
    expect(upcomingWindows({ weekdays: [5], from: "15:00", to: "17:00", until: new Date("2026-12-17T00:00:00Z") }, now)).toEqual([]);
  });
  it("handles daylight saving", () => {
    const march = new Date("2027-03-12T18:00:00Z"); // DST starts Sunday 14 March 2027
    const w = upcomingWindows({ weekdays: [1], from: "09:00", to: "10:00" }, march);
    expect(w[0].start.toISOString()).toBe("2027-03-15T16:00:00.000Z"); // PDT, UTC-7
  });
  it("describes days", () => {
    expect(describeWeekdays([1, 2, 3, 4, 5])).toBe("Weekdays");
    expect(describeWeekdays([5, 0])).toBe("Sun, Fri");
  });
});

describe("ratings", () => {
  it("hides averages until there are enough ratings", () => {
    expect(summarizeRatings([5, 5])).toEqual({ count: 2, average: null, trusted: false });
  });
  it("gives a trusted badge for a high average", () => {
    expect(summarizeRatings([5, 5, 4])).toEqual({ count: 3, average: 4.7, trusted: true });
    expect(summarizeRatings([5, 4, 4]).trusted).toBe(false);
  });
});

describe("phone numbers", () => {
  it("normalises US numbers", () => {
    expect(normalizeUsPhone("(951) 555-1234")).toBe("+19515551234");
    expect(normalizeUsPhone("1 951 555 1234")).toBe("+19515551234");
    expect(normalizeUsPhone("555-1234")).toBeNull();
    expect(normalizeUsPhone("+44 20 7946 0958")).toBeNull();
    expect(maskPhone("+19515551234")).toBe("(•••) •••-1234");
  });
});

describe("custom place labels", () => {
  it("hides street addresses behind the area name", () => {
    expect(publicLabel("1234 Linden St", ["street_address"], "Canyon Crest")).toBe("Near Canyon Crest");
    expect(publicLabel("1234 Linden St", [], undefined)).toBe("Custom address");
  });
  it("keeps business and landmark names", () => {
    expect(publicLabel("Costco Wholesale", ["establishment", "store"], "Riverside")).toBe("Costco Wholesale");
  });
});

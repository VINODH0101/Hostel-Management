import { describe, expect, it } from "vitest";
import {
  formatINR,
  prorateAmountPaise,
  rupeesToPaise,
  splitAmountByWeights,
} from "@/lib/money";
import {
  getDaysInMonth,
  getMonthCycleKey,
  inclusiveDayCount,
} from "@/lib/date";

describe("Money integer-paise math & formatting", () => {
  it("parses INR strings and decimals accurately without float drift", () => {
    expect(rupeesToPaise("10000")).toBe(1_000_000);
    expect(rupeesToPaise("₹10,000.50")).toBe(1_000_050);
    expect(rupeesToPaise(199.99)).toBe(19_999);
    expect(rupeesToPaise("-250.25")).toBe(-25_025);
    expect(() => rupeesToPaise("10.123")).toThrow();
    expect(() => rupeesToPaise("abc")).toThrow();
  });

  it("formats INR cleanly", () => {
    expect(formatINR(1_000_000)).toBe("₹10,000");
    expect(formatINR(1_000_050)).toBe("₹10,000.50");
    expect(formatINR(10_000_000)).toBe("₹1,00,000");
  });

  it("prorates mid-month stays deterministically", () => {
    // 15 days out of 30 on ₹10,000/month = ₹5,000
    expect(prorateAmountPaise(1_000_000, 15, 30)).toBe(500_000);
    // Full month returns exact period amount
    expect(prorateAmountPaise(999_900, 31, 31)).toBe(999_900);
    // Zero days returns 0
    expect(prorateAmountPaise(999_900, 0, 31)).toBe(0);
  });

  it("splits shared utility bills with zero paise loss", () => {
    const shares = splitAmountByWeights(10_000, [1, 1, 1]);
    expect(shares).toEqual([3334, 3333, 3333]);
    expect(shares.reduce((a, b) => a + b, 0)).toBe(10_000);

    const weighted = splitAmountByWeights(55_555, [15, 30, 10]);
    expect(weighted.reduce((a, b) => a + b, 0)).toBe(55_555);
  });
});

describe("Date & cycle utilities", () => {
  it("computes cycle keys in Asia/Kolkata", () => {
    const dt = new Date("2026-11-30T20:00:00.000Z"); // 2026-12-01 01:30 IST
    expect(getMonthCycleKey(dt, "Asia/Kolkata")).toBe("2026-12");
  });

  it("counts days in month and inclusive stay days", () => {
    expect(getDaysInMonth(2024, 2)).toBe(29);
    expect(getDaysInMonth(2026, 2)).toBe(28);
    expect(
      inclusiveDayCount(new Date("2026-11-16T00:00:00Z"), new Date("2026-11-30T00:00:00Z"))
    ).toBe(15);
  });
});

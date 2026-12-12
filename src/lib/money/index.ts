/**
 * Integer-paise monetary arithmetic and INR formatting utilities.
 * All currency persisted in DB and computed in services uses integer paise
 * (1 INR = 100 paise) to prevent IEEE-754 floating-point drift.
 */

export function assertSafeIntegerPaise(value: number, label = "amount"): number {
  if (!Number.isSafeInteger(value)) {
    throw new RangeError(`${label} must be a safe integer in paise, got ${value}`);
  }
  return value;
}

/**
 * Parse a decimal rupee input (e.g. "10000", "10,000.50", "₹8000") into integer paise.
 */
export function rupeesToPaise(input: string | number): number {
  if (typeof input === "number") {
    if (!Number.isFinite(input)) {
      throw new RangeError("Monetary input must be finite");
    }
    return rupeesToPaise(input.toFixed(2));
  }

  const cleaned = input.trim().replace(/[₹,\s]/g, "");
  if (!/^-?\d+(\.\d{1,2})?$/.test(cleaned)) {
    throw new RangeError(`Invalid INR currency string: "${input}"`);
  }

  const negative = cleaned.startsWith("-");
  const unsigned = negative ? cleaned.slice(1) : cleaned;
  const [wholePart = "0", fracPart = ""] = unsigned.split(".");
  const paddedFrac = fracPart.padEnd(2, "0");
  const paise = Number(wholePart) * 100 + Number(paddedFrac);

  assertSafeIntegerPaise(paise, "parsed paise");
  return negative ? -paise : paise;
}

export function paiseToRupees(paise: number): number {
  assertSafeIntegerPaise(paise, "paise");
  return paise / 100;
}

export function formatINR(
  paise: number,
  options: { showDecimals?: boolean } = {}
): string {
  assertSafeIntegerPaise(paise, "paise");
  const showDecimals = options.showDecimals ?? paise % 100 !== 0;
  const rupees = paise / 100;

  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    minimumFractionDigits: showDecimals ? 2 : 0,
    maximumFractionDigits: showDecimals ? 2 : 0,
  }).format(rupees);
}

/**
 * Prorate a periodic fee across active days using deterministic half-up rounding.
 */
export function prorateAmountPaise(
  periodAmountPaise: number,
  activeDays: number,
  totalDaysInPeriod: number
): number {
  assertSafeIntegerPaise(periodAmountPaise, "periodAmountPaise");
  if (totalDaysInPeriod <= 0) {
    throw new RangeError("totalDaysInPeriod must be positive");
  }
  if (activeDays < 0 || activeDays > totalDaysInPeriod) {
    throw new RangeError(
      `activeDays (${activeDays}) must be between 0 and ${totalDaysInPeriod}`
    );
  }
  if (activeDays === 0) return 0;
  if (activeDays === totalDaysInPeriod) return periodAmountPaise;

  return Math.round((periodAmountPaise * activeDays) / totalDaysInPeriod);
}

/**
 * Distribute totalPaise proportionally across weights using the largest-remainder
 * method so the sum of returned allocations equals totalPaise with zero drift.
 */
export function splitAmountByWeights(
  totalPaise: number,
  weights: readonly number[]
): number[] {
  assertSafeIntegerPaise(totalPaise, "totalPaise");
  if (totalPaise < 0) {
    throw new RangeError("totalPaise for split must be non-negative");
  }
  if (weights.length === 0) {
    throw new RangeError("At least one weight is required to split an amount");
  }

  for (const w of weights) {
    if (!Number.isFinite(w) || w < 0) {
      throw new RangeError(`Invalid split weight: ${w}`);
    }
  }

  const totalWeight = weights.reduce((acc, w) => acc + w, 0);
  if (totalWeight <= 0) {
    throw new RangeError("Total split weight must be greater than zero");
  }

  const exactShares = weights.map((w) => (totalPaise * w) / totalWeight);
  const floors = exactShares.map((share) => Math.floor(share));
  let remainder = totalPaise - floors.reduce((acc, val) => acc + val, 0);

  const ranked = exactShares
    .map((share, idx) => ({
      idx,
      fraction: share - (floors[idx] ?? 0),
    }))
    .sort((a, b) => b.fraction - a.fraction || a.idx - b.idx);

  for (let i = 0; i < ranked.length && remainder > 0; i++) {
    const item = ranked[i];
    if (!item) continue;
    floors[item.idx] = (floors[item.idx] ?? 0) + 1;
    remainder--;
  }

  return floors;
}

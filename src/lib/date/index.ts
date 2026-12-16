/**
 * Locale- and timezone-aware date helpers (defaulting to Asia/Kolkata for India-first SaaS).
 */

export const DEFAULT_TIMEZONE = "Asia/Kolkata";

export function formatDateIN(
  value: Date | string | number,
  timezone = DEFAULT_TIMEZONE
): string {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "Invalid date";
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: timezone,
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(date);
}

export function formatDateTimeIN(
  value: Date | string | number,
  timezone = DEFAULT_TIMEZONE
): string {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "Invalid date";
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: timezone,
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

export function getZonedDateParts(
  date: Date,
  timezone = DEFAULT_TIMEZONE
): { year: number; month: number; day: number } {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);

  const year = Number(parts.find((p) => p.type === "year")?.value ?? "1970");
  const month = Number(parts.find((p) => p.type === "month")?.value ?? "1");
  const day = Number(parts.find((p) => p.type === "day")?.value ?? "1");
  return { year, month, day };
}

export function getZonedDateKey(date: Date, timezone = DEFAULT_TIMEZONE): string {
  const { year, month, day } = getZonedDateParts(date, timezone);
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function getTimezoneOffsetMs(date: Date, timezone = DEFAULT_TIMEZONE): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);

  const get = (type: string) =>
    Number(parts.find((p) => p.type === type)?.value ?? "0");
  const asUtc = Date.UTC(
    get("year"),
    get("month") - 1,
    get("day"),
    get("hour"),
    get("minute"),
    get("second")
  );
  const truncatedSec = Math.floor(date.getTime() / 1000) * 1000;
  return asUtc - truncatedSec;
}

export function getZonedDayStart(
  year: number,
  month1To12: number,
  day: number,
  timezone = DEFAULT_TIMEZONE
): Date {
  const approxUtc = new Date(Date.UTC(year, month1To12 - 1, day, 0, 0, 0, 0));
  const offset = getTimezoneOffsetMs(approxUtc, timezone);
  return new Date(approxUtc.getTime() - offset);
}

export function getZonedDayEnd(
  year: number,
  month1To12: number,
  day: number,
  timezone = DEFAULT_TIMEZONE
): Date {
  const approxUtc = new Date(Date.UTC(year, month1To12 - 1, day, 23, 59, 59, 999));
  const offset = getTimezoneOffsetMs(approxUtc, timezone);
  return new Date(approxUtc.getTime() - offset);
}

export function getZonedMonthBounds(
  year: number,
  month1To12: number,
  timezone = DEFAULT_TIMEZONE
): {
  periodStart: Date;
  periodEnd: Date;
  daysInMonth: number;
  cycleKey: string;
} {
  const daysInMonth = getDaysInMonth(year, month1To12);
  return {
    periodStart: getZonedDayStart(year, month1To12, 1, timezone),
    periodEnd: getZonedDayEnd(year, month1To12, daysInMonth, timezone),
    daysInMonth,
    cycleKey: `${String(year).padStart(4, "0")}-${String(month1To12).padStart(2, "0")}`,
  };
}

/**
 * Returns YYYY-MM cycle key for monthly billing in the configured timezone.
 */
export function getMonthCycleKey(date: Date, timezone = DEFAULT_TIMEZONE): string {
  const { year, month } = getZonedDateParts(date, timezone);
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}`;
}

export function getDaysInMonth(year: number, month1To12: number): number {
  return new Date(Date.UTC(year, month1To12, 0)).getUTCDate();
}

export function addDays(date: Date, days: number): Date {
  const copy = new Date(date.getTime());
  copy.setUTCDate(copy.getUTCDate() + days);
  return copy;
}

/**
 * Whole calendar days inclusive between start and end dates in the property timezone.
 */
export function inclusiveDayCount(
  startDate: Date,
  endDate: Date,
  timezone = DEFAULT_TIMEZONE
): number {
  const s = getZonedDateParts(startDate, timezone);
  const e = getZonedDateParts(endDate, timezone);
  const startCal = Date.UTC(s.year, s.month - 1, s.day);
  const endCal = Date.UTC(e.year, e.month - 1, e.day);
  if (endCal < startCal) return 0;
  return Math.floor((endCal - startCal) / 86_400_000) + 1;
}

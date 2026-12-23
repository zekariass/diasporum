const MINUTE = 60;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

const plural = (count: number, unit: string) =>
  `${count} ${unit}${count === 1 ? "" : "s"}`;

/** The configured lock in words: "24 hours", "3 days", "30 minutes". */
export function lockLabel(seconds: number): string {
  if (seconds >= 2 * DAY && seconds % DAY === 0)
    return plural(seconds / DAY, "day");
  if (seconds >= HOUR) return plural(Math.round(seconds / HOUR), "hour");
  return plural(Math.max(1, Math.round(seconds / MINUTE)), "minute");
}

/** How long until a moment, rounded up: "5 hours". Null once it has passed. */
export function timeLeft(iso: string | null, now = Date.now()): string | null {
  if (!iso) return null;
  const seconds = (new Date(iso).getTime() - now) / 1000;
  if (!(seconds > 0)) return null;
  if (seconds > 2 * DAY) return plural(Math.ceil(seconds / DAY), "day");
  if (seconds > HOUR) return plural(Math.ceil(seconds / HOUR), "hour");
  return plural(Math.ceil(seconds / MINUTE), "minute");
}

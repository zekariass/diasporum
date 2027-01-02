/**
 * Dates and times as typed for an event: "2027-01-09T11:00", the clock where the event is.
 * No imports: unit-tested directly by Node's test runner.
 */

const LOCAL = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/;

function clock(at: Date, timeZone: string): Record<string, string> {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit",
  }).formatToParts(at);
  return Object.fromEntries(parts.map((p) => [p.type, p.value]));
}

/** How far the clock there is ahead of UTC at that moment, in milliseconds. */
function offset(at: Date, timeZone: string): number {
  const c = clock(at, timeZone);
  return Date.UTC(+c.year, +c.month - 1, +c.day, +c.hour, +c.minute, +c.second) - Math.floor(at.getTime() / 1000) * 1000;
}

/** The value of a date and time field for a moment; "" when there is none. */
export function toLocal(iso: string | null, timeZone: string): string {
  if (!iso) return "";
  const c = clock(new Date(iso), timeZone);
  return `${c.year.padStart(4, "0")}-${c.month}-${c.day}T${c.hour}:${c.minute}`;
}

/** The moment that was typed, or null when it isn't a real date and time. */
export function fromLocal(value: string, timeZone: string): string | null {
  const match = LOCAL.exec(value);
  if (!match) return null;
  const [year, month, day, hour, minute] = match.slice(1).map(Number);
  const typed = Date.UTC(year, month - 1, day, hour, minute);
  const check = new Date(typed);
  // Date.UTC turns 30 February into 2 March, and 24:00 into the next day.
  if (check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day || check.getUTCHours() !== hour || minute > 59) return null;
  // The offset is looked up twice because the clock may change between the guess and the answer.
  const first = offset(new Date(typed), timeZone);
  return new Date(typed - offset(new Date(typed - first), timeZone)).toISOString();
}

/** "Europe/London" → "London"; "America/Argentina/Buenos_Aires" → "Buenos Aires". */
export function zoneName(timeZone: string): string {
  return (timeZone.split("/").pop() ?? timeZone).replace(/_/g, " ");
}

/** Timezones to choose from; the ones in `keep` are always there. */
export function timezones(...keep: string[]): string[] {
  return [...new Set([...Intl.supportedValuesOf("timeZone"), ...keep, "UTC"])].sort();
}

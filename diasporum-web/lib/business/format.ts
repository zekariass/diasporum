import type { Money } from "./types.ts";

/** Plain-words formatting for the business dashboard. */

const COUNT = new Intl.NumberFormat("en-GB");

/** ISO 4217 digits as the backend sends them: the exponent, not the browser's idea of it, decides. */
export function money({ amountMinor, currencyCode, exponent }: Money): string {
  return currency(amountMinor / 10 ** exponent, currencyCode, exponent);
}

/** Amount on a graph's axis: whole units only. */
export function wholeMoney({ amountMinor, currencyCode, exponent }: Money): string {
  return currency(amountMinor / 10 ** exponent, currencyCode, 0);
}

function currency(amount: number, code: string, digits: number): string {
  try {
    return new Intl.NumberFormat("en-GB", {
      style: "currency",
      currency: code,
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    }).format(amount);
  } catch {
    return `${amount.toFixed(digits)} ${code}`;
  }
}

export function count(n: number): string {
  return COUNT.format(n);
}

/** plural(1, "order") → "1 order"; plural(3, "enquiry", "enquiries") → "3 enquiries". */
export function plural(n: number, one: string, many = `${one}s`): string {
  return `${count(n)} ${n === 1 ? one : many}`;
}

const parts = (timeZone: string, options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat("en-GB", { timeZone, ...options });

const dayKey = (date: Date, timeZone: string) =>
  new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(date);

/** "Today, 08:12", "Yesterday, 21:40", "30 Dec", "30 Dec 2025". */
export function shortTime(iso: string, timeZone: string, now: Date): string {
  const date = new Date(iso);
  const day = dayKey(date, timeZone);
  const time = parts(timeZone, { hour: "2-digit", minute: "2-digit" }).format(date);
  if (day === dayKey(now, timeZone)) return `Today, ${time}`;
  if (day === dayKey(new Date(now.getTime() - 86_400_000), timeZone)) return `Yesterday, ${time}`;
  return shortDate(iso, timeZone, now);
}

export function shortDate(iso: string, timeZone: string, now: Date): string {
  const date = new Date(iso);
  const sameYear = dayKey(date, timeZone).slice(0, 4) === dayKey(now, timeZone).slice(0, 4);
  return parts(timeZone, { day: "numeric", month: "short", ...(sameYear ? {} : { year: "numeric" }) }).format(date);
}

/** "Friday 1 January" */
export function longDate(date: Date, timeZone: string): string {
  return parts(timeZone, { weekday: "long", day: "numeric", month: "long" }).format(date).replace(",", "");
}

export function greeting(now: Date, timeZone: string): string {
  const hour = Number(parts(timeZone, { hour: "2-digit", hour12: false }).format(now)) % 24;
  return hour < 5 ? "Hello" : hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
}

/** "Saturday, 11:00 to 18:00" in the event's own timezone; the end is left out when it is another day. */
export function eventTime(startsAt: string, endsAt: string | null, timeZone: string): string {
  const start = new Date(startsAt);
  const clock = parts(timeZone, { hour: "2-digit", minute: "2-digit" });
  const begins = `${parts(timeZone, { weekday: "long" }).format(start)}, ${clock.format(start)}`;
  if (!endsAt || dayKey(new Date(endsAt), timeZone) !== dayKey(start, timeZone)) return begins;
  return `${begins} to ${clock.format(new Date(endsAt))}`;
}

/**
 * "Saturday 9 January, 11:00 to 18:00", on the event's own clock. Another day or year is written out:
 * "Saturday 9 January 2027, 20:00 to Sunday 10 January 2027, 02:00".
 */
export function eventWhen(startsAt: string, endsAt: string | null, timeZone: string, now: Date): string {
  const start = new Date(startsAt);
  const clock = parts(timeZone, { hour: "2-digit", minute: "2-digit" });
  const day = (date: Date) => {
    const year = dayKey(date, timeZone).slice(0, 4);
    return `${longDate(date, timeZone)}${year === dayKey(now, timeZone).slice(0, 4) ? "" : ` ${year}`}`;
  };
  const begins = `${day(start)}, ${clock.format(start)}`;
  if (!endsAt) return begins;
  const end = new Date(endsAt);
  return `${begins} to ${dayKey(end, timeZone) === dayKey(start, timeZone) ? "" : `${day(end)}, `}${clock.format(end)}`;
}

export function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const letters = words.length > 1 ? [words[0], words[words.length - 1]].map((w) => [...w][0]) : [...(words[0] ?? "?")].slice(0, 2);
  return letters.join("").toUpperCase();
}

export function country(code: string): string {
  try {
    return new Intl.DisplayNames("en-GB", { type: "region" }).of(code) ?? code;
  } catch {
    return code;
  }
}

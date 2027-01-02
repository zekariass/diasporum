import { count, money, plural, wholeMoney } from "@/lib/business/format";
import { chartData, rangeOf, type Days } from "@/lib/business/series";
import type { DailySeries } from "@/lib/business/types";
import { Chart } from "./chart";

/** Graph of how many: orders, tickets, views… `many` defaults to `one` plus "s". */
export function CountChart({ heading, series, days, one, many }: {
  heading: string;
  series: DailySeries;
  days: Days;
  one: string;
  many?: string;
}) {
  return (
    <Chart
      heading={heading}
      total={plural(series.total, one, many)}
      compare={`${count(series.previousTotal)} in ${rangeOf(days).before}`}
      data={chartData(series, (n) => plural(n, one, many), count)}
    />
  );
}

/** Graph of how much, in one currency. */
export function MoneyChart({ heading, series, currencyCode, exponent, days, note }: {
  heading: string;
  series: DailySeries;
  currencyCode: string;
  exponent: number;
  days: Days;
  note?: string;
}) {
  const text = (amountMinor: number) => money({ amountMinor, currencyCode, exponent });
  return (
    <Chart
      heading={heading}
      total={text(series.total)}
      compare={`${text(series.previousTotal)} in ${rangeOf(days).before}`}
      data={chartData(series, text, (amountMinor) => wholeMoney({ amountMinor, currencyCode, exponent }), 10 ** exponent)}
      note={note}
    />
  );
}

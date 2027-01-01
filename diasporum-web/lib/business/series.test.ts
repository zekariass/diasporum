import assert from "node:assert/strict";
import { test } from "node:test";
import { chartData, niceTop, parseDays } from "./series.ts";

function series(days: number, value: (i: number) => number) {
  const byDay = Array.from({ length: days }, (_, i) => ({
    date: new Date(Date.UTC(2026, 11, 1 + i)).toISOString().slice(0, 10), value: value(i),
  }));
  return { total: byDay.reduce((n, d) => n + d.value, 0), previousTotal: 0, byDay };
}

test("the time range falls back to 30 days", () => {
  assert.equal(parseDays("7"), 7);
  assert.equal(parseDays("84"), 84);
  assert.equal(parseDays("365"), 30);
  assert.equal(parseDays(""), 30);
});

test("the top of a graph is round, covers the highest column and has a round half", () => {
  for (const peak of [0, 1, 2, 3, 7, 10, 11, 99, 128, 1234, 99_999]) {
    const top = niceTop(peak);
    assert.ok(top >= peak && top > 0, `${peak} → ${top}`);
    assert.ok(Number.isInteger(top / 2), `${peak} → ${top}`);
  }
  assert.equal(niceTop(4_250, 100), 6_000);
  assert.equal(niceTop(0, 100), 200);
});

test("a month is drawn by day", () => {
  const data = chartData(series(30, (i) => i), (n) => `${n} orders`, String);
  assert.equal(data.points.length, 30);
  assert.deepEqual(data.points[0], { value: 0, text: "0 orders", label: "1 Dec", period: "1 Dec" });
  assert.equal(data.top, 40);
  assert.equal(data.midLabel, "20");
});

test("12 weeks are drawn by week and add up to the same total", () => {
  const input = series(84, () => 2);
  const data = chartData(input, String, String);
  assert.equal(data.points.length, 12);
  assert.equal(data.points[0].value, 14);
  assert.equal(data.points[0].period, "1 to 7 Dec");
  assert.equal(data.points[4].period, "29 Dec to 4 Jan");
  assert.equal(data.points.reduce((n, p) => n + p.value, 0), input.total);
});

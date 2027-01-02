"use client";

import { useState } from "react";
import type { ChartData } from "@/lib/business/series";

/**
 * One figure over time as columns, with the same numbers as a table one tap away. A single series
 * in brand violet, so it needs no legend: the heading names it.
 */
export function Chart({ heading, total, compare, data, note }: {
  heading: string;
  /** The whole period as read out, e.g. "£1,240.00". */
  total: string;
  /** The period before it, e.g. "£980.00 in the 30 days before". */
  compare: string;
  data: ChartData;
  /** What the figure leaves out. */
  note?: string;
}) {
  const [asTable, setAsTable] = useState(false);
  const [at, setAt] = useState(-1);
  const { points, top, topLabel, midLabel } = data;
  const first = points[0];
  const last = points[points.length - 1];
  const middle = points[Math.floor((points.length - 1) / 2)];
  const tip = points[at];
  const x = (at + 0.5) / points.length;

  return (
    <section className="min-w-0 rounded-2xl border border-line bg-white px-5 pb-[18px] pt-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 pt-1">
          <h3 className="text-sm font-semibold text-ink-soft">{heading}</h3>
          <p className="text-2xl font-bold leading-[30px] tracking-tight text-ink">{total}</p>
          <p className="text-[13px] leading-[18px] text-muted">{compare}</p>
        </div>
        <button
          type="button"
          onClick={() => {
            setAsTable(!asTable);
            setAt(-1);
          }}
          aria-label={`Show ${heading} as a ${asTable ? "graph" : "table"}`}
          className="min-h-11 shrink-0 px-1 text-[13px] font-semibold text-brand-700 hover:underline"
        >
          {asTable ? "Graph" : "Table"}
        </button>
      </div>

      {asTable ? (
        <div tabIndex={0} role="region" aria-label={`${heading} by date`} className="mt-2.5 h-[146px] overflow-y-auto rounded-[10px] border border-line">
          <table className="w-full text-[13px] leading-[18px]">
            <thead className="sr-only">
              <tr>
                <th scope="col">Date</th>
                <th scope="col">{heading}</th>
              </tr>
            </thead>
            <tbody>
              {points.map((p) => (
                <tr key={p.period} className="border-b border-[#eeebe6] last:border-0">
                  <th scope="row" className="px-3 py-[7px] text-left font-normal text-ink">{p.period}</th>
                  <td className="px-3 py-[7px] text-right font-semibold tabular-nums text-ink">{p.text}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div
          role="img"
          aria-label={`${heading}, from ${first.period} to ${last.period}: ${total} in all`}
          className="mt-4 flex gap-2.5"
        >
          <div aria-hidden="true" className="flex h-[120px] shrink-0 flex-col justify-between text-right text-xs tabular-nums text-muted">
            <span className="h-0 leading-[0]">{topLabel}</span>
            <span className="h-0 leading-[0]">{midLabel}</span>
            <span className="h-0 leading-[0]">0</span>
          </div>
          <div className="min-w-0 flex-1">
            <div onPointerLeave={() => setAt(-1)} className="relative h-[120px] border-b border-[#d3cfc8]">
              <div className="absolute inset-x-0 top-0 h-px bg-[#eeebe6]" />
              <div className="absolute inset-x-0 top-[60px] h-px bg-[#eeebe6]" />
              <div className="absolute inset-0 flex items-stretch">
                {points.map((p, i) => (
                  <div key={p.period} onPointerEnter={() => setAt(i)} className="flex min-w-0 flex-1 items-end justify-center px-px">
                    <div
                      className={`w-full max-w-6 rounded-t ${i === at ? "bg-brand-900" : "bg-brand-600"}`}
                      style={{ height: `${((p.value / top) * 100).toFixed(1)}%` }}
                    />
                  </div>
                ))}
              </div>
              {tip && (
                <div
                  className="pointer-events-none absolute -top-2 z-10 whitespace-nowrap rounded-lg bg-ink px-2.5 py-1.5 text-white"
                  style={{
                    left: `${(x * 100).toFixed(1)}%`,
                    transform: x < 0.2 ? undefined : x > 0.8 ? "translateX(-100%)" : "translateX(-50%)",
                  }}
                >
                  <p className="text-sm font-bold leading-[18px]">{tip.text}</p>
                  <p className="text-xs text-[#d6d3dc]">{tip.period}</p>
                </div>
              )}
            </div>
            <div aria-hidden="true" className="flex justify-between pt-1.5 text-xs text-muted">
              <span>{first.label}</span>
              <span>{middle.label}</span>
              <span>{last.label}</span>
            </div>
          </div>
        </div>
      )}
      {note && <p className="mt-3 text-[13px] leading-[18px] text-muted">{note}</p>}
    </section>
  );
}

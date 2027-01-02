import Link from "next/link";
import type { ReactNode } from "react";
import { CODE_TABS, codeRules, codeStatus, codeTab, gives, openTab, usedText, whenText, type Code, type CodeTab } from "@/lib/business/codes";
import { count } from "@/lib/business/format";
import { ShowFromTop } from "./show-from-top";
import { Card, Notice, PillLink, PillRow, ShareBar, Status } from "./ui";

/** What a page adds for the code that is open. */
export interface CodeExtras {
  buttons: ReactNode;
  /** What was sold with it, and what it took off; null when this person may not see money. */
  sold: string | null;
  moneyOff: string | null;
  /** The rule only this kind of code has. */
  scope: { label: string; text: string };
  remove: ReactNode;
}

/** The codes of a shop or an event: tabs, the list, and the one that is open. */
export function CodeBoard({ codes, show, open, closed = false, href, timezone, now, extras }: {
  codes: Code[];
  /** From the address: the tab and the code that were asked for. */
  show: string;
  open: string;
  /** The event is over or cancelled. */
  closed?: boolean;
  href: (change: { show?: CodeTab | null; open?: string | null }) => string;
  timezone: string;
  now: Date;
  extras: (code: Code) => CodeExtras;
}) {
  const tabOf = (c: Code) => codeTab(c, now, closed);
  const chosen = codes.find((c) => c.id === open) ?? null;
  const tab = openTab(chosen && tabOf(chosen), show, codes.map(tabOf));
  const many = (t: CodeTab) => codes.filter((c) => tabOf(c) === t).length;
  const list = codes.filter((c) => tabOf(c) === tab);
  // Without a choice, wide screens show the first one next to the list; small ones only the list.
  const shown = chosen ?? list[0] ?? null;
  return (
    <>
      <div className={chosen ? "hidden lg:block" : undefined}>
        <PillRow label="Which codes">
          {CODE_TABS.filter((t) => t.show === "ACTIVE" || t.show === tab || many(t.show) > 0).map((t) => (
            <PillLink key={t.show} href={href({ show: t.show })} active={t.show === tab}>{t.label} {count(many(t.show))}</PillLink>
          ))}
        </PillRow>
      </div>
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <div className={`min-w-0 ${chosen ? "hidden lg:block" : ""}`}>
          <Card flush>
            {list.length === 0 && <p className="px-5 py-8 text-center text-sm text-ink-soft">No codes here.</p>}
            <ul aria-label="Codes" className="divide-y divide-line">
              {list.map((c) => {
                const color = c === chosen ? "bg-brand-50" : c === shown ? "hover:bg-background lg:bg-brand-50" : "hover:bg-background";
                return (
                  <li key={c.id}>
                    <Link href={href({ open: c.id })} scroll={false} aria-current={c === chosen ? "true" : undefined} className={`flex flex-col gap-1 px-5 py-3.5 ${color}`}>
                      <span className="flex items-center justify-between gap-3">
                        <span className="min-w-0 truncate text-[15px] font-bold leading-5 tracking-[0.02em] text-ink">{c.code}</span>
                        <Status look={codeStatus(c, now, closed)} />
                      </span>
                      <span className="text-sm text-ink">{gives(c)}</span>
                      <span className="flex justify-between gap-3 text-[13px] leading-[18px] text-ink-soft">
                        <span>{whenText(c, timezone, now, closed)}</span>
                        <span className="tabular-nums">{usedText(c)}</span>
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </Card>
        </div>
        {shown && (
          <div className={`min-w-0 flex-col gap-3 ${chosen ? "flex" : "hidden lg:flex"}`}>
            {chosen && <ShowFromTop key={chosen.id} />}
            <Link href={href({ show: tab })} className="self-start text-sm font-semibold text-brand-700 hover:underline lg:hidden">Back to all codes</Link>
            {/* Keyed, so that an error or an open question never carries over to another one. */}
            <Detail key={shown.id} code={shown} extras={extras(shown)} closed={closed} timezone={timezone} now={now} />
          </div>
        )}
      </div>
    </>
  );
}

function Detail({ code, extras, closed, timezone, now }: { code: Code; extras: CodeExtras; closed: boolean; timezone: string; now: Date }) {
  const tab = codeTab(code, now, closed);
  return (
    <section aria-label={code.code} className="rounded-2xl border border-line bg-white">
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-line px-5 py-5 sm:px-6">
        <div className="flex min-w-0 flex-col gap-1">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5">
            <h2 className="text-xl font-bold leading-[26px] tracking-[0.02em] text-ink [overflow-wrap:anywhere]">{code.code}</h2>
            <Status look={codeStatus(code, now, closed)} />
          </div>
          <p className="text-sm text-muted">{gives(code)}. {whenText(code, timezone, now, closed)}.</p>
        </div>
        {extras.buttons}
      </div>
      <div className="flex flex-col gap-5 px-5 pb-6 pt-5 sm:px-6">
        {tab === "PAUSED" && <Notice tone="amber">Buyers can&apos;t use this code until you turn it back on.</Notice>}
        <dl className="grid grid-cols-[repeat(auto-fit,minmax(110px,1fr))] gap-x-6 gap-y-4">
          <Stat label="Times used" text={code.limit === null ? count(code.used) : `${count(code.used)} of ${count(code.limit)}`}>
            {code.limit !== null && <ShareBar part={code.used} whole={code.limit} />}
          </Stat>
          {extras.sold !== null && <Stat label="Sold with it" text={extras.sold} />}
          {extras.moneyOff !== null && code.kind !== "FREE_SHIPPING" && <Stat label="Money off" text={extras.moneyOff} />}
        </dl>
        <div>
          <h3 className="mb-1 text-[15px] font-semibold text-ink">Rules</h3>
          <dl className="divide-y divide-[#eeebe6]">
            {codeRules(code, extras.scope, timezone, now).map((r) => (
              <div key={r.label} className="flex justify-between gap-4 py-2 text-sm">
                <dt className="shrink-0 text-ink-soft">{r.label}</dt>
                <dd className="min-w-0 text-right font-medium text-ink [overflow-wrap:anywhere]">{r.text}</dd>
              </div>
            ))}
          </dl>
        </div>
        {extras.remove}
      </div>
    </section>
  );
}

function Stat({ label, text, children }: { label: string; text: string; children?: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <dt className="text-[13px] leading-[18px] text-muted">{label}</dt>
      <dd className="flex flex-col gap-2 text-xl font-bold leading-[26px] tracking-tight tabular-nums text-ink">{text}{children}</dd>
    </div>
  );
}

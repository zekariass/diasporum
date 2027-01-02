import { amountText } from "@/lib/business/ad-input";
import { adMoney, amountBuys } from "@/lib/business/ads";
import { currencyExponent, toMinor } from "@/lib/business/currency";
import { Field, INPUT } from "./ui";

export interface AmountPrice {
  chargeModel: string;
  rateMinor: number | null;
  currencyCode: string;
}

/** Common amounts with what they buy, and a field for any other. `value` is the amount as typed. */
export function AmountField({ label, choices, price, value, disabled = false, onChange }: {
  label: string;
  choices: readonly number[];
  price: AmountPrice;
  value: string;
  disabled?: boolean;
  onChange: (value: string) => void;
}) {
  const typed = toMinor(value, currencyExponent(price.currencyCode));
  const buys = (amount: number) => amountBuys(amount, price.chargeModel, price.rateMinor);
  return (
    <div className="flex flex-col gap-4">
      <div role="group" aria-label={label} className="grid grid-cols-[repeat(auto-fit,minmax(min(160px,100%),1fr))] gap-3">
        {choices.map((amount) => {
          const on = typed === amount;
          return (
            <button
              key={amount}
              type="button"
              aria-pressed={on}
              disabled={disabled}
              onClick={() => onChange(amountText(amount, price.currencyCode))}
              className={`flex min-h-[92px] flex-col justify-center gap-1 rounded-[14px] border-2 px-4 py-3 text-left transition ${on ? "border-brand-600 bg-brand-50" : "border-line bg-white hover:bg-background"}`}
            >
              <span className="text-[22px] font-bold leading-7 text-ink">{adMoney(amount, price.currencyCode)}</span>
              <span className="text-sm text-ink-soft">{buys(amount)}</span>
            </button>
          );
        })}
      </div>
      <div className="flex flex-wrap items-end gap-x-4 gap-y-2">
        <div className="w-56">
          <Field label={`Or another amount, in ${price.currencyCode}`}>
            <input value={value} onChange={(e) => onChange(e.target.value)} disabled={disabled} required inputMode="decimal" autoComplete="off" className={INPUT} />
          </Field>
        </div>
        {typed !== null && typed > 0 && !choices.includes(typed) && <p className="pb-3 text-sm text-ink-soft">{buys(typed)}</p>}
      </div>
    </div>
  );
}

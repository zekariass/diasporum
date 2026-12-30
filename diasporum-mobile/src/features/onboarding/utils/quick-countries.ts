/** The few countries offered as one-tap tiles; the full list opens from the rows. */
import type { CountryView } from '@/features/communities/types/community-types';

export type CountryQuestion = 'origin' | 'current';

const QUICK: Record<CountryQuestion, readonly string[]> = {
  origin: ['ET', 'NG', 'IN', 'BR'],
  current: ['GB', 'CA', 'DE', 'AE'],
};

const SHORT_NAMES: Readonly<Record<string, string>> = { GB: 'UK', AE: 'UAE', US: 'USA' };

/** A name short enough for a tile. */
export function shortCountryName(country: CountryView): string {
  return SHORT_NAMES[country.iso2.toUpperCase()] ?? country.name;
}

/**
 * Four tiles for a question. A country picked from the full list takes the last
 * tile, so the current answer is always visible.
 */
export function quickCountries(
  countries: readonly CountryView[],
  question: CountryQuestion,
  chosenId: string | null,
): CountryView[] {
  const byCode = new Map(countries.map((c) => [c.iso2.toUpperCase(), c]));
  const quick = QUICK[question].flatMap((code) => byCode.get(code) ?? []);
  const chosen = countries.find((c) => c.id === chosenId);
  if (!chosen || quick.some((c) => c.id === chosen.id)) return quick;
  return [...quick.slice(0, QUICK[question].length - 1), chosen];
}

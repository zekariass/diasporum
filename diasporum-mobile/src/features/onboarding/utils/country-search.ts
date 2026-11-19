/**
 * Pure helpers for the country picker sheet.
 */

import type { CountryView } from '@/features/communities/types/community-types';

/** Lower-case, accent-free form used for matching and A–Z grouping. */
function fold(value: string): string {
  return value.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
}

/** Countries whose name, demonym or ISO code matches the query, A–Z. */
export function filterCountries(countries: readonly CountryView[], query: string): CountryView[] {
  const q = fold(query);
  const sorted = [...countries].sort((a, b) => a.name.localeCompare(b.name));
  if (!q) return sorted;
  return sorted.filter(
    (c) =>
      fold(c.name).includes(q) ||
      (c.demonym != null && fold(c.demonym).includes(q)) ||
      c.iso2.toLowerCase() === q ||
      c.iso3.toLowerCase() === q,
  );
}

export interface CountrySection {
  readonly title: string;
  readonly data: CountryView[];
}

/** Groups already-sorted countries under their first letter ("#" for non A–Z). */
export function groupCountriesByLetter(countries: readonly CountryView[]): CountrySection[] {
  const sections: CountrySection[] = [];
  for (const country of countries) {
    const first = fold(country.name).charAt(0).toUpperCase();
    const title = /[A-Z]/.test(first) ? first : '#';
    const last = sections[sections.length - 1];
    if (last && last.title === title) last.data.push(country);
    else sections.push({ title, data: [country] });
  }
  return sections;
}

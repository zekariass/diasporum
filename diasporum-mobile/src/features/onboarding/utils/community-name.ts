/** "Ethiopians in UK" on two lines: who, then where. */
export function splitCommunityName(name: string): readonly [people: string, place: string | null] {
  const at = name.indexOf(' in ');
  if (at <= 0) return [name, null];
  return [name.slice(0, at), name.slice(at + 1)];
}

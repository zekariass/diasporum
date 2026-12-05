/**
 * A community "shares a country" with a member when it matches their origin or
 * residence. Only those are suggested (others are found by searching), and only
 * they open dating and the member list. The server enforces the latter.
 */
export function sharesCountry(
  community: { originCountryId?: string | null; destinationCountryId?: string | null },
  member: { originCountryId?: string | null; currentCountryId?: string | null } | null | undefined,
): boolean {
  const origin = member?.originCountryId;
  const current = member?.currentCountryId;
  // Without the member's countries there is nothing to compare: hide nothing.
  if (!origin && !current) return true;
  return (
    (!!origin && community.originCountryId === origin) ||
    (!!current && community.destinationCountryId === current)
  );
}

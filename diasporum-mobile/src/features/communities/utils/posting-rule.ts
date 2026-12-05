/** What joining a community opens, in a sentence or two. */
export function postingRule(isHome: boolean, sharesCountry = true): string {
  if (isHome) return "This is your home community. Posting here is free.";
  const rule = "Reading and replying are free. Posting here needs Premium.";
  return sharesCountry
    ? rule
    : `${rule} Dating and the member list stay closed, as it shares neither of your countries.`;
}

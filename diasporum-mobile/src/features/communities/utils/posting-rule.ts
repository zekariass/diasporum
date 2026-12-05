/** What posting in a joined community costs, in one sentence or two. */
export function postingRule(isHome: boolean): string {
  return isHome
    ? "This is your home community. Posting here is free."
    : "Reading and replying are free. Posting here needs Premium.";
}

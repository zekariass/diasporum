export const FEATURE_FLAGS: Readonly<{ clips: boolean; feedCatchUp: boolean }> = {
  clips: false,
  /**
   * Home's catch-up aids in the time-ordered feeds (Latest, Following): the
   * "↑ N new posts" pill and the "You're all caught up" divider above the
   * posts that were already there on your last visit.
   */
  feedCatchUp: false,
};

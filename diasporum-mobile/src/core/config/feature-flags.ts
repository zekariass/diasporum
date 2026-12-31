export const FEATURE_FLAGS: Readonly<{ clips: boolean; feedCatchUp: boolean; groupChats: boolean }> = {
  clips: false,
  /**
   * Home's catch-up aids in the time-ordered feeds (Latest, Following): the
   * "↑ N new posts" pill and the "You're all caught up" divider above the
   * posts that were already there on your last visit.
   */
  feedCatchUp: false,
  /**
   * Private group chats (stage 1, docs/design/group-chats.md). Off hides every
   * entry point: the inbox's Groups chip and group rows, group invites in
   * Requests, "New group", group unread in the badges, the privacy toggle and
   * notification taps into groups; the /groups routes redirect Home.
   */
  groupChats: true,
};

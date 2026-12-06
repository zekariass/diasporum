/**
 * Feed copy — every new social-feed string lives here so UI localisation is a
 * later swap of this module, not a rewrite of components
 * (docs/design/social/COMMUNITY_SOCIAL_EXPERIENCE.md §7.2 rule 7).
 */
import type { ReportReason } from "./types/feed-types";

export const FeedStrings = {
  composerPrompt: "Share something with your community…",
  composerA11y: "Create a post",
  composerPhotoA11y: "Create a photo post",

  tabs: { FOR_YOU: "For you", FOLLOWING: "Following", LATEST: "Latest" },
  chipAll: "All",
  chipAllA11y: "All posts",
  chipHelp: "Help",
  chipPolls: "Polls",

  helpIntro: "Requests and offers from people in your community.",
  helpIntroAction: "Ask for help",
  pollIntro: "Vote on what your community is deciding.",
  pollIntroAction: "Create a poll",

  newPosts: "New posts",
  newPostsA11y: "New posts available. Show them.",
  caughtUp: "You're all caught up",
  loadMoreFailed: "Couldn't load more",
  retry: "Retry",

  showMore: "Show more",
  showLess: "Show less",

  context: {
    announcement: "Announcement",
    askingHelp: "Asking for help",
    offeringHelp: "Offering help",
    inCommunity: (name: string) => `From ${name}`,
    sharedTo: (n: number) => `Shared to ${n} communities`,
    sharedOrigin: "Shared to all origin communities",
    sharedCountry: "Shared to all communities in this country",
    sponsored: "Sponsored",
  },
  helpStatus: {
    RESOLVED: "Resolved",
    CLOSED: "Closed",
    EXPIRED: "Expired",
    PAUSED: "Paused",
  } as Record<string, string>,

  menu: {
    follow: (handle: string) => `Follow ${handle}`,
    unfollow: (handle: string) => `Unfollow ${handle}`,
    block: (handle: string) => `Block ${handle}`,
    blockConfirm: (handle: string) =>
      `Block ${handle}? They won't be able to follow you or message you, and you won't see their posts.`,
    edit: "Edit",
    closePoll: "Close poll",
    closePollConfirm: "Close this poll? This cannot be undone.",
    markResolved: "Mark help resolved",
    delete: "Delete",
    deleteConfirm: "Delete this post? This can't be undone.",
    report: "Report post",
    reportPoll: "Report poll",
    reportTitle: "Why are you reporting this?",
  },

  toast: {
    saved: "Saved",
    unsaved: "Removed from saved",
    saveFailed: "Couldn't save this post",
    likeFailed: "Couldn't like this post",
    reported: "Thanks — our moderators will review it.",
    reportFailed: "Couldn't send the report. Try again.",
    blocked: (handle: string) => `Blocked ${handle}`,
    blockFailed: "Couldn't block. Try again.",
    deleteFailed: "Couldn't delete post. It has been restored.",
    resolved: "Marked as resolved",
    resolveFailed: "Couldn't update the help request",
    closePollFailed: "Couldn't close the poll",
    nowViewing: (name: string) => `Now viewing ${name}`,
  },

  empty: {
    firstPost: (community: string | null) =>
      community ? `Be the first to post in ${community}` : "Be the first to post",
    firstPostBody: "Introduce yourself or ask a question.",
    writePost: "Write a post",
    following: "Follow people to fill this feed",
    followingBody:
      "Posts from people you follow, from every community, appear here.",
    findPeople: "Find people",
    category: (name: string | null) =>
      name ? `No posts in ${name} yet` : "No posts in this topic yet",
    clearFilter: "Clear filter",
    help: "No open help requests",
    helpBody: "Ask your community for a hand, or offer yours.",
    polls: "No polls yet",
    pollsBody: "Ask your community a question and let them vote.",
    errorTitle: "Couldn't load the feed",
    tryAgain: "Try again",
  },
} as const;

/** Human-readable report reasons mapped onto the backend ReportReason enum. */
export const REPORT_REASON_LABELS: { reason: ReportReason; label: string }[] = [
  { reason: "SPAM", label: "Spam" },
  { reason: "SCAM", label: "Scam or fraud" },
  { reason: "HARASSMENT", label: "Harassment or bullying" },
  { reason: "HATE", label: "Hate speech" },
  { reason: "SEXUAL_MISCONDUCT", label: "Sexual content" },
  { reason: "MISINFORMATION", label: "False information" },
  { reason: "IMPERSONATION", label: "Impersonation" },
  { reason: "PRIVACY", label: "Private information" },
  { reason: "OTHER", label: "Something else" },
];

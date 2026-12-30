/**
 * English — the source catalogue. Every other language is a partial copy of
 * this shape; a missing key falls back to the English text.
 * `{name}` placeholders are filled by `t(key, { name })`.
 */
export const en = {
  common: {
    ok: "OK",
    cancel: "Cancel",
    retry: "Try again",
    close: "Close",
    back: "Go back",
    loading: "Loading",
    loadingIndicator: "Loading indicator",
    dismissAlert: "Dismiss alert",
  },
  unavailable: {
    titleFor: "{feature} isn't available here",
    title: "Not available here",
    body: "This feature isn't turned on for the community you're viewing. Switch communities or head back to something that is.",
  },
  tabs: {
    home: "Home",
    discover: "Discover",
    create: "Create",
    inbox: "Inbox",
    profile: "Profile",
  },
  report: {
    titlePost: "Report post",
    titlePoll: "Report poll",
    intro: "Tell our moderators what's wrong. Reports are confidential.",
    send: "Send report",
    sent: "Report sent. Our moderators will review it.",
    duplicate: "You've already reported this.",
    failed: "Your report couldn't be sent. Try again.",
    detailsLabel: "Details",
    detailsPlaceholder: "Add details (optional)",
  },
  feed: {
    caughtUp: "You're all caught up",
    caughtUpBody: "Everything below was already here on your last visit.",
    endOfFeed: "That's everything for now",
    newPostsOne: "1 new post",
    newPostsMany: "{count} new posts",
    newPostsHint: "Shows the newest posts at the top",
    pullToRetry: "{message} Pull to retry.",
    from: "From {name}",
    couldNotClosePoll: "Couldn't close poll",
    couldNotDelete: "Couldn't delete post",
    restored: "It has been restored. Please try again.",
    tryAgain: "Please try again.",
    couldNotUpdateInterest: "Couldn't update your response",
    interested: "Interested",
    interestedIn: "Interested in {title}",
    going: "Going",
    waitlisted: "Waitlisted",
  },
} as const;

/** The catalogue's shape with every leaf widened to string. */
type Widen<T> = { [K in keyof T]: T[K] extends string ? string : Widen<T[K]> };
type DeepPartial<T> = { [K in keyof T]?: T[K] extends string ? string : DeepPartial<T[K]> };

export type Catalogue = Widen<typeof en>;
export type PartialCatalogue = DeepPartial<Catalogue>;

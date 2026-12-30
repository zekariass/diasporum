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
  search: {
    title: "Search",
    placeholder: "Search people, posts, communities",
    all: "All",
    people: "People",
    posts: "Posts",
    communities: "Communities",
    seeAll: "See all",
    seeAllCount: "See all {count}",
    seeAllLabel: "See all {section}",
    hintTitle: "Search {name}",
    hintTitleGeneric: "Search your community",
    hintBody: "Find people by name or what they do, and posts by any word in them, however old.",
    noneTitle: "Nothing found for \"{query}\"",
    noneBody: "Check the spelling, or try fewer or different words.",
    noPeople: "No people match \"{query}\"",
    noPosts: "No posts match \"{query}\"",
    noCommunities: "No communities match \"{query}\"",
    failed: "Couldn't search",
    peopleFailed: "Couldn't search people",
    postsFailed: "Couldn't search posts",
    communitiesFailed: "Couldn't search communities",
    membersClosed: "Member list closed here",
    membersClosedBody: "It opens only in communities that share your origin or residence country.",
    joined: "Joined",
    openCommunity: "Open {name}",
    loading: "Searching",
  },
  restorePurchases: {
    action: "Restore purchases",
    hint: "Looks for a Premium subscription bought with the App Store or Google Play account on this device",
    successTitle: "Your Premium is restored",
    successBody: "Premium is active on your account again.",
    nothingTitle: "Nothing to restore",
    nothingBody: "We didn't find an active Premium subscription for the App Store or Google Play account on this device.",
    pendingTitle: "Almost there",
    pendingBody: "We found your purchase but couldn't finish updating your account. Please try again in a few minutes.",
    errorTitle: "Couldn't restore purchases",
    errorBody: "Something went wrong restoring your purchases. Please try again.",
    unavailable: "The store can't be reached right now. Please try again in a few minutes.",
    notRecognised: "We found your purchase but couldn't match it to a plan. Please contact support.",
  },
} as const;

/** The catalogue's shape with every leaf widened to string. */
type Widen<T> = { [K in keyof T]: T[K] extends string ? string : Widen<T[K]> };
type DeepPartial<T> = { [K in keyof T]?: T[K] extends string ? string : DeepPartial<T[K]> };

export type Catalogue = Widen<typeof en>;
export type PartialCatalogue = DeepPartial<Catalogue>;

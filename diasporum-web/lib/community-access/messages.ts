/** Messages for the codes `CommunityAccessAdminController` returns. Unit-tested directly by Node's test runner. */
import type { MessageTable } from "../console/messages.ts";

export const COMMUNITY_ACCESS_MESSAGES: MessageTable = {
  UNKNOWN_COMMUNITY_MODULE: "That module isn't known to the backend. Reload the page.",
  INVALID_CONFIGURATION_SCOPE: "Choose either a country or a community, not both.",
  COUNTRY_NOT_FOUND: "That country no longer exists.",
  COMMUNITY_NOT_FOUND: "That community no longer exists.",
};

import type { ApiClient } from "@/core/api/api-client";

export type DmPermission =
  | "NONE"
  | "MUTUAL_FOLLOWERS"
  | "COMMUNITY_MEMBERS"
  | "INTERACTED_USERS"
  | "EVERYONE";

export interface ContactPrivacy {
  allowFollowers: boolean;
  allowMessageRequests: boolean;
  dmPermission: DmPermission;
  showPremiumBadge?: boolean;
  /**
   * People I follow can add me to group chats without an invite. Absent on
   * servers without group chats: treat as on (the server default).
   */
  allowGroupAddByFollowing?: boolean;
}

export const DM_PERMISSIONS: readonly { id: DmPermission; label: string; sublabel?: string }[] = [
  { id: "EVERYONE", label: "Everyone" },
  { id: "COMMUNITY_MEMBERS", label: "My communities", sublabel: "Those sharing a country with you both" },
  { id: "MUTUAL_FOLLOWERS", label: "Mutual follows" },
  { id: "INTERACTED_USERS", label: "People I've dealt with" },
  { id: "NONE", label: "Nobody" },
];

const PATH = "/api/v1/me/privacy-settings";

export function createPrivacyApi(client: ApiClient) {
  return {
    get: () => client.get<ContactPrivacy>(PATH, { authenticated: true }),
    update: (changes: Partial<ContactPrivacy>) =>
      client.patch<ContactPrivacy>(PATH, changes, { authenticated: true }),
  };
}

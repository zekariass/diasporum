export type BusinessRole =
  | "OWNER"
  | "ADMINISTRATOR"
  | "EDITOR"
  | "LISTING_MANAGER"
  | "BILLING_MANAGER";

export type BusinessAccountStatus = "ACTIVE" | "SUSPENDED" | "CLOSED";

export interface BusinessAccount {
  id: string;
  accountName: string;
  status: BusinessAccountStatus;
  role: BusinessRole;
  profileCount: number;
  createdAt: string;
}

export interface BusinessCapabilities {
  manageProfiles: boolean;
  manageListings: boolean;
  manageTeam: boolean;
  manageBilling: boolean;
  manageSettings: boolean;
  /** Whether the role may read/reply in the business's message inbox. */
  messaging: boolean;
}

export interface BusinessWorkspace extends BusinessAccount {
  capabilities: BusinessCapabilities;
  /**
   * When true, customers may see which staff member replied (name + role).
   * The business remains the primary conversation identity either way.
   */
  showStaffIdentity: boolean;
}

export type MembershipStatus = "ACTIVE" | "PENDING";

export interface BusinessMember {
  userId: string;
  username: string | null;
  displayName: string | null;
  avatarMediaId: string | null;
  role: BusinessRole;
  membershipStatus: MembershipStatus;
  invitationExpired: boolean;
  invitedByUserId: string | null;
  invitedByName: string | null;
  invitedAt: string;
  invitationExpiresAt: string | null;
  acceptedAt: string | null;
}

export interface BusinessInvitation {
  accountId: string;
  accountName: string;
  role: BusinessRole;
  invitedByUserId: string | null;
  invitedByName: string | null;
  invitedAt: string;
  expiresAt: string | null;
  expired: boolean;
}

export interface BusinessSubscription {
  planKey: string;
  displayName: string;
  status: string;
  currentPeriodStart: string | null;
  currentPeriodEnd: string | null;
  cancelAtPeriodEnd: boolean;
}

export interface BusinessSeats {
  used: number;
  limit: number | null;
}

export interface BusinessEntitlement {
  featureKey: string;
  displayName: string;
  featureKind: string;
  enabled: boolean;
  quantityLimit: number | null;
  resetPeriod: string | null;
}

export interface BusinessOrder {
  id: string;
  status: string;
  currencyCode: string;
  totalAmount: number;
  createdAt: string;
  paidAt: string | null;
}

/** One plan limit; `limit` null means no limit. */
export interface BusinessLimit {
  featureKey: string;
  used: number;
  limit: number | null;
  /** Counted per month rather than in total. */
  monthly: boolean;
}

export interface BusinessBilling {
  limits?: BusinessLimit[];
  subscription: BusinessSubscription | null;
  seats: BusinessSeats;
  entitlements: BusinessEntitlement[];
  orders: BusinessOrder[];
}

/** Workspace dashboard metrics for a reporting window. */
export interface BusinessOverview {
  periodDays: number;
  listingViews: number;
  enquiries: number;
  activeListings: number;
  upcomingEvents: number;
}

export interface BusinessAuditEvent {
  id: string;
  actionKey: string;
  reason: string | null;
  actorUserId: string | null;
  actorName: string | null;
  targetUserId: string | null;
  targetName: string | null;
  createdAt: string;
}

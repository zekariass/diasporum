/**
 * Reusable community-selection + targeting types.
 *
 * `CommunityRef` is the minimal display/identity shape every selector works
 * with — both the taxonomy catalogue (`CommunityView`) and the session access
 * contexts (`CommunityAccessContext`) map onto it, so components never depend
 * on one specific API record.
 *
 * `CommunityTargeting` is the feature-agnostic audience model. Feature
 * adapters in `utils/community-targeting.utils.ts` map it onto the real API
 * contracts (feed `targetMode`/`targetCommunityIds`, event `communityId`,
 * …) — the union is a frontend model, not a wire DTO.
 */

/** Minimal community reference used by all selection components. */
export interface CommunityRef {
  readonly id: string;
  readonly name: string;
  /** `{origin}-diaspora-in-{destination}` slugs encode ISO-2 country codes. */
  readonly slug?: string | null;
  readonly originCountryId?: string | null;
  readonly destinationCountryId?: string | null;
  readonly description?: string | null;
  /** Membership access type when the ref came from the session — "Default"
   *  (primary) or "Extended". Absent for catalogue results. */
  readonly accessType?: "DEFAULT" | "ORIGIN_EXTENDED";
}

/** Where the picker's candidate list comes from.
 *  - "joined": the user's ACTIVE memberships (things they may publish to).
 *  - "catalogue": the public taxonomy catalogue (search/paged — discovery,
 *    admin targeting, anything not restricted to memberships). */
export type CommunityPickerSource = "joined" | "catalogue";

/** Feature-agnostic audience model — see CommunityAudienceSelector. */
export type CommunityTargeting =
  | {
      /** The user's current (active) community only — maps to the feed's
       *  SINGLE_COMMUNITY target mode and to the event's `communityId`. */
      mode: "PRIMARY_COMMUNITY";
      communityId: string;
    }
  | {
      /** An explicit list of additional/specific communities — maps to the
       *  feed's SELECTED_COMMUNITIES target mode (`targetCommunityIds`). */
      mode: "SELECTED_COMMUNITIES";
      communityIds: string[];
    }
  | {
      /** Every community sharing the author's origin country — maps to the
       *  feed's ALL_SAME_ORIGIN mode. The country reference is captured at
       *  publish time (backend snapshots author_origin_country_id). */
      mode: "ALL_SAME_ORIGIN";
      originCountryId: string;
    }
  | {
      /** Every community in the author's current country of residence —
       *  maps to the feed's ALL_SAME_CURRENT_COUNTRY mode. */
      mode: "ALL_SAME_CURRENT_COUNTRY";
      destinationCountryId: string;
    };

export type CommunityTargetingMode = CommunityTargeting["mode"];

/** Per-mode availability for audience options — a mode absent from `modes`
 *  is not rendered at all; a disabled mode renders greyed with `reason`. */
export interface CommunityTargetingModeAvailability {
  readonly enabled: boolean;
  /** Shown under the option when disabled — e.g. an entitlement/upgrade hint. */
  readonly reason?: string;
}

/**
 * Shown right after joining: says what posting there costs and offers the way
 * to that community's feed, which joining alone does not switch to.
 */
import React from "react";

import { ThemedText } from "@/components/themed-text";
import { useSession } from "@/core/session/session-provider";
import { PrimaryButton } from "@/shared/components/primary-button";
import { Sheet } from "@/shared/components/sheet";
import { TextStyles } from "@/shared/theme/text-styles";
import { postingRule } from "../utils/posting-rule";

export function JoinedSheet({
  community,
  onClose,
  onView,
}: {
  community: { id: string; name: string } | null;
  onClose: () => void;
  onView: (communityId: string) => void;
}) {
  const { session } = useSession();
  const isHome = community != null && community.id === session?.access?.defaultCommunityId;
  const shares =
    session?.access?.communities?.find((c) => c.communityId === community?.id)?.sharesCountry !== false;

  return (
    <Sheet
      visible={community != null}
      title={community ? `You joined ${community.name}` : ""}
      onClose={onClose}
    >
      <ThemedText style={TextStyles.body} themeColor="textSecondary">
        {postingRule(isHome, shares)}
      </ThemedText>
      <PrimaryButton label="View its feed" onPress={() => community && onView(community.id)} />
      <PrimaryButton label="Not now" variant="ghost" onPress={onClose} />
    </Sheet>
  );
}

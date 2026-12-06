import React from "react";

import { Avatar, type AvatarProps } from "@/shared/components/social/avatar";
import { useCommunityCode } from "../hooks/use-community-code";

/** A community's icon: its two country codes, e.g. "ETUK". */
export function CommunityAvatar({
  communityId,
  name,
  size,
  shape,
}: {
  communityId: string | null | undefined;
  name: string | null | undefined;
  size?: number;
  shape?: AvatarProps["shape"];
}) {
  const code = useCommunityCode(communityId);
  return <Avatar name={name} userId={communityId ?? undefined} size={size} shape={shape} letters={code} />;
}

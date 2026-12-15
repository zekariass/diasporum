/** Full-screen photos and videos of one dating profile. */
import React, { useCallback, useEffect, useRef } from "react";

import { PhotoViewerModal } from "@/shared/components/photo-viewer-modal";
import type {
  PublicMatchmakingProfile,
  PublicPhoto,
} from "../types/matchmaking-types";

type VisibleMedia = PublicPhoto & { url: string };

export function visibleMedia(profile: PublicMatchmakingProfile): VisibleMedia[] {
  return (profile.photos ?? []).filter((item): item is VisibleMedia =>
    Boolean(item.url),
  );
}

/** The place in the gallery; unlike the url it survives a reload. */
const mediaId = (item: PublicPhoto) => String(item.sortOrder);

export function ProfileMediaViewer({
  profile,
  index,
  reload,
  onClose,
}: {
  profile: PublicMatchmakingProfile;
  /** The item to open at; null keeps the viewer closed. */
  index: number | null;
  /** Media links expire within minutes; this fetches the profile again. */
  reload?: () => Promise<PublicMatchmakingProfile>;
  onClose: () => void;
}) {
  const media = visibleMedia(profile);
  const latest = useRef({ media, reload });
  useEffect(() => {
    latest.current = { media, reload };
  });

  const refresh = useCallback(async (id: string) => {
    const fresh = await latest.current.reload?.();
    const url = fresh && visibleMedia(fresh).find((m) => mediaId(m) === id)?.url;
    if (!url) throw new Error("MEDIA_UNAVAILABLE");
    return url;
  }, []);
  // A loaded photo is cached, but a video streams, so it needs a live link.
  const resolve = useCallback(
    async (id: string) => {
      const item = latest.current.media.find((m) => mediaId(m) === id);
      if (!item) throw new Error("MEDIA_UNAVAILABLE");
      return item.kind === "VIDEO" && latest.current.reload
        ? refresh(id).catch(() => item.url)
        : item.url;
    },
    [refresh],
  );

  return (
    <PhotoViewerModal
      visible={index !== null}
      mediaIds={media.map(mediaId)}
      isVideo={(id) =>
        media.some((item) => mediaId(item) === id && item.kind === "VIDEO")
      }
      resolve={resolve}
      refresh={refresh}
      initialIndex={index ?? 0}
      onClose={onClose}
    />
  );
}

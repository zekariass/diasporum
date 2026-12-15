import { useState } from "react";
import type {
  MatchmakingPhotoList,
  MatchmakingProfile,
  MatchmakingReferenceData,
} from "../types/matchmaking-types";

/** The member's own photos and videos while a form is open. */
export function useProfileGallery(
  profile: MatchmakingProfile | null,
  references: MatchmakingReferenceData,
) {
  const [gallery, setGallery] = useState<MatchmakingPhotoList>({
    photos: profile?.photos ?? [],
    maxPhotos: profile?.maxProfilePhotos ?? references.maxProfilePhotos ?? 6,
    // The photo manager loads the real video limits when it opens.
    maxVideos: 0,
    maxVideoDurationMs: 0,
    photosPublic: profile?.photosPublic ?? false,
  });
  return {
    gallery,
    setGallery,
    /** A video alone cannot stand in for the main picture. */
    hasPhoto: gallery.photos.some((item) => item.kind === "PHOTO"),
  };
}

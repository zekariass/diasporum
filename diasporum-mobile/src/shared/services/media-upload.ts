import { File } from "expo-file-system";
import { fetch as expoFetch } from "expo/fetch";

import type { ApiClient } from "@/core/api/api-client";

export interface MediaUploadSelection {
  uri: string;
  mimeType: string;
  fileName?: string;
  /** Declared audio duration — validated server-side for FEED_AUDIO. */
  durationMs?: number;
}

/** Uploads one selected file through Media's initiate, direct PUT, and READY lifecycle. */
export async function uploadMedia(
  client: ApiClient,
  selection: MediaUploadSelection,
  purpose: string,
): Promise<string> {
  // expo/fetch + File stream the bytes natively — RN fetch's blob() routes
  // through base64 and fails on multi-MB videos with a network error.
  const file = new File(selection.uri);
  const init = await client.post<{ assetId: string; uploadUrl: string }>(
    "/api/v1/media/uploads",
    {
      purpose,
      mimeType: selection.mimeType,
      declaredSizeBytes: file.size ?? undefined,
      durationMs: selection.durationMs,
    },
    { authenticated: true },
  );
  try {
    const upload = await expoFetch(init.uploadUrl, {
      method: "PUT",
      body: file as unknown as BodyInit,
      headers: { "Content-Type": selection.mimeType },
    });
    if (!upload.ok) throw new Error(`File upload failed (${upload.status}).`);
    await client.post(
      `/api/v1/media/uploads/${init.assetId}/complete`,
      { declaredSizeBytes: file.size ?? undefined, durationMs: selection.durationMs },
      { authenticated: true },
    );
    return init.assetId;
  } catch (error) {
    void client
      .delete(`/api/v1/media/${init.assetId}`, { authenticated: true })
      .catch(() => {});
    throw error;
  }
}

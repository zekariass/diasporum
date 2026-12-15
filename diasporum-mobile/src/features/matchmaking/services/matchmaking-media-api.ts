import { File } from 'expo-file-system';
import { fetch as streamingFetch } from 'expo/fetch';
import * as ImagePicker from 'expo-image-picker';
import type { ApiClient } from '@/core/api/api-client';

export interface UploadedMatchmakingPhoto {
  assetId: string;
  localUri: string;
}

const ACCEPTED_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const ACCEPTED_VIDEO_TYPES = ['video/mp4', 'video/quicktime'];
/** The shared media pipeline's limit for one upload. */
const MAX_VIDEO_BYTES = 25 * 1024 * 1024;

interface PreparedUpload {
  purpose: 'MATCHMAKING_PROFILE_PHOTO' | 'MATCHMAKING_PROFILE_VIDEO';
  mimeType: string;
  size: number;
  durationMs?: number;
  localUri: string;
  send: (uploadUrl: string) => Promise<{ ok: boolean }>;
}

/**
 * Multi-select variant for the gallery. Picks up to `limit` images and
 * uploads them sequentially through the shared media pipeline; a single bad
 * asset does not discard the rest of the selection, but when every selected
 * asset fails the last error is thrown so the failure is visible.
 */
export async function pickAndUploadMatchmakingPhotos(
  client: ApiClient,
  limit: number,
): Promise<UploadedMatchmakingPhoto[]> {
  if (limit <= 0) return [];
  const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (!permission.granted) throw new Error('Photo library access is required to choose profile photos.');
  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ['images'], allowsMultipleSelection: true,
    selectionLimit: limit, quality: 0.85,
  });
  if (result.canceled || !result.assets?.length) return [];
  const uploaded: UploadedMatchmakingPhoto[] = [];
  let lastError: unknown = null;
  for (const asset of result.assets.slice(0, limit)) {
    try {
      uploaded.push(await upload(client, await preparePhoto(asset)));
    } catch (error) {
      // One bad asset must not discard the rest of the selection.
      lastError = error;
    }
  }
  if (!uploaded.length && lastError) throw lastError;
  return uploaded;
}

/** Picks and uploads one short video; null when the picker was cancelled. */
export async function pickAndUploadMatchmakingVideo(
  client: ApiClient,
  maxDurationMs: number,
): Promise<UploadedMatchmakingPhoto | null> {
  const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (!permission.granted) throw new Error('Photo library access is required to choose a profile video.');
  const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['videos'], quality: 1 });
  const asset = result.canceled ? undefined : result.assets?.[0];
  if (!asset) return null;

  const mimeType = asset.mimeType ?? 'video/mp4';
  if (!ACCEPTED_VIDEO_TYPES.includes(mimeType)) throw new Error('Choose an MP4 or MOV video.');
  const durationMs = asset.duration != null ? Math.round(asset.duration) : 0;
  if (!durationMs) throw new Error('The length of that video could not be read. Choose another one.');
  if (durationMs > maxDurationMs) {
    throw new Error(`Choose a video of ${Math.round(maxDurationMs / 1000)} seconds or less.`);
  }
  const file = new File(asset.uri);
  const size = asset.fileSize ?? file.size;
  if (!size) throw new Error('The selected video is empty.');
  if (size > MAX_VIDEO_BYTES) throw new Error('That video is too large. The limit is 25 MB.');

  return upload(client, {
    purpose: 'MATCHMAKING_PROFILE_VIDEO', mimeType, size, durationMs, localUri: asset.uri,
    // expo/fetch streams the file; RN's Response.blob() goes through base64
    // and fails on videos of several megabytes.
    send: (uploadUrl) => streamingFetch(uploadUrl, {
      method: 'PUT',
      headers: { 'Content-Type': mimeType },
      body: file as unknown as BodyInit,
    }),
  });
}

async function preparePhoto(asset: ImagePicker.ImagePickerAsset): Promise<PreparedUpload> {
  const mimeType = asset.mimeType ?? 'image/jpeg';
  if (!ACCEPTED_MIME_TYPES.includes(mimeType)) {
    throw new Error('Choose a JPEG, PNG, or WebP image.');
  }
  const response = await fetch(asset.uri);
  if (!response.ok) throw new Error('Could not read the selected photo.');
  const file = await response.blob();
  const size = file.size || asset.fileSize;
  if (!size) throw new Error('The selected photo is empty.');
  return {
    purpose: 'MATCHMAKING_PROFILE_PHOTO', mimeType, size, localUri: asset.uri,
    send: (uploadUrl) => fetch(uploadUrl, {
      method: 'PUT',
      headers: { 'Content-Type': mimeType },
      body: file,
    }),
  };
}

/** Uploads through the shared Media/R2 lifecycle; only READY assets are attached. */
async function upload(client: ApiClient, item: PreparedUpload): Promise<UploadedMatchmakingPhoto> {
  const noun = item.purpose === 'MATCHMAKING_PROFILE_VIDEO' ? 'video' : 'photo';
  const init = await client.post<{ assetId: string; uploadUrl: string }>(
    '/api/v1/media/uploads',
    {
      purpose: item.purpose,
      mimeType: item.mimeType,
      declaredSizeBytes: item.size,
      ...(item.durationMs ? { durationMs: item.durationMs } : {}),
    },
    { authenticated: true },
  );
  try {
    const sent = await item.send(init.uploadUrl);
    if (!sent.ok) throw new Error(`The ${noun} upload failed. Try again.`);
    const completed = await client.post<{ status: string }>(
      `/api/v1/media/uploads/${init.assetId}/complete`,
      {
        declaredSizeBytes: item.size,
        ...(item.durationMs ? { durationMs: item.durationMs } : {}),
      },
      { authenticated: true },
    );
    if (completed.status !== 'READY') throw new Error(`The ${noun} is not ready yet. Try again shortly.`);
    return { assetId: init.assetId, localUri: item.localUri };
  } catch (error) {
    await client.delete(`/api/v1/media/uploads/${init.assetId}`, { authenticated: true }).catch(() => {});
    throw error;
  }
}

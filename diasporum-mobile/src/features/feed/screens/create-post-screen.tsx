/**
 * CreatePostScreen — X/Threads-style composer.
 * Route: /(app)/posts/create
 * Supports GENERAL, POLL, COMMUNITY_HELP (REQUEST/OFFER).
 * ANNOUNCEMENT shown only for MODERATOR/ADMIN roles.
 */

import React, { useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import { router, useLocalSearchParams } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import * as DocumentPicker from "expo-document-picker";
import { Image } from "expo-image";
import * as ImagePicker from "expo-image-picker";
import * as Crypto from "expo-crypto";
import { File } from "expo-file-system";
import { fetch as expoFetch } from "expo/fetch";

import { safeBack } from "@/core/navigation/safe-back";

import { ThemedText } from "@/components/themed-text";
import { ThemedView } from "@/components/themed-view";
import { useSession } from "@/core/session/session-provider";
import { createFeedApi } from "../services/feed-api";
import { useThemedStyles } from '@/hooks/use-themed-styles';
import { type ThemeTokens } from '@/constants/theme';
import { Spacing, BorderRadius } from "@/shared/theme/spacing";
import { useTheme } from "@/hooks/use-theme";
import { ApiError } from "@/core/api/api-error";
import { ChoiceChip } from "@/shared/components/social/choice-chip";
import { PremiumRequiredSheet } from "../components/premium-required-sheet";
import { PostToList, type PostTarget } from "../components/post-to-list";
import { useLacksPremium } from "../components/premium-posting-banner";
import { useMonthlyPremiumPrice } from "../hooks/use-monthly-premium-price";
import { useCommunityOverviews } from "@/features/communities/hooks/use-community-overviews";
import { Avatar } from "@/shared/components/social/avatar";
import { CATEGORY_ICON, categoryAccent } from "@/shared/components/social/category-badge";
import { TextStyles } from "@/shared/theme/text-styles";
import { FormattingToolbar, continueList } from "../components/formatting-toolbar";
import type {
  CategoryView,
  CreatePostRequest,
  TagView,
  TargetMode,
} from "../types/feed-types";
import { friendlyTargetModeMessage } from "../utils/target-mode-errors";
import {
  createPollRequest,
  emptyPollFormValue,
  PollForm,
  validatePollForm,
} from "../components/poll-form";
import {
  VoiceRecorder,
  type RecordedVoice,
} from "../components/voice-recorder";
import { MAX_TAGS, normalizeTag } from "../utils/hashtags";
import { confirmCommunityAction } from "@/core/session/community-actions";

type ComposerMode = "general" | "poll" | "announcement";
type AttachmentKind = "image" | "video" | "document" | "audio";


interface ComposerAttachment {
  id: string;
  kind: AttachmentKind;
  uri: string;
  name: string;
  mimeType: string;
  size?: number;
  durationMs?: number;
}

interface PendingPublication {
  fingerprint: string;
  request: CreatePostRequest;
}

const MAX_ATTACHMENTS = 10;
const MAX_ATTACHMENT_BYTES = 25 * 1024 * 1024;
const MAX_AUDIO_MS = 300_000;
const IMAGE_MIME_TYPES = ["image/jpeg", "image/png", "image/webp"];
const VIDEO_MIME_TYPES = ["video/mp4", "video/quicktime"];
const AUDIO_MIME_TYPES = [
  "audio/mpeg",
  "audio/mp4",
  "audio/x-m4a",
  "audio/aac",
  "audio/wav",
  "audio/x-wav",
  "audio/webm",
  "audio/ogg",
];
const DOCUMENT_MIME_TYPES = [
  "application/pdf",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.ms-excel",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.ms-powerpoint",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  "text/plain",
];
const EXTENSION_MIME_TYPES: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  mp4: "video/mp4",
  mov: "video/quicktime",
  pdf: "application/pdf",
  doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xls: "application/vnd.ms-excel",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ppt: "application/vnd.ms-powerpoint",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  txt: "text/plain",
  mp3: "audio/mpeg",
  m4a: "audio/mp4",
  aac: "audio/aac",
  wav: "audio/wav",
  webm: "audio/webm",
  ogg: "audio/ogg",
};

type BroadcastMode = Extract<TargetMode, "ALL_SAME_ORIGIN" | "ALL_SAME_CURRENT_COUNTRY">;

const BROADCAST_OPTIONS: { value: BroadcastMode; label: string; icon: "globe-outline" | "location-outline" }[] = [
  { value: "ALL_SAME_ORIGIN", label: "Everyone from my origin", icon: "globe-outline" },
  { value: "ALL_SAME_CURRENT_COUNTRY", label: "Everyone in my country", icon: "location-outline" },
];

const BODY_LIMIT = 4000;

function mimeTypeFor(name: string | null | undefined, fallback: string) {
  const extension = name?.split(".").pop()?.toLowerCase();
  return extension ? (EXTENSION_MIME_TYPES[extension] ?? fallback) : fallback;
}

function formatDuration(ms: number) {
  const s = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

function formatFileSize(size?: number) {
  if (size === undefined) return null;
  if (size < 1024 * 1024) return `${Math.max(1, Math.round(size / 1024))} KB`;
  return `${(size / 1024 / 1024).toFixed(1)} MB`;
}

export default function CreatePostScreen() {
  const styles = useThemedStyles(createStyles);
  const theme = useTheme();
  const params = useLocalSearchParams<{ mode?: string; categoryCode?: string }>();

  const { apiClient, session } = useSession();
  const feedApi = React.useMemo(() => createFeedApi(apiClient), [apiClient]);

  // v10.17: categoryCode drives the composer. Legacy ?mode=help / ?mode=poll
  // links map onto the canonical HELP / POLL categories.
  const requestedCategoryCode = (
    params.categoryCode ??
    (params.mode === "help" ? "HELP" : params.mode === "poll" ? "POLL" : undefined)
  )?.toUpperCase();
  const [mode, setMode] = useState<ComposerMode>(
    requestedCategoryCode === "POLL" ? "poll" : "general",
  );
  const [body, setBody] = useState("");
  const [bodySel, setBodySel] = useState({ start: 0, end: 0 });
  const [poll, setPoll] = useState(emptyPollFormValue);
  const [categories, setCategories] = useState<CategoryView[]>([]);
  const [categoriesLoading, setCategoriesLoading] = useState(false);
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [tags, setTags] = useState<string[]>([]);
  const [tagInput, setTagInput] = useState("");
  const [tagSuggestions, setTagSuggestions] = useState<TagView[]>([]);
  const [recording, setRecording] = useState(false);
  const [attachments, setAttachments] = useState<ComposerAttachment[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // null = just the community being browsed.
  const [selected, setSelected] = useState<string[] | null>(null);
  const [broadcast, setBroadcast] = useState<BroadcastMode | null>(null);
  const [moreOpen, setMoreOpen] = useState(false);
  const scrollRef = React.useRef<React.ComponentRef<typeof ScrollView>>(null);
  const postToY = React.useRef(0);
  const [ctaLabel, setCtaLabel] = useState("");
  const [ctaUrl, setCtaUrl] = useState("");
  const pendingPublication = React.useRef<PendingPublication | null>(null);

  const activeId = session?.activeCommunityId ?? "";
  const defaultId = session?.access?.defaultCommunityId ?? null;
  const chosen = React.useMemo(
    () => selected ?? (activeId ? [activeId] : []),
    [selected, activeId],
  );
  // The post's home community: the default one when it is among the choices.
  const communityId = broadcast
    ? activeId
    : defaultId && chosen.includes(defaultId)
      ? defaultId
      : (chosen[0] ?? activeId);
  const targetMode: TargetMode =
    broadcast ?? (chosen.length > 1 ? "SELECTED_COMMUNITIES" : "SINGLE_COMMUNITY");
  const targetCommunityIds = React.useMemo(
    () => (targetMode === "SELECTED_COMMUNITIES" ? chosen.filter((id) => id !== communityId) : []),
    [targetMode, chosen, communityId],
  );
  const supportsAttachments = mode !== "poll";
  const canAnnounce = session?.memberships.some(
    (m) =>
      m.communityId === communityId &&
      (m.role === "MODERATOR" || m.role === "ADMIN"),
  );

  // Communities the author can target — their own ACTIVE memberships,
  // enriched with name/country from session.access (zero extra network calls).
  const memberCommunityIds = React.useMemo(
    () =>
      new Set(
        (session?.memberships ?? [])
          .filter((m) => m.status === "ACTIVE")
          .map((m) => m.communityId),
      ),
    [session?.memberships],
  );
  const targetableCommunities = React.useMemo(
    () =>
      (session?.access?.communities ?? []).filter((c) =>
        memberCommunityIds.has(c.communityId),
      ),
    [session?.access, memberCommunityIds],
  );
  const activeCommunityContext = session?.access?.communities.find(
    (c) => c.communityId === communityId,
  );
  const { byId: overviews } = useCommunityOverviews(targetableCommunities.map((c) => c.communityId));
  const targets: PostTarget[] = targetableCommunities
    .map((c) => ({
      id: c.communityId,
      name: c.communityName,
      isDefault: c.communityId === defaultId,
      memberCount: overviews.get(c.communityId)?.memberCount,
    }))
    .sort((a, b) => Number(b.isDefault) - Number(a.isDefault));
  const needsPremiumFor = (ids: string[]) => defaultId != null && ids.some((id) => id !== defaultId);
  const usesPremium = broadcast != null || needsPremiumFor(chosen);
  const lacksPremium = useLacksPremium(targets.some((t) => !t.isDefault));
  const [premiumSheet, setPremiumSheet] = useState(false);
  const monthlyPrice = useMonthlyPremiumPrice(premiumSheet);
  const defaultName = targets.find((t) => t.isDefault)?.name ?? activeCommunityContext?.communityName;

  function toggleTarget(id: string) {
    setError(null);
    setBroadcast(null);
    const has = chosen.includes(id);
    // A poll lives in one community; a post needs at least one.
    const next = mode === "poll" ? [id] : has ? chosen.filter((c) => c !== id) : [...chosen, id];
    if (next.length === 0) return;
    setSelected(next);
    if (!has && lacksPremium && needsPremiumFor([id])) setPremiumSheet(true);
  }

  function toggleBroadcast(value: BroadcastMode) {
    const next = broadcast === value ? null : value;
    setBroadcast(next);
    if (next && lacksPremium) setPremiumSheet(true);
  }
  const broadcastHint =
    targetMode === "ALL_SAME_ORIGIN"
      ? `Posts to every community you've joined that shares your origin country${
          activeCommunityContext
            ? ` (${targetableCommunities.filter((c) => c.originCountryId === activeCommunityContext.originCountryId).length} of yours)`
            : ""
        }.`
      : targetMode === "ALL_SAME_CURRENT_COUNTRY"
        ? `Posts to every community you've joined in your current country${
            activeCommunityContext
              ? ` (${targetableCommunities.filter((c) => c.destinationCountryId === activeCommunityContext.destinationCountryId).length} of yours)`
              : ""
          }.`
        : null;

  // Categories are required for every post — v10.17 canonical set, FEED module.
  const categoryModule = "FEED";
  React.useEffect(() => {
    if (!communityId) return;
    let cancelled = false;
    async function loadCategories() {
      setCategories([]);
      setCategoriesLoading(true);
      try {
        const community = await feedApi.communityDetail(communityId);
        if (!community.destinationCountryId) {
          throw new Error("Missing destination country");
        }
        const response = await feedApi.feedCategories(
          community.destinationCountryId,
          categoryModule,
        );
        if (!cancelled) {
          const active = response.items.filter((category) => category.active);
          setCategories(active);
          // Default to the first category (ordered by admin-curated
          // sort_order server-side); re-pick when the current selection
          // isn't in the freshly loaded module/community list.
          setCategoryId((current) => {
            if (current && active.some((c) => c.id === current)) return current;
            const requested = requestedCategoryCode
              ? active.find((c) => c.categoryCode === requestedCategoryCode)
              : undefined;
            return requested?.id ?? active[0]?.id ?? null;
          });
          // Polls carry their own category field — same preselection logic.
          setPoll((current) => {
            if (current.categoryId && active.some((c) => c.id === current.categoryId))
              return current;
            const requested = requestedCategoryCode
              ? active.find((c) => c.categoryCode === requestedCategoryCode)
              : undefined;
            return { ...current, categoryId: requested?.id ?? active[0]?.id ?? "" };
          });
        }
      } catch {
        if (!cancelled) setError("Failed to load post categories.");
      } finally {
        if (!cancelled) setCategoriesLoading(false);
      }
    }
    void loadCategories();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- requestedCategoryCode is fixed at mount
  }, [communityId, feedApi, categoryModule]);

  // Debounced hashtag suggestions while typing in the tag field.
  React.useEffect(() => {
    const t = setTimeout(() => {
      const q = normalizeTag(tagInput);
      if (!q) {
        setTagSuggestions([]);
        return;
      }
      feedApi
        .suggestTags(q)
        .then(setTagSuggestions)
        .catch(() => setTagSuggestions([]));
    }, 250);
    return () => clearTimeout(t);
  }, [tagInput, feedApi]);

  // tags hold the author's display form (e.g. "StudentLife"); the normalized
  // key is derived per entry for dedupe/validation. The backend preserves the
  // submitted display casing in feed_tags.display_name.
  const draftTagKey = normalizeTag(tagInput);
  const tagDuplicate =
    draftTagKey !== null && tags.some((t) => normalizeTag(t) === draftTagKey);
  const tagCanAdd =
    draftTagKey !== null && !tagDuplicate && tags.length < MAX_TAGS;

  function addTag(raw: string) {
    const key = normalizeTag(raw);
    if (!key) return;
    if (tags.some((t) => normalizeTag(t) === key)) {
      setTagInput("");
      return;
    }
    if (tags.length >= MAX_TAGS) {
      setError(`You can add up to ${MAX_TAGS} hashtags.`);
      return;
    }
    const display = raw.trim().replace(/^#+/, "").trim();
    setTags((current) => [...current, display || key]);
    setTagInput("");
    setTagSuggestions([]);
    setError(null);
  }

  function addAttachments(incoming: ComposerAttachment[]) {
    const allowedTypes = (kind: AttachmentKind) =>
      kind === "image"
        ? IMAGE_MIME_TYPES
        : kind === "video"
          ? VIDEO_MIME_TYPES
          : kind === "audio"
            ? AUDIO_MIME_TYPES
            : DOCUMENT_MIME_TYPES;
    const invalid = incoming.find(
      (a) => !allowedTypes(a.kind).includes(a.mimeType),
    );
    if (invalid) {
      setError(`${invalid.name} has an unsupported file type.`);
      return;
    }
    const oversized = incoming.find(
      (a) => a.size !== undefined && a.size > MAX_ATTACHMENT_BYTES,
    );
    if (oversized) {
      setError(`${oversized.name} exceeds the 25 MB limit.`);
      return;
    }
    const remaining = MAX_ATTACHMENTS - attachments.length;
    if (remaining === 0) {
      setError(`You can add up to ${MAX_ATTACHMENTS} attachments.`);
      return;
    }
    setAttachments((current) => [...current, ...incoming.slice(0, remaining)]);
    setError(
      incoming.length > remaining
        ? `Only the first ${remaining} attachment${remaining === 1 ? " was" : "s were"} added.`
        : null,
    );
  }

  async function pickMedia(kind: "image" | "video") {
    try {
      const permission =
        await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permission.granted) {
        setError("Media library access is required to select an attachment.");
        return;
      }
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: kind === "image" ? ["images"] : ["videos"],
        preferredAssetRepresentationMode:
          ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Compatible,
        allowsMultipleSelection: true,
        selectionLimit: MAX_ATTACHMENTS - attachments.length,
        allowsEditing: false,
        quality: 1,
      });
      if (result.canceled) return;
      const now = Date.now();
      addAttachments(
        result.assets.map((asset, index) => {
          const name = asset.fileName ?? `${kind}-${now + index}`;
          return {
            id: `${now}-${index}-${asset.uri}`,
            kind,
            uri: asset.uri,
            name,
            mimeType: (
              asset.mimeType ??
              mimeTypeFor(name, kind === "image" ? "image/jpeg" : "video/mp4")
            ).toLowerCase(),
            size: asset.fileSize,
          };
        }),
      );
    } catch {
      setError("Unable to open the media picker. Please try again.");
    }
  }

  async function pickDocument() {
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: DOCUMENT_MIME_TYPES,
        multiple: true,
        copyToCacheDirectory: true,
      });
      if (result.canceled) return;
      const now = Date.now();
      addAttachments(
        result.assets.map((asset, index) => ({
          id: `${now}-${index}-${asset.uri}`,
          kind: "document",
          uri: asset.uri,
          name: asset.name,
          mimeType: (
            asset.mimeType ?? mimeTypeFor(asset.name, "application/pdf")
          ).toLowerCase(),
          size: asset.size,
        })),
      );
    } catch {
      setError("Unable to open the document picker. Please try again.");
    }
  }

  async function pickAudio() {
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: AUDIO_MIME_TYPES,
        multiple: false,
        copyToCacheDirectory: true,
      });
      if (result.canceled) return;
      const now = Date.now();
      addAttachments(
        result.assets.map((asset, index) => ({
          id: `${now}-${index}-${asset.uri}`,
          kind: "audio" as const,
          uri: asset.uri,
          name: asset.name,
          mimeType: (
            asset.mimeType ?? mimeTypeFor(asset.name, "audio/mpeg")
          ).toLowerCase(),
          size: asset.size,
        })),
      );
    } catch {
      setError("Unable to open the file picker. Please try again.");
    }
  }

  function attachRecording(file: RecordedVoice) {
    setRecording(false);
    if (file.durationMs > MAX_AUDIO_MS) {
      setError("Voice messages are limited to 5 minutes.");
      return;
    }
    addAttachments([
      {
        id: `voice-${Date.now()}`,
        kind: "audio",
        uri: file.uri,
        name: file.name,
        mimeType: file.mimeType,
        durationMs: file.durationMs,
      },
    ]);
  }

  async function uploadAttachment(
    attachment: ComposerAttachment,
  ): Promise<string> {
    // expo/fetch + File stream the bytes natively — RN fetch's blob() routes
    // through base64 and fails on multi-MB videos with a network error.
    const file = new File(attachment.uri);
    const sizeBytes =
      attachment.size != null ? Math.round(attachment.size) : file.size;
    if (sizeBytes != null && sizeBytes > MAX_ATTACHMENT_BYTES) {
      throw new Error(`${attachment.name} exceeds the 25 MB limit.`);
    }
    const purpose =
      attachment.kind === "image"
        ? "FEED_IMAGE"
        : attachment.kind === "video"
          ? "FEED_VIDEO"
          : attachment.kind === "audio"
            ? "FEED_AUDIO"
            : "DOCUMENT";
    const init = await apiClient.post<{ assetId: string; uploadUrl: string }>(
      "/api/v1/media/uploads",
      {
        purpose,
        mimeType: attachment.mimeType,
        declaredSizeBytes: sizeBytes ?? undefined,
        durationMs: attachment.durationMs,
      },
      { authenticated: true },
    );
    try {
      const uploadResponse = await expoFetch(init.uploadUrl, {
        method: "PUT",
        body: file as unknown as BodyInit,
        headers: { "Content-Type": attachment.mimeType },
      });
      if (!uploadResponse.ok)
        throw new Error(`Attachment upload failed (${uploadResponse.status}).`);
      await apiClient.post(
        `/api/v1/media/uploads/${init.assetId}/complete`,
        { declaredSizeBytes: sizeBytes ?? undefined, durationMs: attachment.durationMs },
        { authenticated: true },
      );
      return init.assetId;
    } catch (uploadError) {
      apiClient
        .delete(`/api/v1/media/${init.assetId}`, { authenticated: true })
        .catch(() => {});
      throw uploadError;
    }
  }

  function validateTargetingAndCta(): string | null {
    if (!broadcast && chosen.length === 0) {
      return "Choose at least one community to post to.";
    }
    const ctaLabelTrim = ctaLabel.trim();
    const ctaUrlTrim = ctaUrl.trim();
    if ((ctaLabelTrim && !ctaUrlTrim) || (!ctaLabelTrim && ctaUrlTrim)) {
      return "Add both a button label and a link, or leave both blank.";
    }
    if (ctaLabelTrim.length > 60) {
      return "Button label must be 60 characters or fewer.";
    }
    if (ctaUrlTrim && !/^https?:\/\//i.test(ctaUrlTrim)) {
      return "Button link must start with http:// or https://.";
    }
    return null;
  }

  function validate(): string | null {
    if (!communityId) return "No active community.";
    if (mode === "poll") {
      return validatePollForm(poll);
    }
    if (!categoryId) return "Choose a category for your post.";
    if (!body.trim() && attachments.length === 0)
      return "Write something first.";
    return validateTargetingAndCta();
  }

  const canPost =
    !submitting &&
    (mode === "poll"
      ? !!poll.question.trim() && !!poll.categoryId
      : !!categoryId && !!body.trim());

  function publicationFingerprint() {
    return JSON.stringify({
      communityId,
      mode,
      categoryId,
      body: body.trim(),
      tags,
      targetMode,
      targetCommunityIds: [...targetCommunityIds].sort(),
      ctaLabel: ctaLabel.trim(),
      ctaUrl: ctaUrl.trim(),
      attachments: attachments.map((a) => [
        a.id,
        a.uri,
        a.name,
        a.mimeType,
        a.size,
        a.durationMs,
      ]),
    });
  }

  async function handleSubmit() {
    const err = validate();
    if (err) {
      setError(err);
      return;
    }
    setSubmitting(true);
    setError(null);
    const fingerprint = publicationFingerprint();
    const retrying = pendingPublication.current?.fingerprint === fingerprint;
    if (!retrying) pendingPublication.current = null;
    try {
      const actionKey =
        mode === "general" ? ("EXTENDED_FEED_POST_PUBLISH" as const) : null;
      // The allowance preview describes the browsed community only.
      if (actionKey && !retrying && communityId === activeId) {
        const confirmed = await confirmCommunityAction(
          apiClient,
          session?.access,
          {
            actionKey,
            title: "Publish post?",
            confirmLabel: "Publish",
          },
        );
        if (!confirmed) return;
      }
      if (mode === "poll") {
        await feedApi.createPoll(createPollRequest(poll, communityId));
      } else {
        let request: CreatePostRequest;
        const pending = retrying ? pendingPublication.current : null;
        if (pending) {
          request = pending.request;
        } else {
          const mediaIds: string[] = [];
          try {
            for (const [index, attachment] of attachments.entries()) {
              setUploadProgress(
                `Uploading ${index + 1} of ${attachments.length}…`,
              );
              mediaIds.push(await uploadAttachment(attachment));
            }
          } catch (uploadError) {
            mediaIds.forEach((id) => {
              apiClient
                .delete(`/api/v1/media/${id}`, { authenticated: true })
                .catch(() => {});
            });
            throw uploadError;
          }
          const ctaLabelTrim = ctaLabel.trim();
          const ctaUrlTrim = ctaUrl.trim();
          const targetingFields = {
            targetMode,
            targetCommunityIds:
              targetMode === "SELECTED_COMMUNITIES"
                ? targetCommunityIds
                : undefined,
            ctaLabel: ctaLabelTrim || undefined,
            ctaUrl: ctaUrlTrim || undefined,
          };
          request = {
            communityId,
            postType: mode === "announcement" ? "ANNOUNCEMENT" : "GENERAL",
            body: body.trim(),
            categoryId: categoryId ?? undefined,
            mediaIds: mediaIds.length > 0 ? mediaIds : undefined,
            tags: tags.length > 0 ? tags : undefined,
            idempotencyKey: Crypto.randomUUID(),
            ...targetingFields,
          };
          pendingPublication.current = { fingerprint, request };
        }
        setUploadProgress(null);
        try {
          await feedApi.createPost(request);
          pendingPublication.current = null;
        } catch (postError) {
          // Retain the exact request after an ambiguous failure. A definite 4xx
          // starts a fresh attempt and can safely clean up the uploaded assets.
          if (
            ApiError.isApiError(postError) &&
            postError.httpStatus !== undefined &&
            postError.httpStatus >= 400 &&
            postError.httpStatus < 500
          ) {
            request.mediaIds?.forEach((id) => {
              apiClient
                .delete(`/api/v1/media/${id}`, { authenticated: true })
                .catch(() => {});
            });
            pendingPublication.current = null;
          }
          throw postError;
        }
      }
      safeBack();
    } catch (e) {
      if (
        ApiError.isApiError(e) &&
        ["PREMIUM_REQUIRED", "ENTITLEMENT_NOT_CONFIGURED", "ENTITLEMENT_QUOTA_EXCEEDED"].includes(
          e.backendCode ?? e.message,
        )
      ) {
        setPremiumSheet(true);
      }
      setError(
        friendlyTargetModeMessage(e) ??
          (ApiError.isApiError(e)
            ? e.userMessage
            : e instanceof Error && e.message.includes("25 MB")
              ? e.message
              : attachments.length > 0
                ? "Failed to upload attachments or publish the post."
                : "Failed to post."),
      );
    } finally {
      setSubmitting(false);
      setUploadProgress(null);
    }
  }

  return (
    <ThemedView style={styles.root}>
      <StatusBar style="auto" />
      <SafeAreaView style={styles.safeArea}>
        <View style={[styles.navBar, { borderBottomColor: theme.divider }]}>
          <Pressable onPress={() => safeBack()} hitSlop={8} accessibilityRole="button" accessibilityLabel="Cancel" style={styles.navSide}>
            <ThemedText style={TextStyles.body}>Cancel</ThemedText>
          </Pressable>
          <ThemedText style={[TextStyles.headline, styles.navTitle]}>New post</ThemedText>
          <View style={[styles.navSide, styles.navEnd]}>
            <Pressable
              onPress={handleSubmit}
              accessibilityRole="button"
              accessibilityLabel={mode === "poll" ? "Publish poll" : "Publish post"}
              disabled={!canPost}
              accessibilityState={{ disabled: !canPost, busy: submitting }}
              style={[styles.postBtn, { backgroundColor: canPost ? theme.brand : theme.brandSubtle }]}
            >
              {submitting ? (
                <ActivityIndicator size="small" color={theme.textOnBrand} />
              ) : (
                <ThemedText style={[TextStyles.labelSmall, { color: canPost ? theme.textOnBrand : theme.brand }]}>
                  Post
                </ThemedText>
              )}
            </Pressable>
          </View>
        </View>

        <KeyboardAvoidingView
          style={styles.flex}
          behavior={Platform.OS === "ios" ? "padding" : "height"}
        >
          <ScrollView
            ref={scrollRef}
            contentContainerStyle={styles.scroll}
            keyboardShouldPersistTaps="handled"
          >
            {/* Author row: who is posting, and where to */}
            <View style={styles.authorRow}>
              <Avatar name={session?.profile?.displayName ?? "You"} mediaId={session?.profile?.avatarMediaId} size={40} />
              <View style={styles.authorCopy}>
                <ThemedText style={TextStyles.name}>{session?.profile?.displayName ?? "You"}</ThemedText>
                {targets.length > 0 ? (
                  <Pressable
                    onPress={() => scrollRef.current?.scrollTo({ y: postToY.current, animated: true })}
                    accessibilityRole="button"
                    accessibilityLabel="Choose where to post"
                    style={[styles.audience, { borderColor: theme.border }]}
                  >
                    <Ionicons name="people-outline" size={14} color={theme.text} />
                    <ThemedText style={[TextStyles.labelSmall, styles.audienceText]} numberOfLines={1}>
                      {broadcast
                        ? BROADCAST_OPTIONS.find((o) => o.value === broadcast)!.label
                        : chosen.length > 1 && mode !== "poll"
                          ? `${chosen.length} communities`
                          : (targets.find((t) => t.id === communityId)?.name ?? "Community")}
                    </ThemedText>
                    <Ionicons name="chevron-down" size={14} color={theme.text} />
                  </Pressable>
                ) : null}
              </View>
            </View>

            {/* Poll form / text input */}
            {mode === "poll" ? (
              <PollForm
                value={poll}
                onChange={setPoll}
                categories={categories}
                loadingCategories={categoriesLoading}
                showCategory
                disabled={submitting}
              />
            ) : (
              <View>
                <TextInput
                  style={[styles.textInput, { color: theme.text }]}
                  placeholder="What's happening in your community?"
                  placeholderTextColor={theme.textMuted}
                  value={body}
                  onChangeText={(t) => {
                    const cont = continueList(body, bodySel, t);
                    if (cont) {
                      setBody(cont.text);
                      setBodySel(cont.selection);
                    } else {
                      setBody(t);
                    }
                  }}
                  selection={bodySel}
                  onSelectionChange={(e) => setBodySel(e.nativeEvent.selection)}
                  multiline
                  autoFocus
                  maxLength={BODY_LIMIT}
                  accessibilityLabel="Post text"
                />
              </View>
            )}

            {/* Voice / audio attachments — compact rows */}
            {supportsAttachments &&
              attachments
                .filter((a) => a.kind === "audio")
                .map((attachment) => {
                  const meta = [
                    attachment.durationMs
                      ? formatDuration(attachment.durationMs)
                      : null,
                    formatFileSize(attachment.size),
                  ]
                    .filter(Boolean)
                    .join(" · ");
                  return (
                    <View
                      key={attachment.id}
                      style={[
                        styles.audioRow,
                        { backgroundColor: theme.backgroundElement },
                      ]}
                    >
                      <View
                        style={[
                          styles.audioIcon,
                          { backgroundColor: theme.brandSubtle },
                        ]}
                      >
                        <Ionicons
                          name="mic"
                          size={18}
                          color={theme.brand}
                        />
                      </View>
                      <View style={styles.flex}>
                        <ThemedText
                          style={styles.attachmentName}
                          numberOfLines={1}
                        >
                          {attachment.name}
                        </ThemedText>
                        {meta ? (
                          <ThemedText
                            style={styles.attachmentSize}
                            themeColor="textSecondary"
                          >
                            {meta}
                          </ThemedText>
                        ) : null}
                      </View>
                      <Pressable
                        onPress={() =>
                          setAttachments((current) =>
                            current.filter((a) => a.id !== attachment.id),
                          )
                        }
                        disabled={submitting}
                        hitSlop={8}
                        accessibilityRole="button"
                        accessibilityLabel={`Remove ${attachment.name}`}
                      >
                        <Ionicons
                          name="close-circle"
                          size={22}
                          color={theme.textSecondary}
                        />
                      </Pressable>
                    </View>
                  );
                })}

            {/* Image / video / document previews */}
            {supportsAttachments &&
              attachments.some((a) => a.kind !== "audio") && (
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.attachmentList}
                >
                  {attachments
                    .filter((a) => a.kind !== "audio")
                    .map((attachment) => {
                      const sizeLabel = formatFileSize(attachment.size);
                      return (
                        <View
                          key={attachment.id}
                          style={[
                            styles.attachmentCard,
                            { backgroundColor: theme.backgroundElement },
                          ]}
                        >
                          {attachment.kind === "image" ? (
                            <Image
                              source={{ uri: attachment.uri }}
                              style={styles.attachmentPreview}
                              contentFit="cover"
                            />
                          ) : (
                            <View style={styles.attachmentPreview}>
                              <Ionicons
                                name={
                                  attachment.kind === "video"
                                    ? "videocam-outline"
                                    : "document-text-outline"
                                }
                                size={36}
                                color={theme.brand}
                              />
                            </View>
                          )}
                          <ThemedText
                            style={styles.attachmentName}
                            numberOfLines={1}
                          >
                            {attachment.name}
                          </ThemedText>
                          {sizeLabel && (
                            <ThemedText
                              style={styles.attachmentSize}
                              themeColor="textSecondary"
                            >
                              {sizeLabel}
                            </ThemedText>
                          )}
                          <Pressable
                            onPress={() =>
                              setAttachments((current) =>
                                current.filter((a) => a.id !== attachment.id),
                              )
                            }
                            disabled={submitting}
                            hitSlop={8}
                            style={[
                              styles.removeAttachment,
                              { backgroundColor: theme.background },
                            ]}
                            accessibilityRole="button"
                            accessibilityLabel={`Remove ${attachment.name}`}
                          >
                            <Ionicons
                              name="close"
                              size={16}
                              color={theme.text}
                            />
                          </Pressable>
                        </View>
                      );
                    })}
                </ScrollView>
              )}

            {/* Voice recorder card */}
            {supportsAttachments && recording && (
              <VoiceRecorder
                visible={recording}
                disabled={submitting}
                onRecorded={attachRecording}
                onCancel={() => setRecording(false)}
                onError={setError}
              />
            )}

            {/* Category — required for every post (polls pick it in the form) */}
            {mode !== "poll" && (
              <View style={styles.block}>
                <ThemedText style={TextStyles.overline} themeColor="textSecondary">CATEGORY</ThemedText>
                {categoriesLoading ? (
                  <ActivityIndicator size="small" color={theme.brand} />
                ) : (
                  <View style={styles.chipWrap}>
                    {categories.map((c) => (
                      <ChoiceChip
                        key={c.id}
                        label={c.name}
                        icon={CATEGORY_ICON[categoryAccent(c.name)]}
                        selected={categoryId === c.id}
                        onPress={() => setCategoryId(c.id)}
                      />
                    ))}
                  </View>
                )}
              </View>
            )}

            {/* Post to — the author's communities */}
            {targets.length > 0 && (
              <View style={styles.block} onLayout={(ev) => (postToY.current = ev.nativeEvent.layout.y)}>
                <ThemedText style={TextStyles.overline} themeColor="textSecondary">POST TO</ThemedText>
                <PostToList
                  targets={targets}
                  selected={broadcast ? [] : mode === "poll" ? [communityId] : chosen}
                  single={mode === "poll"}
                  disabled={submitting}
                  onToggle={toggleTarget}
                />
                {mode !== "poll" && targets.length > 1 && (
                  <View style={styles.chipWrap}>
                    {BROADCAST_OPTIONS.map((o) => (
                      <ChoiceChip key={o.value} label={o.label} icon={o.icon} selected={broadcast === o.value} onPress={() => toggleBroadcast(o.value)} />
                    ))}
                  </View>
                )}
                {broadcastHint ? (
                  <ThemedText style={TextStyles.caption} themeColor="textSecondary">{broadcastHint}</ThemedText>
                ) : null}
                {usesPremium ? (
                  <ThemedText style={[TextStyles.caption, { color: lacksPremium ? theme.premium : theme.success }]}>
                    {lacksPremium
                      ? "Posting outside your default community needs Premium"
                      : broadcast
                        ? "Included with your Premium plan"
                        : `Posting to ${mode === "poll" ? 1 : chosen.length} ${chosen.length === 1 || mode === "poll" ? "community" : "communities"} · included with your Premium plan`}
                  </ThemedText>
                ) : null}
              </View>
            )}

            {/* Everything the design keeps out of the way */}
            {(mode as ComposerMode) !== "poll" && (
              <Pressable
                onPress={() => setMoreOpen((v) => !v)}
                accessibilityRole="button"
                accessibilityLabel="Formatting, tags and link"
                accessibilityState={{ expanded: moreOpen }}
                style={styles.moreRow}
              >
                <ThemedText style={[TextStyles.labelSmall, { color: theme.brand }]}>Formatting, tags and link</ThemedText>
                <Ionicons name={moreOpen ? "chevron-up" : "chevron-down"} size={16} color={theme.brand} />
              </Pressable>
            )}
            {/* Polls have none of these; the cast keeps the inner guards type-checking. */}
            {(mode as ComposerMode) !== "poll" && moreOpen && (
              <View style={styles.moreBody}>
                <FormattingToolbar
                  text={body}
                  selection={bodySel}
                  disabled={submitting}
                  onChange={({ text, selection }) => {
                    setBody(text.slice(0, BODY_LIMIT));
                    setBodySel(selection);
                  }}
                />
            {/* Hashtag entry + suggestions (all modes except poll) */}
            {mode !== "poll" && (
              <View style={styles.tagSection}>
                <ThemedText
                  style={styles.categoryLabel}
                  themeColor="textSecondary"
                >
                  Tags
                </ThemedText>
                <View
                  style={[
                    styles.tagInputRow,
                    { backgroundColor: theme.backgroundElement },
                  ]}
                >
                  <ThemedText
                    style={[styles.tagPrefix, { color: theme.primary }]}
                  >
                    #
                  </ThemedText>
                  <TextInput
                    style={[styles.tagInputField, { color: theme.text }]}
                    placeholder="Add a tag"
                    placeholderTextColor={theme.textMuted}
                    value={tagInput}
                    onChangeText={(text) =>
                      setTagInput(text.replace(/^#+/, ""))
                    }
                    onSubmitEditing={() => addTag(tagInput)}
                    returnKeyType="done"
                    autoCapitalize="none"
                    maxLength={60}
                    accessibilityLabel="Tag input"
                  />
                  <Pressable
                    onPress={() => addTag(tagInput)}
                    disabled={!tagCanAdd}
                    style={[styles.tagAddBtn, !tagCanAdd && { opacity: 0.4 }]}
                    accessibilityRole="button"
                    accessibilityLabel="Add tag"
                    accessibilityState={{ disabled: !tagCanAdd }}
                  >
                    <ThemedText
                      style={[styles.tagAddText, { color: theme.textOnBrand }]}
                    >
                      Add
                    </ThemedText>
                  </Pressable>
                </View>
                {tagSuggestions.length > 0 && (
                  <View
                    style={[
                      styles.suggestBox,
                      {
                        backgroundColor: theme.backgroundElement,
                        borderColor: theme.border,
                      },
                    ]}
                  >
                    {tagSuggestions.map((s) => (
                      <Pressable
                        key={s.tagKey}
                        onPress={() => addTag(s.displayName)}
                        style={styles.suggestItem}
                        accessibilityRole="button"
                        accessibilityLabel={`Use tag ${s.displayName}`}
                      >
                        <ThemedText style={styles.suggestText}>
                          #{s.displayName}
                        </ThemedText>
                        <ThemedText
                          style={styles.suggestCount}
                          themeColor="textSecondary"
                        >
                          {s.postCount} posts
                        </ThemedText>
                      </Pressable>
                    ))}
                  </View>
                )}
                {tags.length > 0 && (
                  <View style={styles.tagChips}>
                    {tags.map((t) => (
                      <View
                        key={t}
                        style={[
                          styles.tagChip,
                          { backgroundColor: theme.primarySurface },
                        ]}
                      >
                        <ThemedText
                          style={[styles.tagChipText, { color: theme.primary }]}
                        >
                          #{t}
                        </ThemedText>
                        <Pressable
                          onPress={() =>
                            setTags((current) => current.filter((x) => x !== t))
                          }
                          hitSlop={6}
                          accessibilityRole="button"
                          accessibilityLabel={`Remove tag ${t}`}
                        >
                          <ThemedText
                            style={styles.tagChipRemove}
                            themeColor="textSecondary"
                          >
                            ×
                          </ThemedText>
                        </Pressable>
                      </View>
                    ))}
                  </View>
                )}
              </View>
            )}

            {/* Call to action — optional button link under the post */}
            {mode !== "poll" && (
              <View style={styles.helpFieldWrap}>
                <ThemedText
                  style={styles.categoryLabel}
                  themeColor="textSecondary"
                >
                  Call to action (optional)
                </ThemedText>
                <View
                  style={[styles.helpTitleRow, { borderColor: theme.border }]}
                >
                  <TextInput
                    style={[styles.helpTitleInput, { color: theme.text }]}
                    placeholder="Button label, e.g. Learn more"
                    placeholderTextColor={theme.textMuted}
                    value={ctaLabel}
                    onChangeText={setCtaLabel}
                    maxLength={60}
                    accessibilityLabel="Call-to-action button label"
                  />
                </View>
                <View
                  style={[styles.helpTitleRow, { borderColor: theme.border }]}
                >
                  <TextInput
                    style={[styles.helpTitleInput, { color: theme.text }]}
                    placeholder="https://example.com"
                    placeholderTextColor={theme.textMuted}
                    value={ctaUrl}
                    onChangeText={setCtaUrl}
                    autoCapitalize="none"
                    autoCorrect={false}
                    keyboardType="url"
                    accessibilityLabel="Call-to-action button link"
                  />
                </View>
              </View>
            )}

              </View>
            )}

            {uploadProgress && (
              <View style={styles.uploadStatus}>
                <ActivityIndicator size="small" color={theme.brand} />
                <ThemedText
                  style={styles.uploadStatusText}
                  themeColor="textSecondary"
                >
                  {uploadProgress}
                </ThemedText>
              </View>
            )}
            {error && <ThemedText style={styles.error}>{error}</ThemedText>}
          </ScrollView>
          <View style={[styles.attachmentToolbar, { borderTopColor: theme.divider }]}>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                keyboardShouldPersistTaps="handled"
                style={styles.flex}
                contentContainerStyle={styles.attachmentToolbarContent}
              >
                {supportsAttachments && (
                  <>
                <Pressable
                  onPress={() => pickMedia("image")}
                  disabled={submitting || attachments.length >= MAX_ATTACHMENTS}
                  style={styles.attachmentAction}
                  accessibilityRole="button"
                  accessibilityLabel="Add images"
                >
                  <Ionicons
                    name="image-outline"
                    size={22}
                    color={theme.brand}
                  />
                </Pressable>
                <Pressable
                  onPress={() => pickMedia("video")}
                  disabled={submitting || attachments.length >= MAX_ATTACHMENTS}
                  style={styles.attachmentAction}
                  accessibilityRole="button"
                  accessibilityLabel="Add videos"
                >
                  <Ionicons
                    name="videocam-outline"
                    size={22}
                    color={theme.brand}
                  />
                </Pressable>
                  </>
                )}
                <Pressable
                  onPress={() => setMode(mode === "poll" ? "general" : "poll")}
                  disabled={submitting}
                  style={styles.attachmentAction}
                  accessibilityRole="button"
                  accessibilityLabel={mode === "poll" ? "Remove poll" : "Add poll"}
                  accessibilityState={{ selected: mode === "poll" }}
                >
                  <Ionicons name={mode === "poll" ? "stats-chart" : "stats-chart-outline"} size={22} color={theme.brand} />
                </Pressable>
                {supportsAttachments && (
                  <>
                <Pressable
                  onPress={pickDocument}
                  disabled={submitting || attachments.length >= MAX_ATTACHMENTS}
                  style={styles.attachmentAction}
                  accessibilityRole="button"
                  accessibilityLabel="Add documents"
                >
                  <Ionicons
                    name="document-text-outline"
                    size={22}
                    color={theme.brand}
                  />
                </Pressable>
                <Pressable
                  onPress={() => setRecording(true)}
                  disabled={
                    submitting ||
                    recording ||
                    attachments.length >= MAX_ATTACHMENTS
                  }
                  style={styles.attachmentAction}
                  accessibilityRole="button"
                  accessibilityLabel="Record voice message"
                >
                  <Ionicons
                    name="mic-outline"
                    size={22}
                    color={theme.brand}
                  />
                </Pressable>
                <Pressable
                  onPress={pickAudio}
                  disabled={submitting || attachments.length >= MAX_ATTACHMENTS}
                  style={styles.attachmentAction}
                  accessibilityRole="button"
                  accessibilityLabel="Add audio file"
                >
                  <Ionicons
                    name="musical-notes-outline"
                    size={22}
                    color={theme.brand}
                  />
                </Pressable>
                  </>
                )}
                {canAnnounce && (
                  <Pressable
                    onPress={() => setMode(mode === "announcement" ? "general" : "announcement")}
                    disabled={submitting}
                    style={styles.attachmentAction}
                    accessibilityRole="button"
                    accessibilityLabel="Create announcement"
                    accessibilityState={{ selected: mode === "announcement" }}
                  >
                    <Ionicons name={mode === "announcement" ? "megaphone" : "megaphone-outline"} size={22} color={theme.brand} />
                  </Pressable>
                )}
              </ScrollView>
              {attachments.length > 0 && (
                <ThemedText
                  style={[TextStyles.caption, attachments.length >= MAX_ATTACHMENTS && { color: theme.danger }]}
                  themeColor="textSecondary"
                  accessibilityLabel={`${attachments.length} of ${MAX_ATTACHMENTS} attachments`}
                >
                  {attachments.length}/{MAX_ATTACHMENTS}
                </ThemedText>
              )}
              {mode !== "poll" && (
                <ThemedText
                  style={[TextStyles.caption, body.length >= BODY_LIMIT - 50 && { color: theme.danger }]}
                  themeColor="textSecondary"
                >
                  {body.length.toLocaleString()} / {BODY_LIMIT.toLocaleString()}
                </ThemedText>
              )}
            </View>
        </KeyboardAvoidingView>
      </SafeAreaView>
      <PremiumRequiredSheet
        visible={premiumSheet}
        communityName={defaultName}
        monthlyPrice={monthlyPrice}
        onStart={() => {
          setPremiumSheet(false);
          router.push("/(app)/billing/plans" as never);
        }}
        onDismiss={() => {
          setPremiumSheet(false);
          setBroadcast(null);
          setSelected(defaultId ? [defaultId] : null);
        }}
      />
    </ThemedView>
  );
}

const createStyles = (theme: ThemeTokens) => StyleSheet.create({
  moreBody: { gap: 12 },
  moreRow: { flexDirection: "row", alignItems: "center", gap: 4, paddingVertical: 4 },
  block: { gap: 8 },
  audienceText: { flexShrink: 1 },
  audience: { flexDirection: "row", alignItems: "center", gap: 6, maxWidth: "100%", height: 32, paddingHorizontal: 12, borderWidth: 1, borderRadius: 999 },
  authorCopy: { flex: 1, minWidth: 0, gap: 6, alignItems: "flex-start" },
  navEnd: { alignItems: "flex-end" },
  navSide: { width: 72, justifyContent: "center" },
  root: { flex: 1 },
  safeArea: { flex: 1 },
  flex: { flex: 1 },
  navBar: { flexDirection: "row", alignItems: "center", paddingHorizontal: 16, height: 52, borderBottomWidth: StyleSheet.hairlineWidth },
  navTitle: { flex: 1, textAlign: "center" },
  cancelBtnText: { fontSize: 13, fontWeight: "600" },
  postBtn: { minWidth: 60, height: 34, paddingHorizontal: 14, borderRadius: 999, alignItems: "center", justifyContent: "center" },
  scroll: { padding: 16, gap: 16, paddingBottom: 32 },
  authorRow: { flexDirection: "row", gap: 12 },
  helpFieldWrap: { gap: 6 },
  helpTitleRow: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: BorderRadius.md,
    paddingHorizontal: Spacing.three,
  },
  helpTitleInput: { fontSize: 15, fontWeight: "600", paddingVertical: 10 },
  categoryLabel: {
    fontSize: 13,
    lineHeight: 18,
    fontWeight: "600",
    letterSpacing: 0.4,
    textTransform: "uppercase",
  },
  chipWrap: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  tagSection: { gap: Spacing.two },
  tagChips: { flexDirection: "row", flexWrap: "wrap", gap: Spacing.two },
  tagInputRow: {
    flexDirection: "row",
    alignItems: "center",
    borderRadius: 12,
    paddingLeft: Spacing.three,
    paddingRight: 4,
    gap: Spacing.two,
  },
  tagPrefix: { fontSize: 15, fontWeight: "700" },
  tagInputField: { flex: 1, fontSize: 14, paddingVertical: 9 },
  tagAddBtn: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 10,
    backgroundColor: theme.brand,
  },
  tagAddText: { fontSize: 13, fontWeight: "600" },
  tagChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    borderRadius: BorderRadius.full,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  tagChipText: { fontSize: 13, fontWeight: "600" },
  tagChipRemove: { fontSize: 14, fontWeight: "600" },
  suggestBox: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: BorderRadius.md,
    overflow: "hidden",
  },
  suggestItem: {
    flexDirection: "row",
    justifyContent: "space-between",
    paddingHorizontal: Spacing.three,
    paddingVertical: 10,
  },
  suggestText: { fontSize: 14, fontWeight: "600", color: theme.brand },
  suggestCount: { fontSize: 12 },
  helpKindBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    borderWidth: 1,
    borderRadius: BorderRadius.full,
    paddingHorizontal: Spacing.three,
    paddingVertical: 6,
  },
  textInput: { fontFamily: TextStyles.postBodyFocus.fontFamily, fontSize: 17, lineHeight: 25, minHeight: 100, textAlignVertical: "top", paddingVertical: 4 },
  attachmentList: { gap: Spacing.two, paddingVertical: Spacing.one },
  attachmentCard: {
    width: 132,
    borderRadius: BorderRadius.md,
    padding: Spacing.two,
  },
  attachmentPreview: {
    width: "100%",
    height: 104,
    borderRadius: BorderRadius.sm,
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
  },
  attachmentName: { fontSize: 12, fontWeight: "500", marginTop: Spacing.one },
  attachmentSize: { fontSize: 11, marginTop: 2 },
  removeAttachment: {
    position: "absolute",
    top: 4,
    right: 4,
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  attachmentToolbar: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 12, minHeight: 52, borderTopWidth: StyleSheet.hairlineWidth },
  attachmentToolbarContent: { gap: Spacing.four, alignItems: "center" },
  audioRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.two,
    borderRadius: BorderRadius.md,
    paddingVertical: Spacing.two,
    paddingHorizontal: Spacing.three,
  },
  audioIcon: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
  },
  attachmentAction: { width: 40, height: 40, alignItems: "center", justifyContent: "center" },
  attachmentActionText: { fontSize: 12, fontWeight: "500" },
  uploadStatus: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: Spacing.two,
  },
  uploadStatusText: { fontSize: 13 },
  error: { fontSize: 13, color: theme.danger, textAlign: "center" },
});

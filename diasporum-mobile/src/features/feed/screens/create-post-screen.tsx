/**
 * CreatePostScreen — the composer: where it goes and its category as two
 * pickers, a text field that shows formatting, and one toolbar. Everything
 * else opens in a bottom sheet.
 * Route: /(app)/posts/create
 * Supports GENERAL, POLL, COMMUNITY_HELP (REQUEST/OFFER).
 * ANNOUNCEMENT shown only for MODERATOR/ADMIN roles.
 */

import React, { useState } from "react";
import {
  ActivityIndicator,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { AppStatusBar } from "@/shared/components/app-status-bar";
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
import { PremiumRequiredSheet } from "../components/premium-required-sheet";
import { PostToCheck, PostToList, type PostTarget } from "../components/post-to-list";
import { useLacksPremium } from "../components/premium-posting-banner";
import { useMonthlyPremiumPrice } from "../hooks/use-monthly-premium-price";
import { useCommunityOverviews } from "@/features/communities/hooks/use-community-overviews";
import { CommunityAvatar } from "@/features/communities/components/community-avatar";
import { PrimaryButton } from "@/shared/components/primary-button";
import { TextStyles } from "@/shared/theme/text-styles";
import { ComposerSheet } from "../components/composer/composer-sheet";
import {
  AddSheet,
  ButtonLinkSheet,
  CategorySheet,
  categoryLook,
  InlineLinkSheet,
  TagChips,
  TagsSheet,
  type AddOption,
} from "../components/composer/composer-sheets";
import { FormatBar } from "../components/composer/format-bar";
import {
  initialRichTextState,
  movedCursor,
  RichTextInput,
} from "../components/composer/rich-text-input";
import { insertLink } from "../utils/markdown-edit";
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
import { appAlert } from "@/shared/components/alert-host";

type ComposerMode = "general" | "poll" | "announcement";
type OpenSheet = "audience" | "category" | "add" | "tags" | "button" | "link" | null;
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

/** Stamps a picked batch; only ever called from the pickers' event handlers. */
const pickedAt = () => Date.now();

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
  const [editor, setEditor] = useState(initialRichTextState);
  const [sheet, setSheet] = useState<OpenSheet>(null);
  const [formatting, setFormatting] = useState(false);
  const [poll, setPoll] = useState(emptyPollFormValue);
  const [categories, setCategories] = useState<CategoryView[]>([]);
  const [categoriesLoading, setCategoriesLoading] = useState(true);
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
  }

  function toggleBroadcast(value: BroadcastMode) {
    const next = broadcast === value ? null : value;
    setBroadcast(next);
  }

  function openSheet(next: OpenSheet) {
    Keyboard.dismiss();
    setSheet(next);
  }

  /** Premium is offered once the choice is made, after the picker has closed. */
  function closeAudience() {
    setSheet(null);
    if (lacksPremium && usesPremium) setTimeout(() => setPremiumSheet(true), 250);
  }
  /** How many of the author's communities each broadcast reaches. */
  function broadcastReach(value: BroadcastMode) {
    const description =
      value === "ALL_SAME_ORIGIN"
        ? "Communities you've joined that share your origin"
        : "Communities you've joined in your current country";
    if (!activeCommunityContext) return description;
    const field = value === "ALL_SAME_ORIGIN" ? "originCountryId" : "destinationCountryId";
    const count = targetableCommunities.filter((c) => c[field] === activeCommunityContext[field]).length;
    return `${description} (${count})`;
  }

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
      const now = pickedAt();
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
      const now = pickedAt();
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
      const now = pickedAt();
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

  const selectedCategoryId = mode === "poll" ? poll.categoryId : categoryId;
  const category = categories.find((c) => c.id === selectedCategoryId);
  const look = categoryLook(theme, category?.name ?? "General");
  const audienceName = targets.find((t) => t.id === communityId)?.name ?? "Community";
  const audienceLabel = broadcast
    ? BROADCAST_OPTIONS.find((o) => o.value === broadcast)!.label
    : chosen.length > 1 && mode !== "poll"
      ? `${chosen.length} communities`
      : audienceName;
  const postingTo = mode === "poll" ? 1 : chosen.length;
  const premiumNote = !usesPremium
    ? null
    : lacksPremium
      ? "Posting outside your home community needs Premium"
      : broadcast
        ? "Included with your Premium plan"
        : `Posting to ${postingTo} ${postingTo === 1 ? "community" : "communities"} · included with your Premium plan`;
  const full = attachments.length >= MAX_ATTACHMENTS;
  const media = attachments.filter((a) => a.kind !== "audio");
  const sounds = attachments.filter((a) => a.kind === "audio");
  const charsLeft = BODY_LIMIT - body.length;
  const removeAttachment = (id: string) =>
    setAttachments((current) => current.filter((a) => a.id !== id));

  function close() {
    const drafted = body.trim() || attachments.length > 0 || tags.length > 0 || poll.question.trim();
    if (!drafted) {
      safeBack();
      return;
    }
    appAlert("Discard this post?", "What you've written will be lost.", [
      { text: "Keep editing", style: "cancel" },
      { text: "Discard", style: "destructive", onPress: () => safeBack() },
    ]);
  }

  const togglePoll = () => {
    setFormatting(false);
    setMode(mode === "poll" ? "general" : "poll");
  };

  const addOptions: AddOption[] = [
    { label: "Photo", title: "Photo", icon: "image-outline", disabled: full, run: () => void pickMedia("image") },
    { label: "Video", title: "Video", icon: "videocam-outline", disabled: full, run: () => void pickMedia("video") },
    { label: "Add documents", title: "Document", icon: "document-text-outline", disabled: full, run: () => void pickDocument() },
    { label: "Record voice message", title: "Voice", icon: "mic-outline", disabled: full || recording, run: () => setRecording(true) },
    { label: "Add audio file", title: "Audio file", icon: "musical-notes-outline", disabled: full, run: () => void pickAudio() },
    { label: "Turn into a poll", title: "Poll", icon: "stats-chart-outline", run: togglePoll },
    { label: "Add button link", title: "Button link", icon: "link-outline", run: () => setSheet("button") },
    ...(canAnnounce
      ? [{
          label: "Create announcement",
          title: "Announce",
          icon: "megaphone-outline" as const,
          run: () => setMode(mode === "announcement" ? "general" : "announcement"),
        }]
      : []),
  ];

  const tool = (
    label: string,
    onPress: () => void,
    content: (color: string) => React.ReactNode,
    options: { selected?: boolean; disabled?: boolean } = {},
  ) => (
    <Pressable
      onPress={onPress}
      disabled={submitting || options.disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected: !!options.selected, disabled: submitting || !!options.disabled }}
      style={({ pressed }) => [
        styles.tool,
        options.selected && { backgroundColor: theme.brandSubtle },
        (pressed || options.disabled) && styles.dim,
      ]}
    >
      {content(options.selected ? theme.brand : theme.textSecondary)}
    </Pressable>
  );

  return (
    <ThemedView style={styles.root}>
      <AppStatusBar />
      <SafeAreaView style={styles.flex}>
        <View style={styles.navBar}>
          <Pressable onPress={close} hitSlop={10} accessibilityRole="button" accessibilityLabel="Cancel" style={styles.navSide}>
            <Ionicons name="close" size={26} color={theme.textPrimary} />
          </Pressable>
          <ThemedText style={[TextStyles.headline, styles.navTitle]} accessibilityRole="header">New post</ThemedText>
          <View style={[styles.navSide, styles.navEnd]}>
            <Pressable
              onPress={handleSubmit}
              accessibilityRole="button"
              accessibilityLabel={mode === "poll" ? "Publish poll" : "Publish post"}
              disabled={!canPost}
              accessibilityState={{ disabled: !canPost, busy: submitting }}
              style={({ pressed }) => [
                styles.postBtn,
                { backgroundColor: canPost || submitting ? theme.brand : theme.brandSubtle },
                pressed && styles.dim,
              ]}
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

        <View style={[styles.selectors, { borderBottomColor: theme.borderSubtle }]}>
          <View style={styles.selectorRow}>
            {targets.length > 0 ? (
              <Pressable
                onPress={() => openSheet("audience")}
                disabled={submitting}
                accessibilityRole="button"
                accessibilityLabel={`Post to: ${audienceLabel}`}
                style={({ pressed }) => [styles.selector, styles.audience, { backgroundColor: theme.surface }, pressed && styles.dim]}
              >
                {broadcast ? (
                  <View style={[styles.selectorIcon, { backgroundColor: theme.brandSubtle }]}>
                    <Ionicons name="globe-outline" size={14} color={theme.brand} />
                  </View>
                ) : (
                  <CommunityAvatar communityId={communityId} name={audienceName} size={24} shape="rounded" />
                )}
                <ThemedText style={[TextStyles.labelSmall, styles.selectorText]} numberOfLines={1}>{audienceLabel}</ThemedText>
                <Ionicons name="chevron-down" size={14} color={theme.textSecondary} />
              </Pressable>
            ) : null}
            <Pressable
              onPress={() => openSheet("category")}
              disabled={submitting}
              accessibilityRole="combobox"
              accessibilityLabel={`Category: ${category?.name ?? "not chosen"}`}
              style={({ pressed }) => [styles.selector, { backgroundColor: theme.surface }, pressed && styles.dim]}
            >
              <View style={[styles.selectorIcon, { backgroundColor: look.tint }]}>
                {categoriesLoading ? (
                  <ActivityIndicator size="small" color={theme.brand} />
                ) : (
                  <Ionicons name={look.icon} size={14} color={look.color} />
                )}
              </View>
              <ThemedText style={[TextStyles.labelSmall, styles.selectorText]} numberOfLines={1}>
                {category?.name ?? "Category"}
              </ThemedText>
              <Ionicons name="chevron-down" size={14} color={theme.textSecondary} />
            </Pressable>
          </View>
          {premiumNote ? (
            <ThemedText style={[TextStyles.caption, { color: lacksPremium ? theme.premium : theme.success }]}>
              {premiumNote}
            </ThemedText>
          ) : null}
          {!categoriesLoading && communityId && categories.length === 0 ? (
            <ThemedText style={TextStyles.caption} themeColor="textSecondary">
              No active FEED categories are available.
            </ThemedText>
          ) : null}
        </View>

        <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === "ios" ? "padding" : "height"}>
          <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
            {mode === "announcement" ? (
              <Pressable
                onPress={() => setMode("general")}
                accessibilityRole="button"
                accessibilityLabel="Remove announcement"
                style={[styles.flag, { backgroundColor: theme.brandSubtle }]}
              >
                <Ionicons name="megaphone-outline" size={14} color={theme.brand} />
                <ThemedText style={[TextStyles.labelSmall, { color: theme.textBrand }]}>Announcement</ThemedText>
                <Ionicons name="close" size={14} color={theme.brand} />
              </Pressable>
            ) : null}

            {mode === "poll" ? (
              <PollForm value={poll} onChange={setPoll} disabled={submitting} />
            ) : (
              <RichTextInput
                style={[styles.textInput, { color: theme.textPrimary }]}
                placeholder="What's happening in your community?"
                placeholderTextColor={theme.textMuted}
                value={body}
                onChangeText={setBody}
                state={editor}
                onStateChange={setEditor}
                autoFocus
                maxLength={BODY_LIMIT}
                editable={!submitting}
                accessibilityLabel="Post text"
              />
            )}

            {supportsAttachments && media.length > 0 ? (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.mediaList}>
                {media.map((attachment) => (
                  <View key={attachment.id} style={[styles.media, { backgroundColor: theme.surface }]}>
                    {attachment.kind === "image" ? (
                      <Image source={{ uri: attachment.uri }} style={StyleSheet.absoluteFill} contentFit="cover" />
                    ) : (
                      <View style={styles.mediaFile}>
                        <Ionicons
                          name={attachment.kind === "video" ? "videocam-outline" : "document-text-outline"}
                          size={30}
                          color={theme.brand}
                        />
                        <ThemedText style={TextStyles.caption} numberOfLines={1}>{attachment.name}</ThemedText>
                        <ThemedText style={TextStyles.caption} themeColor="textSecondary">
                          {formatFileSize(attachment.size)}
                        </ThemedText>
                      </View>
                    )}
                    <Pressable
                      onPress={() => removeAttachment(attachment.id)}
                      disabled={submitting}
                      hitSlop={8}
                      accessibilityRole="button"
                      accessibilityLabel={`Remove ${attachment.name}`}
                      style={[styles.mediaRemove, { backgroundColor: theme.mediaScrimStrong }]}
                    >
                      <Ionicons name="close" size={14} color={theme.staticWhite} />
                    </Pressable>
                  </View>
                ))}
              </ScrollView>
            ) : null}

            {supportsAttachments
              ? sounds.map((attachment) => (
                  <View key={attachment.id} style={[styles.card, { backgroundColor: theme.surface }]}>
                    <View style={[styles.cardIcon, { backgroundColor: theme.brandSubtle }]}>
                      <Ionicons name="mic" size={18} color={theme.brand} />
                    </View>
                    <View style={styles.flex}>
                      <ThemedText style={TextStyles.labelSmall} numberOfLines={1}>{attachment.name}</ThemedText>
                      <ThemedText style={TextStyles.caption} themeColor="textSecondary">
                        {[attachment.durationMs ? formatDuration(attachment.durationMs) : null, formatFileSize(attachment.size)]
                          .filter(Boolean)
                          .join(" · ")}
                      </ThemedText>
                    </View>
                    <Pressable
                      onPress={() => removeAttachment(attachment.id)}
                      disabled={submitting}
                      hitSlop={8}
                      accessibilityRole="button"
                      accessibilityLabel={`Remove ${attachment.name}`}
                    >
                      <Ionicons name="close-circle" size={22} color={theme.textMuted} />
                    </Pressable>
                  </View>
                ))
              : null}

            {supportsAttachments && recording ? (
              <VoiceRecorder
                visible={recording}
                disabled={submitting}
                onRecorded={attachRecording}
                onCancel={() => setRecording(false)}
                onError={setError}
              />
            ) : null}

            {mode !== "poll" && (ctaLabel || ctaUrl) ? (
              <Pressable
                onPress={() => openSheet("button")}
                accessibilityRole="button"
                accessibilityLabel="Edit button link"
                style={[styles.card, { backgroundColor: theme.surface }]}
              >
                <View style={[styles.cardIcon, { backgroundColor: theme.brandSubtle }]}>
                  <Ionicons name="link-outline" size={18} color={theme.brand} />
                </View>
                <View style={styles.flex}>
                  <ThemedText style={TextStyles.labelSmall} numberOfLines={1}>{ctaLabel}</ThemedText>
                  <ThemedText style={TextStyles.caption} themeColor="textSecondary" numberOfLines={1}>{ctaUrl}</ThemedText>
                </View>
                <Ionicons name="create-outline" size={18} color={theme.textMuted} />
              </Pressable>
            ) : null}

            {mode !== "poll" ? (
              <TagChips tags={tags} onRemove={(tag) => setTags((current) => current.filter((x) => x !== tag))} />
            ) : null}
          </ScrollView>

          {uploadProgress ? (
            <View style={styles.status}>
              <ActivityIndicator size="small" color={theme.brand} />
              <ThemedText style={TextStyles.caption} themeColor="textSecondary">{uploadProgress}</ThemedText>
            </View>
          ) : null}
          {error ? (
            <View style={[styles.errorBar, { backgroundColor: theme.dangerSubtle }]}>
              <ThemedText style={[TextStyles.caption, { color: theme.danger }]} accessibilityRole="alert">{error}</ThemedText>
            </View>
          ) : null}

          {formatting && mode !== "poll" ? (
            <FormatBar
              text={body}
              selection={editor.selection}
              disabled={submitting}
              onPatch={(patch) => {
                setBody(patch.text.slice(0, BODY_LIMIT));
                setEditor(movedCursor(patch));
              }}
              onLink={() => openSheet("link")}
            />
          ) : null}

          <View style={[styles.toolbar, { borderTopColor: theme.borderSubtle }, formatting && styles.toolbarPlain]}>
            {supportsAttachments
              ? tool("Add images", () => void pickMedia("image"), (c) => <Ionicons name="image-outline" size={23} color={c} />, { disabled: full })
              : null}
            {supportsAttachments
              ? tool("Add videos", () => void pickMedia("video"), (c) => <Ionicons name="videocam-outline" size={23} color={c} />, { disabled: full })
              : null}
            {tool(mode === "poll" ? "Remove poll" : "Add poll", togglePoll, (c) => <Ionicons name={mode === "poll" ? "stats-chart" : "stats-chart-outline"} size={22} color={c} />, { selected: mode === "poll" })}
            {mode !== "poll" ? (
              <>
                {tool("Formatting", () => setFormatting((v) => !v), (c) => <ThemedText style={[styles.glyph, { color: c }]}>Aa</ThemedText>, { selected: formatting })}
                {tool("Hashtags", () => openSheet("tags"), (c) => <ThemedText style={[styles.glyph, styles.hash, { color: c }]}>#</ThemedText>)}
                {tool("More options", () => openSheet("add"), (c) => <Ionicons name="add-circle-outline" size={25} color={c} />)}
              </>
            ) : null}
            <View style={styles.counts}>
              {attachments.length > 0 ? (
                <ThemedText
                  style={[TextStyles.caption, full && { color: theme.danger }]}
                  themeColor="textSecondary"
                  accessibilityLabel={`${attachments.length} of ${MAX_ATTACHMENTS} attachments`}
                >
                  {attachments.length}/{MAX_ATTACHMENTS}
                </ThemedText>
              ) : null}
              {mode !== "poll" && charsLeft <= 500 ? (
                <ThemedText
                  style={[TextStyles.caption, charsLeft <= 50 && { color: theme.danger }]}
                  themeColor="textSecondary"
                  accessibilityLabel={`${charsLeft} characters left`}
                >
                  {charsLeft}
                </ThemedText>
              ) : null}
            </View>
          </View>
        </KeyboardAvoidingView>
      </SafeAreaView>

      <ComposerSheet
        visible={sheet === "audience"}
        title="Post to"
        subtitle="Posting at home is free. Elsewhere needs Premium."
        onClose={closeAudience}
        footer={<PrimaryButton label="Done" onPress={closeAudience} />}
      >
        <PostToList
          targets={targets}
          selected={broadcast ? [] : mode === "poll" ? [communityId] : chosen}
          single={mode === "poll"}
          disabled={submitting}
          onToggle={toggleTarget}
        />
        {mode !== "poll" && targets.length > 1 ? (
          <>
            <ThemedText style={[TextStyles.overline, styles.overline, { borderTopColor: theme.borderSubtle }]} themeColor="textSecondary">
              OR REACH EVERYONE
            </ThemedText>
            {BROADCAST_OPTIONS.map((o) => (
              <Pressable
                key={o.value}
                onPress={() => toggleBroadcast(o.value)}
                accessibilityRole="checkbox"
                accessibilityLabel={o.label}
                accessibilityState={{ checked: broadcast === o.value }}
                style={({ pressed }) => [styles.reach, pressed && { backgroundColor: theme.surface }]}
              >
                <View style={[styles.reachIcon, { backgroundColor: theme.surface }]}>
                  <Ionicons name={o.icon} size={20} color={theme.textSecondary} />
                </View>
                <View style={styles.flex}>
                  <ThemedText style={TextStyles.name}>{o.label}</ThemedText>
                  <ThemedText style={TextStyles.caption} themeColor="textSecondary">{broadcastReach(o.value)}</ThemedText>
                </View>
                <PostToCheck checked={broadcast === o.value} round />
              </Pressable>
            ))}
          </>
        ) : null}
      </ComposerSheet>
      <CategorySheet
        visible={sheet === "category"}
        categories={categories}
        selectedId={selectedCategoryId || null}
        onSelect={(id) => (mode === "poll" ? setPoll((current) => ({ ...current, categoryId: id })) : setCategoryId(id))}
        onClose={() => setSheet(null)}
      />
      <AddSheet visible={sheet === "add"} options={addOptions} onClose={() => setSheet(null)} />
      <TagsSheet
        visible={sheet === "tags"}
        tags={tags}
        input={tagInput}
        suggestions={tagSuggestions}
        onInput={setTagInput}
        onAdd={addTag}
        onRemove={(tag) => setTags((current) => current.filter((x) => x !== tag))}
        onClose={() => setSheet(null)}
      />
      {sheet === "button" ? (
        <ButtonLinkSheet
          label={ctaLabel}
          url={ctaUrl}
          onSave={(label, url) => {
            setCtaLabel(label);
            setCtaUrl(url);
          }}
          onClose={() => setSheet(null)}
        />
      ) : null}
      {sheet === "link" ? (
        <InlineLinkSheet
          text={body.slice(editor.selection.start, editor.selection.end)}
          onSave={(text, url) => {
            const patch = insertLink(body, editor.selection, text, url);
            setBody(patch.text.slice(0, BODY_LIMIT));
            setEditor(movedCursor(patch));
          }}
          onClose={() => setSheet(null)}
        />
      ) : null}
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
  root: { flex: 1 },
  flex: { flex: 1 },
  dim: { opacity: 0.5 },
  navBar: { flexDirection: "row", alignItems: "center", paddingHorizontal: 16, height: 56 },
  navSide: { width: 72, justifyContent: "center" },
  navEnd: { alignItems: "flex-end" },
  navTitle: { flex: 1, textAlign: "center" },
  postBtn: { minWidth: 68, height: 36, paddingHorizontal: 18, borderRadius: 999, alignItems: "center", justifyContent: "center" },
  selectors: { paddingHorizontal: 16, paddingBottom: 12, gap: 8, borderBottomWidth: StyleSheet.hairlineWidth },
  selectorRow: { flexDirection: "row", gap: 8 },
  selector: { flexDirection: "row", alignItems: "center", gap: 8, height: 40, paddingLeft: 8, paddingRight: 12, borderRadius: 999, maxWidth: "62%" },
  audience: { flexShrink: 1 },
  selectorIcon: { width: 24, height: 24, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  selectorText: { flexShrink: 1 },
  scroll: { flexGrow: 1, paddingHorizontal: 20, paddingTop: 12, paddingBottom: 24, gap: 12 },
  textInput: { fontFamily: TextStyles.postBodyFocus.fontFamily, fontSize: 18, lineHeight: 27, minHeight: 140, textAlignVertical: "top", padding: 0 },
  flag: { flexDirection: "row", alignItems: "center", alignSelf: "flex-start", gap: 6, paddingHorizontal: 12, height: 32, borderRadius: 999 },
  mediaList: { gap: 10 },
  media: { width: 104, height: 104, borderRadius: BorderRadius.lg - 2, overflow: "hidden" },
  mediaFile: { flex: 1, alignItems: "center", justifyContent: "center", gap: 2, paddingHorizontal: 8 },
  mediaRemove: { position: "absolute", top: 6, right: 6, width: 22, height: 22, borderRadius: 11, alignItems: "center", justifyContent: "center" },
  card: { flexDirection: "row", alignItems: "center", gap: 12, padding: 12, borderRadius: BorderRadius.lg - 2 },
  cardIcon: { width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center" },
  status: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: Spacing.two, paddingVertical: 6 },
  errorBar: { marginHorizontal: 12, paddingHorizontal: 14, paddingVertical: 8, borderRadius: BorderRadius.md },
  toolbar: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 12, minHeight: 56, borderTopWidth: StyleSheet.hairlineWidth, marginTop: 8 },
  toolbarPlain: { borderTopWidth: 0, marginTop: 0 },
  tool: { width: 44, height: 40, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  glyph: { fontSize: 18, lineHeight: 24, fontWeight: "700" },
  hash: { fontSize: 22, lineHeight: 28 },
  counts: { marginLeft: "auto", flexDirection: "row", gap: 10 },
  overline: { marginTop: 8, paddingTop: 14, paddingHorizontal: 8, borderTopWidth: StyleSheet.hairlineWidth },
  reach: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 64, paddingHorizontal: 8, paddingVertical: 8, borderRadius: BorderRadius.lg },
  reachIcon: { width: 40, height: 40, borderRadius: 12, alignItems: "center", justifyContent: "center" },
});

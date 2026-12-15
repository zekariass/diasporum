/**
 * EventForm — shared form body for the create and edit event screens.
 * Owns field state + validation; the parent screen submits it.
 * Cover images upload through the media module with purpose EVENT.
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Image,
  Linking,
  Pressable,
  ScrollView,
  type ScrollViewInstance,
  StyleSheet,
  Switch,
  TextInput,
  useWindowDimensions,
  View,
} from "react-native";
import DateTimePicker from "@react-native-community/datetimepicker";
import { Ionicons } from "@expo/vector-icons";
import * as ImagePicker from "expo-image-picker";

import { ThemedText } from "@/components/themed-text";
import { useTheme } from "@/hooks/use-theme";
import {
  needsOptionSheet,
  OptionSheetField,
} from "@/shared/components/option-sheet";
import { SelectField } from "@/shared/components/select-field";
import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import { timeZoneOptions } from "@/shared/utils/time-zones";
import { useSession } from "@/core/session/session-provider";
import type { ApiClient } from "@/core/api/api-client";
import { createEventApi } from "../services/event-api";
import { EventCover } from "./event-cover";
import { CommunityListItem } from "@/features/communities/components/community-list-item";
import { CommunityAudienceSelector } from "@/features/communities/components/community-audience-selector";
import type {
  CommunityRef,
  CommunityTargeting,
  CommunityTargetingMode,
} from "@/features/communities/types/community-targeting.types";
import type {
  EventCategory,
  EventDetail,
  EventMode,
  VisibilityScope,
} from "../types/event-types";
import {
  deviceTimezone,
  formatEventDate,
  isValidDate,
  isValidTime,
  isValidTimezone,
  toDateInput,
  toTimeInput,
  zonedToUtc,
} from "../utils/event-time";
import { StaticColors } from '@/constants/theme';
import { ApiError } from "@/core/api/api-error";

export interface CoverSelection {
  uri: string;
  mimeType: string;
  size: number;
}

export interface EventFormState {
  title: string;
  description: string;
  categoryId: string | null;
  visibilityScope: VisibilityScope;
  /** Also list the event on the public website (COUNTRY scope only). */
  publicListing: boolean;
  /** Explicit audience ids for SELECTED_COMMUNITIES — the organising
   *  community stays a target server-side even if not listed here. */
  communityIds: string[];
  eventMode: EventMode;
  startDate: string;
  startTime: string;
  hasEnd: boolean;
  endDate: string;
  endTime: string;
  timezone: string;
  locationName: string;
  externalUrl: string;
  capacity: string;
  cover: CoverSelection | null;
}

export function initialFormState(): EventFormState {
  return {
    title: "",
    description: "",
    categoryId: null,
    visibilityScope: "COMMUNITY",
    publicListing: false,
    communityIds: [],
    eventMode: "IN_PERSON",
    startDate: "",
    startTime: "",
    hasEnd: false,
    endDate: "",
    endTime: "",
    timezone: deviceTimezone(),
    locationName: "",
    externalUrl: "",
    capacity: "",
    cover: null,
  };
}

export function formStateFromEvent(detail: EventDetail): EventFormState {
  const e = detail.event;
  return {
    title: e.title,
    description: e.description,
    categoryId: e.categoryId,
    visibilityScope: e.visibilityScope,
    publicListing: e.publicListing === true,
    // Host stays a target server-side regardless — restore the full set so
    // the selector shows every audience community, host included.
    communityIds: detail.targetCommunities?.map((t) => t.id) ?? [],
    eventMode: e.eventMode,
    startDate: toDateInput(e.startsAt, e.timezone),
    startTime: toTimeInput(e.startsAt, e.timezone),
    hasEnd: e.endsAt !== null,
    endDate: e.endsAt ? toDateInput(e.endsAt, e.timezone) : "",
    endTime: e.endsAt ? toTimeInput(e.endsAt, e.timezone) : "",
    timezone: e.timezone,
    locationName: e.locationName ?? "",
    externalUrl: e.externalUrl ?? "",
    capacity: e.capacity !== null ? String(e.capacity) : "",
    cover: null,
  };
}

export type EventFormField =
  | "title"
  | "description"
  | "category"
  | "audience"
  | "startDate"
  | "startTime"
  | "endDate"
  | "endTime"
  | "timezone"
  | "location"
  | "link"
  | "capacity";

export type EventFormErrors = Partial<Record<EventFormField, string>>;

/** Field order, top to bottom — the first entry is what a summary shows first. */
const FIELD_ORDER: EventFormField[] = [
  "title",
  "description",
  "category",
  "audience",
  "startDate",
  "startTime",
  "endDate",
  "endTime",
  "timezone",
  "location",
  "link",
  "capacity",
];

/** Which form section each field lives in (for scrolling to the first problem). */
export const FIELD_SECTION: Record<EventFormField, "basics" | "audience" | "when" | "where"> = {
  title: "basics",
  description: "basics",
  category: "basics",
  audience: "audience",
  startDate: "when",
  startTime: "when",
  endDate: "when",
  endTime: "when",
  timezone: "when",
  location: "where",
  link: "where",
  capacity: "where",
};

/** Client-side validation — mirrors the backend's content rules, per field, in friendly words. */
export function validateEventFormFields(f: EventFormState): EventFormErrors {
  const e: EventFormErrors = {};
  if (!f.title.trim()) e.title = "Enter a title.";
  if (!f.description.trim()) e.description = "Enter a description.";
  if (!f.categoryId) e.category = "Pick a category.";
  if (f.visibilityScope === "SELECTED_COMMUNITIES" && f.communityIds.length === 0)
    e.audience = "Pick at least one community.";
  if (!isValidDate(f.startDate)) e.startDate = "Choose a start date.";
  if (!isValidTime(f.startTime)) e.startTime = "Choose a start time.";
  if (f.hasEnd) {
    if (!isValidDate(f.endDate)) e.endDate = "Choose an end date.";
    if (!isValidTime(f.endTime)) e.endTime = "Choose an end time.";
  }
  if (!isValidTimezone(f.timezone))
    e.timezone = "Choose a time zone (for example Europe/Berlin).";
  if (!e.startDate && !e.startTime && !e.timezone && f.hasEnd && !e.endDate && !e.endTime) {
    const start = zonedToUtc(f.startDate, f.startTime, f.timezone);
    const end = zonedToUtc(f.endDate, f.endTime, f.timezone);
    if (start && end && end.getTime() <= start.getTime())
      e.endTime = "The end must be after the start.";
  }
  if (f.eventMode === "IN_PERSON" && !f.locationName.trim()) {
    e.location = "Enter a location for an in-person event.";
  }
  if (f.eventMode === "ONLINE_EXTERNAL") {
    const url = f.externalUrl.trim();
    if (!url) e.link = "Enter the online event link.";
    else if (!/^https?:\/\/\S+\.\S+/i.test(url))
      e.link = "The event link must start with http:// or https://.";
  }
  if (f.capacity.trim()) {
    const cap = Number(f.capacity);
    if (!Number.isInteger(cap) || cap <= 0)
      e.capacity = "Capacity must be a positive whole number.";
  }
  return e;
}

/** The first problem, as a sentence; null when the form is valid. */
export function validateEventForm(f: EventFormState): string | null {
  const errors = validateEventFormFields(f);
  const first = FIELD_ORDER.find((k) => errors[k]);
  return first ? (errors[first] as string) : null;
}

/** The section to scroll to for the first problem, if any. */
export function firstErrorSection(errors: EventFormErrors): "basics" | "audience" | "when" | "where" | null {
  const first = FIELD_ORDER.find((k) => errors[k]);
  return first ? FIELD_SECTION[first] : null;
}

/** Thrown when the cover image can't be sent; `message` is safe to show. */
export class CoverUploadError extends Error {}

/** Plain-words reason a cover upload failed. */
export function coverFailureMessage(err: unknown): string {
  if (ApiError.isApiError(err)) {
    if (err.isNetworkError || err.code === "TIMEOUT" || err.code === "NETWORK_ERROR") {
      return "We couldn't upload the cover image because the connection dropped. Try again, or save the event without a cover for now.";
    }
    if (err.backendCode === "MEDIA_STORAGE_DISABLED") {
      return "Image uploads aren't available right now. Try again later, or remove the cover and add one afterwards.";
    }
  }
  if (err instanceof CoverUploadError) return err.message;
  return "We couldn't upload the cover image. Try again, choose another image, or remove it and add one later.";
}

/** Uploads the selected cover through the media module (purpose EVENT). */
export async function uploadCover(
  apiClient: ApiClient,
  cover: CoverSelection,
): Promise<string> {
  let file: Blob;
  try {
    const fileResponse = await fetch(cover.uri);
    file = await fileResponse.blob();
  } catch {
    throw new CoverUploadError(
      "We couldn't read that image from your phone. Choose it again, or pick a different one.",
    );
  }
  const init = await apiClient.post<{ assetId: string; uploadUrl: string }>(
    "/api/v1/media/uploads",
    {
      purpose: "EVENT",
      mimeType: cover.mimeType,
      declaredSizeBytes: file.size,
    },
    { authenticated: true },
  );
  try {
    let uploadResponse: Response;
    try {
      uploadResponse = await fetch(init.uploadUrl, {
        method: "PUT",
        body: file,
        headers: { "Content-Type": cover.mimeType },
      });
    } catch {
      throw new CoverUploadError(
        "We couldn't upload the cover image because the connection dropped. Try again, or save the event without a cover for now.",
      );
    }
    if (!uploadResponse.ok) {
      throw new CoverUploadError(
        "The image couldn't be sent. Try again, or choose a smaller image.",
      );
    }
    await apiClient.post(
      `/api/v1/media/uploads/${init.assetId}/complete`,
      { declaredSizeBytes: file.size },
      { authenticated: true },
    );
    return init.assetId;
  } catch (err) {
    apiClient
      .delete(`/api/v1/media/${init.assetId}`, { authenticated: true })
      .catch(() => {});
    throw err;
  }
}

/** Event audience modes in display order — create and edit share them. */
export const EVENT_AUDIENCE_MODES: readonly CommunityTargetingMode[] = [
  "PRIMARY_COMMUNITY",
  "ALL_SAME_ORIGIN",
  "ALL_SAME_CURRENT_COUNTRY",
  "SELECTED_COMMUNITIES",
];

/** Event-specific radio copy — the hosting community anchors every dynamic
 *  scope (the backend derives the event's country and origin from it). */
export const EVENT_AUDIENCE_LABELS: Partial<
  Record<CommunityTargetingMode, { label?: string; description?: string }>
> = {
  PRIMARY_COMMUNITY: {
    label: "Your community",
    description: "Only members of the organising community can see and join it.",
  },
  ALL_SAME_ORIGIN: {
    label: "All communities from the same origin",
    description:
      "Everyone from the organising community's origin country, wherever they live now.",
  },
  ALL_SAME_CURRENT_COUNTRY: {
    label: "All communities in the same current country",
    description: "Everyone living in the organising community's country, whatever their origin.",
  },
  SELECTED_COMMUNITIES: {
    label: "Select communities",
    description:
      "Pick one or more — the organising community is always included.",
  },
};

interface Props {
  state: EventFormState;
  onChange: (patch: Partial<EventFormState>) => void;
  /** The event's organising community, shown read-only in Audience & format.
   *  communityId is fixed at creation — UpdateEventRequest has no such field,
   *  so the form never lets it change. */
  organisingCommunity?: CommunityRef | null;
  /** The create flow owns the audience on its first step — hides the
   *  in-form visibility section to avoid a conflicting second control. */
  hideVisibilityScope?: boolean;
  /** Per-field problems to show under the inputs (empty = none). */
  errors?: EventFormErrors;
  /** Bump to scroll to the first section with a problem (after a failed Continue/Save). */
  scrollToErrorToken?: number;
  /** Why the cover image couldn't be uploaded, shown on the cover picker. */
  coverError?: string | null;
  /** An event's saved cover, shown until a new image is chosen (edit screen). */
  existingCover?: { eventId: string; coverMediaId: string } | null;
  /** The event already started: schedule, format, location and audience can't change. */
  lockSchedule?: boolean;
}

/** Which native picker is currently open, if any. */
type PickerFieldName = "startDate" | "startTime" | "endDate" | "endTime";

type SectionName = "basics" | "audience" | "when" | "where";

/** The native pickers render wall-clock values in the *device* timezone, while
 * the form stores wall-clock strings interpreted in the *event's* timezone.
 * Mapping through the device zone keeps the stored string equal to what the
 * user actually saw and chose in the picker; zonedToUtc in the submit path
 * then interprets it in the event's IANA timezone. */
const DEVICE_TZ = deviceTimezone();

/** Initial picker Date whose device-local wall-clock matches the stored string
 * (or "now" when the field is still empty). Date fields use a midday carrier
 * time to stay clear of DST edge cases at midnight. */
function pickerInitialValue(dateStr: string, timeStr: string): Date {
  const now = new Date();
  const date = isValidDate(dateStr)
    ? dateStr
    : toDateInput(now.toISOString(), DEVICE_TZ);
  const time = isValidTime(timeStr)
    ? timeStr
    : toTimeInput(now.toISOString(), DEVICE_TZ);
  return zonedToUtc(date, time, DEVICE_TZ) ?? now;
}

/** "Berlin" from "Europe/Berlin" — the part people recognise. */
function zoneCity(tz: string): string {
  return (tz.split("/").pop() ?? tz).replace(/_/g, " ");
}

const MAX_COVER_BYTES = 10 * 1024 * 1024;
const COVER_TYPES = ["image/jpeg", "image/png", "image/webp"];

export function EventForm({
  state,
  onChange,
  organisingCommunity,
  hideVisibilityScope = false,
  errors = {},
  scrollToErrorToken = 0,
  coverError = null,
  existingCover = null,
  lockSchedule = false,
}: Props) {
  const theme = useTheme();
  const { fontScale } = useWindowDimensions();
  const stackPickers = fontScale > 1.3;
  const { apiClient } = useSession();
  const [categories, setCategories] = useState<EventCategory[]>([]);
  const [picking, setPicking] = useState(false);
  const [coverNote, setCoverNote] = useState<string | null>(null);
  const [picker, setPicker] = useState<{
    field: PickerFieldName;
    value: Date;
  } | null>(null);
  const scrollRef = useRef<ScrollViewInstance>(null);
  const sectionY = useRef<Partial<Record<SectionName, number>>>({});
  const lastToken = useRef(scrollToErrorToken);

  const zoneOptions = useMemo(() => timeZoneOptions([DEVICE_TZ, state.timezone]), [state.timezone]);

  useEffect(() => {
    createEventApi(apiClient)
      .categories()
      .then((r) => setCategories(r.items))
      .catch(() => setCategories([]));
  }, [apiClient]);

  // After a failed Continue / Save, bring the first problem into view.
  useEffect(() => {
    if (scrollToErrorToken === lastToken.current) return;
    lastToken.current = scrollToErrorToken;
    const section = firstErrorSection(errors);
    const y = section ? sectionY.current[section] : undefined;
    if (y !== undefined) scrollRef.current?.scrollTo({ y: Math.max(0, y - Spacing.two), animated: true });
  }, [scrollToErrorToken, errors]);

  const recordSection = useCallback((name: SectionName, y: number) => {
    sectionY.current[name] = y;
  }, []);
  const track = (name: SectionName) => ({
    onLayout: (e: { nativeEvent: { layout: { y: number } } }) =>
      recordSection(name, e.nativeEvent.layout.y),
  });

  async function pickCover() {
    if (picking) return;
    setPicking(true);
    setCoverNote(null);
    try {
      const permission =
        await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permission.granted) {
        setCoverNote(
          permission.canAskAgain
            ? "Diasporum needs access to your photos to add a cover. You can still create the event without one."
            : "Photo access is off for Diasporum. Turn it on in Settings to add a cover, or create the event without one.",
        );
        return;
      }
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ["images"],
        allowsEditing: true,
        aspect: [16, 9],
        quality: 0.9,
      });
      if (result.canceled) return;
      const asset = result.assets[0];
      const mimeType = (asset.mimeType ?? "image/jpeg").toLowerCase();
      if (!COVER_TYPES.includes(mimeType)) {
        setCoverNote("Covers can be JPEG, PNG or WebP images. Choose a different photo.");
        return;
      }
      if (asset.fileSize && asset.fileSize > MAX_COVER_BYTES) {
        setCoverNote("That image is too large (over 10 MB). Choose a smaller one.");
        return;
      }
      onChange({
        cover: {
          uri: asset.uri,
          mimeType,
          size: asset.fileSize ?? 0,
        },
      });
    } catch {
      setCoverNote("We couldn't open your photos. Try again.");
    } finally {
      setPicking(false);
    }
  }

  // The initial picker value is computed in the press handler (not render) so
  // no impure clock access happens during rendering.
  const openPicker = (field: PickerFieldName) => {
    const isTime = field === "startTime" || field === "endTime";
    setPicker({
      field,
      value: pickerInitialValue(
        isTime
          ? field === "startTime"
            ? state.startDate
            : state.endDate
          : state[field],
        isTime ? state[field] : "12:00",
      ),
    });
  };

  // The selector's targeting model maps onto the form's scope + communityIds.
  // Country/origin ids come from the organising community (the backend makes
  // the same derivation at write time), not from the viewer's profile.
  const audienceValue = React.useMemo<CommunityTargeting | null>(() => {
    if (!organisingCommunity) return null;
    switch (state.visibilityScope) {
      case "COMMUNITY":
        return {
          mode: "PRIMARY_COMMUNITY",
          communityId: organisingCommunity.id,
        };
      case "ORIGIN":
        return organisingCommunity.originCountryId
          ? {
              mode: "ALL_SAME_ORIGIN",
              originCountryId: organisingCommunity.originCountryId,
            }
          : null;
      case "COUNTRY":
        return organisingCommunity.destinationCountryId
          ? {
              mode: "ALL_SAME_CURRENT_COUNTRY",
              destinationCountryId: organisingCommunity.destinationCountryId,
            }
          : null;
      case "SELECTED_COMMUNITIES":
        return {
          mode: "SELECTED_COMMUNITIES",
          communityIds: state.communityIds,
        };
    }
  }, [state.visibilityScope, state.communityIds, organisingCommunity]);

  const onAudienceChange = (t: CommunityTargeting) => {
    switch (t.mode) {
      case "PRIMARY_COMMUNITY":
        onChange({ visibilityScope: "COMMUNITY", communityIds: [] });
        return;
      case "ALL_SAME_ORIGIN":
        onChange({ visibilityScope: "ORIGIN", communityIds: [] });
        return;
      case "ALL_SAME_CURRENT_COUNTRY":
        onChange({ visibilityScope: "COUNTRY", communityIds: [] });
        return;
      case "SELECTED_COMMUNITIES": {
        // Keep the host in the explicit set — the backend unions it anyway,
        // and seeing it in the chips makes the audience honest.
        const host = organisingCommunity?.id;
        const ids =
          host && !t.communityIds.includes(host)
            ? [host, ...t.communityIds]
            : t.communityIds;
        onChange({
          visibilityScope: "SELECTED_COMMUNITIES",
          communityIds: ids,
        });
      }
    }
  };

  const applyPickerValue = (field: PickerFieldName, picked: Date) => {
    const iso = picked.toISOString();
    if (field === "startTime" || field === "endTime") {
      onChange({
        [field]: toTimeInput(iso, DEVICE_TZ),
      } as Partial<EventFormState>);
    } else {
      onChange({
        [field]: toDateInput(iso, DEVICE_TZ),
      } as Partial<EventFormState>);
    }
  };

  // What the chosen date and time mean, said back in the event's own zone.
  const startsAt = zonedToUtc(state.startDate, state.startTime, state.timezone);
  const endsAt = state.hasEnd ? zonedToUtc(state.endDate, state.endTime, state.timezone) : null;
  const zoneDiffers = state.timezone !== DEVICE_TZ;
  const hasCover = !!state.cover || !!existingCover;

  const lock = (children: React.ReactNode) =>
    lockSchedule ? (
      <View pointerEvents="none" style={s.locked}>
        {children}
      </View>
    ) : (
      children
    );

  return (
    <ScrollView
      ref={scrollRef}
      style={s.wrap}
      contentContainerStyle={s.content}
      showsVerticalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
    >
      {lockSchedule ? (
        <View style={[s.lockNote, { backgroundColor: theme.warningSurface }]}>
          <Ionicons name="lock-closed-outline" size={18} color={theme.warning} />
          <ThemedText style={[s.lockNoteText, { color: theme.warning }]}>
            This event has started, so the date, time, place, format and audience are locked. You can still update the
            title, description and cover, and raise the capacity.
          </ThemedText>
        </View>
      ) : null}

      <View {...track("basics")}>
        <FormSection
          icon="images-outline"
          title="Event basics"
          subtitle="Make it easy to understand at a glance."
        >
          <ThemedText style={s.label}>Cover image (optional)</ThemedText>
          <Pressable
            onPress={() => void pickCover()}
            accessibilityRole="button"
            accessibilityLabel={hasCover ? "Change cover image" : "Choose cover image"}
            style={({ pressed }) => [
              s.coverPick,
              {
                borderColor: coverError ? theme.danger : hasCover ? "transparent" : theme.border,
                backgroundColor: theme.backgroundElement,
              },
              hasCover && s.coverPickSelected,
              pressed && s.pressed,
            ]}
          >
            {hasCover ? (
              <>
                {state.cover ? (
                  <Image
                    source={{ uri: state.cover.uri }}
                    style={s.coverPreview}
                    accessibilityLabel="Selected cover image"
                  />
                ) : existingCover ? (
                  <EventCover
                    eventId={existingCover.eventId}
                    coverMediaId={existingCover.coverMediaId}
                    style={s.coverPreview}
                  />
                ) : null}
                <View style={[s.coverChangeBadge, { backgroundColor: theme.background }]}>
                  {picking ? (
                    <ActivityIndicator size="small" color={theme.primary} />
                  ) : (
                    <Ionicons name="camera-outline" size={17} color={theme.primary} />
                  )}
                  <ThemedText style={[s.coverChangeText, { color: theme.primary }]}>
                    {picking ? "Opening…" : "Change cover"}
                  </ThemedText>
                </View>
              </>
            ) : picking ? (
              <View style={s.coverInner}>
                <ActivityIndicator size="small" color={theme.primary} />
                <ThemedText style={s.coverPlaceholder} themeColor="textSecondary">
                  Opening your photo library…
                </ThemedText>
              </View>
            ) : (
              <View style={s.coverEmptyContent}>
                <View style={[s.coverIcon, { backgroundColor: theme.primarySurface }]}>
                  <Ionicons name="image-outline" size={26} color={theme.primary} />
                </View>
                <ThemedText style={s.coverTitle}>Add a cover image</ThemedText>
                <ThemedText style={s.coverSubtitle} themeColor="textSecondary">
                  A 16:9 photo helps your event stand out
                </ThemedText>
                <View style={[s.coverAction, { backgroundColor: theme.primarySurface }]}>
                  <Ionicons name="add" size={16} color={theme.primary} />
                  <ThemedText style={[s.coverActionText, { color: theme.primary }]}>Choose image</ThemedText>
                </View>
              </View>
            )}
          </Pressable>
          {state.cover ? (
            <Pressable
              onPress={() => {
                setCoverNote(null);
                onChange({ cover: null });
              }}
              accessibilityRole="button"
              accessibilityLabel="Remove cover image"
              hitSlop={8}
              style={s.coverRemove}
            >
              <Ionicons name="trash-outline" size={16} color={theme.textSecondary} />
              <ThemedText style={s.coverRemoveText} themeColor="textSecondary">
                Remove cover
              </ThemedText>
            </Pressable>
          ) : null}
          {coverError || coverNote ? (
            <View style={[s.coverProblem, { backgroundColor: theme.errorSurface }]} accessibilityRole="alert">
              <Ionicons name="alert-circle" size={18} color={theme.danger} />
              <View style={s.coverProblemCopy}>
                <ThemedText style={[s.coverProblemText, { color: theme.danger }]}>{coverError ?? coverNote}</ThemedText>
                {coverNote?.includes("Settings") ? (
                  <Pressable onPress={() => void Linking.openSettings()} accessibilityRole="button" hitSlop={8}>
                    <ThemedText style={[s.coverProblemLink, { color: theme.danger }]}>Open Settings</ThemedText>
                  </Pressable>
                ) : null}
              </View>
            </View>
          ) : null}

          <Field label="Event title" error={errors.title}>
            <Input
              value={state.title}
              onChangeText={(v) => onChange({ title: v })}
              placeholder="Ethiopian coffee night"
              accessibilityLabel="Event title"
              maxLength={200}
              invalid={!!errors.title}
            />
          </Field>

          <Field label="Description" error={errors.description}>
            <Input
              value={state.description}
              onChangeText={(v) => onChange({ description: v })}
              placeholder="What is happening, and who is it for?"
              accessibilityLabel="Description"
              multiline
              minHeight={120}
              maxLength={12000}
              invalid={!!errors.description}
            />
          </Field>

          {lock(
            <View style={s.field}>
              <ThemedText style={s.label}>Category</ThemedText>
              {needsOptionSheet(categories.length) ? (
                <OptionSheetField
                  title="Category"
                  options={categories.map((category) => ({
                    id: category.id,
                    label: category.displayName,
                  }))}
                  value={state.categoryId}
                  onChange={(categoryId) => onChange({ categoryId })}
                  clearable={false}
                />
              ) : (
                <View style={s.chipRow}>
                  {categories.map((category) => (
                    <FormChip
                      key={category.id}
                      label={category.displayName}
                      active={state.categoryId === category.id}
                      onPress={() => onChange({ categoryId: category.id })}
                    />
                  ))}
                  {categories.length === 0 && (
                    <View style={s.loadingRow}>
                      <ActivityIndicator size="small" color={theme.primary} />
                      <ThemedText style={s.hint} themeColor="textSecondary">
                        Loading categories…
                      </ThemedText>
                    </View>
                  )}
                </View>
              )}
              <FieldError text={errors.category} />
            </View>,
          )}
        </FormSection>
      </View>

      <View {...track("audience")}>
        {lock(
          <FormSection
            icon="earth-outline"
            title="Audience & format"
            subtitle="Choose who can join and how you will meet."
          >
            {organisingCommunity ? (
              <View style={s.field}>
                <ThemedText style={s.label}>Organising community</ThemedText>
                <CommunityListItem community={organisingCommunity} selected />
                <ThemedText style={s.hint} themeColor="textSecondary">
                  The community where this event is organised — it can{`'`}t be changed after creation.
                </ThemedText>
              </View>
            ) : null}

            {!hideVisibilityScope ? (
              <View style={s.field}>
                <ThemedText style={s.label}>Who can see this event?</ThemedText>
                {organisingCommunity ? (
                  <CommunityAudienceSelector
                    value={audienceValue}
                    onChange={onAudienceChange}
                    modes={EVENT_AUDIENCE_MODES}
                    primaryCommunityId={organisingCommunity.id}
                    labels={EVENT_AUDIENCE_LABELS}
                    pickerTitle="Choose communities"
                  />
                ) : (
                  <View style={s.loadingRow}>
                    <ActivityIndicator size="small" color={theme.primary} />
                  </View>
                )}
                <FieldError text={errors.audience} />
              </View>
            ) : null}

            {state.visibilityScope === "COUNTRY" ? (
              <View style={s.field}>
                <View style={s.publicRow}>
                  <View style={s.publicText}>
                    <ThemedText style={s.label}>Show on the Diasporum website</ThemedText>
                    <ThemedText style={s.hint} themeColor="textSecondary">
                      Anyone can find this event on the Diasporum website without an account. Visitors see the venue
                      name, your organiser name and how many people are going, never who is going.
                    </ThemedText>
                  </View>
                  <Switch
                    value={state.publicListing}
                    onValueChange={(v) => onChange({ publicListing: v })}
                    accessibilityLabel="Show this event on the Diasporum website"
                    trackColor={{ true: theme.primary, false: theme.border }}
                    thumbColor={theme.staticWhite}
                  />
                </View>
              </View>
            ) : null}

            <View style={[s.divider, { backgroundColor: theme.border }]} />

            <View style={s.field}>
              <ThemedText style={s.label}>Event format</ThemedText>
              <View style={s.chipRow}>
                <FormChip
                  icon="location-outline"
                  label="In person"
                  active={state.eventMode === "IN_PERSON"}
                  onPress={() => onChange({ eventMode: "IN_PERSON" })}
                />
                <FormChip
                  icon="videocam-outline"
                  label="Online (external)"
                  active={state.eventMode === "ONLINE_EXTERNAL"}
                  onPress={() => onChange({ eventMode: "ONLINE_EXTERNAL" })}
                />
              </View>
              <ThemedText style={s.hint} themeColor="textSecondary">
                {state.eventMode === "IN_PERSON"
                  ? "People meet at a place you name below."
                  : "People join through a link you share (Zoom, Meet, YouTube…). Diasporum doesn't host the call."}
              </ThemedText>
            </View>
          </FormSection>,
        )}
      </View>

      <View {...track("when")}>
        {lock(
          <FormSection
            icon="calendar-outline"
            title="Date & time"
            subtitle="When should people show up?"
          >
            <ThemedText style={s.label}>Starts</ThemedText>
            <View style={[s.dateTimeRow, stackPickers && s.dateTimeStack]}>
              <PickerField
                label="Start date"
                value={state.startDate}
                placeholder="Choose date"
                icon="calendar-outline"
                onPress={() => openPicker("startDate")}
                invalid={!!errors.startDate}
              />
              <PickerField
                label="Start time"
                value={state.startTime}
                placeholder="Choose time"
                icon="time-outline"
                onPress={() => openPicker("startTime")}
                invalid={!!errors.startTime}
              />
            </View>
            <FieldError text={errors.startDate ?? errors.startTime} />

            <Pressable
              onPress={() => onChange({ hasEnd: !state.hasEnd })}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: state.hasEnd }}
              accessibilityLabel="Event has an end time"
              style={({ pressed }) => [
                s.endToggleRow,
                { backgroundColor: theme.backgroundElement },
                pressed && s.pressed,
              ]}
            >
              <View style={s.checkboxRow}>
                <Ionicons
                  name={state.hasEnd ? "checkbox" : "square-outline"}
                  size={21}
                  color={state.hasEnd ? theme.primary : theme.textSecondary}
                />
                <View style={s.endToggleCopy}>
                  <ThemedText style={s.checkboxText}>Add an end time</ThemedText>
                  <ThemedText style={s.hint} themeColor="textSecondary">
                    Let guests know when the event finishes
                  </ThemedText>
                </View>
              </View>
              <Ionicons
                name={state.hasEnd ? "chevron-up" : "chevron-down"}
                size={17}
                color={theme.textSecondary}
              />
            </Pressable>

            {state.hasEnd && (
              <>
                <View style={[s.dateTimeRow, stackPickers && s.dateTimeStack]}>
                  <PickerField
                    label="End date"
                    value={state.endDate}
                    placeholder="Choose date"
                    icon="calendar-outline"
                    onPress={() => openPicker("endDate")}
                    invalid={!!errors.endDate}
                  />
                  <PickerField
                    label="End time"
                    value={state.endTime}
                    placeholder="Choose time"
                    icon="time-outline"
                    onPress={() => openPicker("endTime")}
                    invalid={!!errors.endTime}
                  />
                </View>
                <FieldError text={errors.endDate ?? errors.endTime} />
              </>
            )}

            {picker !== null && (
              <DateTimePicker
                mode={
                  picker.field === "startTime" || picker.field === "endTime"
                    ? "time"
                    : "date"
                }
                value={picker.value}
                onChange={(event, picked) => {
                  const field = picker.field;
                  setPicker(null);
                  if (!picked || event.type === "dismissed") return;
                  applyPickerValue(field, picked);
                }}
              />
            )}

            <SelectField
              label="Timezone"
              value={state.timezone}
              options={zoneOptions}
              onChange={(timezone) => onChange({ timezone })}
              placeholder="Choose a time zone"
              modalTitle="Timezone"
              searchPlaceholder="Search city, region or GMT offset"
              leadingIcon="globe-outline"
              hint="Dates and times are interpreted in this timezone."
            />
            <FieldError text={errors.timezone} />

            {startsAt ? (
              <View
                style={[s.whenSummary, { backgroundColor: theme.primarySurface }]}
                accessibilityLabel="When your event happens"
              >
                <Ionicons name="time-outline" size={18} color={theme.primary} />
                <View style={s.whenSummaryCopy}>
                  <ThemedText style={s.whenSummaryText}>
                    Starts {formatEventDate(startsAt.toISOString(), state.timezone)}
                    {endsAt ? `, ends ${formatEventDate(endsAt.toISOString(), state.timezone)}` : ""} (
                    {zoneCity(state.timezone)} time)
                  </ThemedText>
                  {zoneDiffers ? (
                    <ThemedText style={s.hint} themeColor="textSecondary">
                      Your phone is on {zoneCity(DEVICE_TZ)} time. Guests see this event in {zoneCity(state.timezone)}{" "}
                      time too, so double-check the clock.
                    </ThemedText>
                  ) : null}
                </View>
              </View>
            ) : null}
          </FormSection>,
        )}
      </View>

      <View {...track("where")}>
        <FormSection
          icon={state.eventMode === "IN_PERSON" ? "location-outline" : "link-outline"}
          title="Location & capacity"
          subtitle="Finish with the practical details."
        >
          {lock(
            state.eventMode === "IN_PERSON" ? (
              <Field label="Venue or meeting point" error={errors.location}>
                <Input
                  value={state.locationName}
                  onChangeText={(v) => onChange({ locationName: v })}
                  placeholder="Community hall, Berlin"
                  accessibilityLabel="Venue or meeting point"
                  maxLength={200}
                  invalid={!!errors.location}
                />
                <ThemedText style={s.hint} themeColor="textSecondary">
                  Add the name and the town so people can find it, for example {`"`}St Mary{`'`}s Hall, Leeds{`"`}.
                </ThemedText>
              </Field>
            ) : (
              <Field label="Online event link" error={errors.link}>
                <Input
                  value={state.externalUrl}
                  onChangeText={(v) => onChange({ externalUrl: v })}
                  placeholder="https://meet.example.com/room"
                  accessibilityLabel="Online event link"
                  autoCapitalize="none"
                  autoCorrect={false}
                  keyboardType="url"
                  maxLength={2000}
                  invalid={!!errors.link}
                />
                <ThemedText style={s.hint} themeColor="textSecondary">
                  Anyone who can see the event can open this link, so use one you are happy to share.
                </ThemedText>
              </Field>
            ),
          )}

          <Field label="Capacity (optional)" error={errors.capacity}>
            <Input
              value={state.capacity}
              onChangeText={(v) => onChange({ capacity: v.replace(/[^0-9]/g, "") })}
              placeholder="Unlimited"
              accessibilityLabel="Capacity"
              keyboardType="number-pad"
              invalid={!!errors.capacity}
            />
            <View style={s.hintRow}>
              <Ionicons name="people-outline" size={15} color={theme.textSecondary} />
              <ThemedText style={[s.hint, s.hintFlex]} themeColor="textSecondary">
                When full, new RSVPs automatically join the waitlist, and move up if someone drops out.
              </ThemedText>
            </View>
          </Field>
        </FormSection>
      </View>
    </ScrollView>
  );
}

function FieldError({ text }: { text?: string | null }) {
  const theme = useTheme();
  if (!text) return null;
  return (
    <ThemedText
      style={[s.fieldError, { color: theme.danger }]}
      accessibilityRole="alert"
      accessibilityLiveRegion="polite"
    >
      {text}
    </ThemedText>
  );
}

function FormSection({
  icon,
  title,
  subtitle,
  children,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  title: string;
  subtitle: string;
  children: React.ReactNode;
}) {
  const theme = useTheme();
  return (
    <View
      style={[
        s.section,
        { backgroundColor: theme.background, borderColor: theme.border },
      ]}
    >
      <View style={s.sectionHeader}>
        <View
          style={[s.sectionIcon, { backgroundColor: theme.primarySurface }]}
        >
          <Ionicons name={icon} size={20} color={theme.primary} />
        </View>
        <View style={s.sectionHeaderCopy}>
          <ThemedText style={s.sectionTitle}>{title}</ThemedText>
          <ThemedText style={s.sectionSubtitle} themeColor="textSecondary">
            {subtitle}
          </ThemedText>
        </View>
      </View>
      {children}
    </View>
  );
}

function Field({
  label,
  error,
  children,
}: {
  label: string;
  error?: string | null;
  children: React.ReactNode;
}) {
  return (
    <View style={s.field}>
      <ThemedText style={s.label}>{label}</ThemedText>
      {children}
      <FieldError text={error} />
    </View>
  );
}

function Input(props: {
  value: string;
  onChangeText: (v: string) => void;
  placeholder: string;
  multiline?: boolean;
  minHeight?: number;
  maxLength?: number;
  autoCapitalize?: "none" | "sentences" | "words" | "characters";
  autoCorrect?: boolean;
  keyboardType?: "default" | "url" | "number-pad";
  accessibilityLabel?: string;
  invalid?: boolean;
}) {
  const theme = useTheme();
  const [focused, setFocused] = useState(false);
  return (
    <TextInput
      value={props.value}
      onChangeText={props.onChangeText}
      placeholder={props.placeholder}
      placeholderTextColor={theme.textSecondary}
      selectionColor={theme.primary}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      style={[
        s.input,
        {
          color: theme.text,
          borderColor: props.invalid ? theme.danger : focused ? theme.primary : theme.border,
          backgroundColor: focused ? theme.background : theme.backgroundElement,
        },
        props.multiline && {
          minHeight: props.minHeight ?? 120,
          textAlignVertical: "top",
        },
      ]}
      accessibilityLabel={props.accessibilityLabel}
      multiline={props.multiline}
      maxLength={props.maxLength}
      autoCapitalize={props.autoCapitalize ?? "sentences"}
      autoCorrect={props.autoCorrect ?? true}
      keyboardType={props.keyboardType ?? "default"}
    />
  );
}

function PickerField({
  label,
  value,
  placeholder,
  icon,
  onPress,
  invalid = false,
}: {
  label: string;
  value: string;
  placeholder: string;
  icon: keyof typeof Ionicons.glyphMap;
  onPress: () => void;
  invalid?: boolean;
}) {
  const theme = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => [
        s.pickerField,
        { borderColor: invalid ? theme.danger : theme.border, backgroundColor: theme.backgroundElement },
        pressed && s.pressed,
      ]}
    >
      <View style={[s.pickerIcon, { backgroundColor: theme.primarySurface }]}>
        <Ionicons name={icon} size={17} color={theme.primary} />
      </View>
      <View style={s.pickerCopy}>
        <ThemedText style={s.pickerCaption} themeColor="textSecondary">
          {label}
        </ThemedText>
        <ThemedText
          style={[s.pickerValue, !value && { color: theme.textSecondary }]}
          numberOfLines={2}
        >
          {value || placeholder}
        </ThemedText>
      </View>
    </Pressable>
  );
}

function FormChip({
  icon,
  label,
  active,
  onPress,
}: {
  icon?: keyof typeof Ionicons.glyphMap;
  label: string;
  active: boolean;
  onPress: () => void;
}) {
  const theme = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected: active }}
      style={({ pressed }) => [
        s.chip,
        {
          backgroundColor: active
            ? theme.primarySurface
            : theme.backgroundElement,
          borderColor: active ? theme.primary : theme.border,
        },
        pressed && s.pressed,
      ]}
    >
      {icon && (
        <Ionicons
          name={icon}
          size={15}
          color={active ? theme.primary : theme.textSecondary}
        />
      )}
      <ThemedText style={[s.chipText, active && { color: theme.primary }]}>
        {label}
      </ThemedText>
    </Pressable>
  );
}

const s = StyleSheet.create({
  wrap: { flex: 1 },
  content: {
    padding: Spacing.three,
    paddingTop: Spacing.two,
    paddingBottom: Spacing.six,
    gap: Spacing.three,
  },
  pressed: { opacity: 0.72 },
  section: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: BorderRadius.lg,
    padding: Spacing.three,
    gap: Spacing.three,
  },
  sectionHeader: { flexDirection: "row", alignItems: "center", gap: 10 },
  sectionIcon: {
    width: 38,
    height: 38,
    borderRadius: 13,
    alignItems: "center",
    justifyContent: "center",
  },
  sectionHeaderCopy: { flex: 1 },
  sectionTitle: { fontSize: 16, lineHeight: 21, fontWeight: "800" },
  sectionSubtitle: { fontSize: 12, lineHeight: 17, marginTop: 1 },
  label: { fontSize: 12, lineHeight: 17, fontWeight: "700" },
  field: { gap: Spacing.two },
  input: {
    minHeight: 52,
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 13,
    fontSize: 15,
    lineHeight: 20,
  },
  dateTimeRow: { flexDirection: "row", gap: 10 },
  dateTimeStack: { flexDirection: "column" },
  locked: { opacity: 0.55 },
  lockNote: { flexDirection: "row", alignItems: "flex-start", gap: Spacing.two, padding: Spacing.three, borderRadius: BorderRadius.md },
  lockNoteText: { flex: 1, fontSize: 13, lineHeight: 18, fontWeight: "600" },
  fieldError: { fontSize: 12, lineHeight: 17, fontWeight: "600" },
  whenSummary: { flexDirection: "row", alignItems: "flex-start", gap: Spacing.two, padding: Spacing.three, borderRadius: BorderRadius.md },
  whenSummaryCopy: { flex: 1, gap: 2 },
  whenSummaryText: { fontSize: 13, lineHeight: 19, fontWeight: "700" },
  coverRemove: { flexDirection: "row", alignItems: "center", gap: 6, alignSelf: "flex-start", minHeight: 36 },
  coverRemoveText: { fontSize: 13, lineHeight: 18, fontWeight: "600" },
  coverProblem: { flexDirection: "row", alignItems: "flex-start", gap: Spacing.two, padding: Spacing.three, borderRadius: BorderRadius.md },
  coverProblemCopy: { flex: 1, gap: 4 },
  coverProblemText: { fontSize: 13, lineHeight: 18, fontWeight: "600" },
  coverProblemLink: { fontSize: 13, lineHeight: 18, fontWeight: "800", textDecorationLine: "underline" },
  pickerField: {
    flex: 1,
    minHeight: 70,
    borderWidth: 1,
    borderRadius: 14,
    padding: 10,
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.two,
  },
  pickerIcon: {
    width: 32,
    height: 32,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  pickerCopy: { flex: 1 },
  pickerCaption: { fontSize: 10, lineHeight: 14, fontWeight: "600" },
  pickerValue: {
    fontSize: 13,
    lineHeight: 18,
    fontWeight: "700",
    marginTop: 2,
  },
  chipRow: { flexDirection: "row", flexWrap: "wrap", gap: Spacing.two },
  chip: {
    minHeight: 40,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    borderWidth: 1,
    borderRadius: BorderRadius.full,
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  chipText: { fontSize: 13, lineHeight: 18, fontWeight: "700", flexShrink: 1 },
  divider: { height: StyleSheet.hairlineWidth, width: "100%" },
  coverPick: {
    minHeight: 190,
    borderWidth: 1.5,
    borderStyle: "dashed",
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
  },
  coverPickSelected: { borderWidth: 0, borderStyle: "solid" },
  coverPreview: { width: "100%", aspectRatio: 16 / 9, borderRadius: 0 },
  coverChangeBadge: {
    position: "absolute",
    right: 12,
    bottom: 12,
    minWidth: 126,
    height: 38,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingHorizontal: 12,
    borderRadius: BorderRadius.full,
    shadowColor: StaticColors.black,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.16,
    shadowRadius: 6,
    elevation: 3,
  },
  coverChangeText: { fontSize: 12, lineHeight: 16, fontWeight: "800" },
  coverInner: {
    alignItems: "center",
    justifyContent: "center",
    gap: Spacing.three,
    padding: Spacing.four,
  },
  coverEmptyContent: { alignItems: "center", padding: Spacing.four },
  coverIcon: {
    width: 52,
    height: 52,
    borderRadius: BorderRadius.lg,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: Spacing.two,
  },
  coverTitle: { fontSize: 16, lineHeight: 21, fontWeight: "800" },
  coverSubtitle: { fontSize: 12, lineHeight: 17, marginTop: 3 },
  coverPlaceholder: { fontSize: 13, lineHeight: 18, textAlign: "center" },
  coverAction: {
    minHeight: 34,
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    marginTop: Spacing.three,
    paddingHorizontal: 12,
    borderRadius: BorderRadius.full,
  },
  coverActionText: { fontSize: 12, lineHeight: 16, fontWeight: "800" },
  loadingRow: { flexDirection: "row", alignItems: "center", gap: Spacing.two },
  endToggleRow: {
    minHeight: 64,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: Spacing.two,
    padding: 12,
    borderRadius: 14,
  },
  checkboxRow: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  endToggleCopy: { flex: 1 },
  checkboxText: { fontSize: 14, lineHeight: 20, fontWeight: "700" },
  hint: { fontSize: 11, lineHeight: 16 },
  publicRow: { flexDirection: "row", alignItems: "center", gap: Spacing.three },
  publicText: { flex: 1, gap: 2 },
  hintFlex: { flex: 1 },
  hintRow: { flexDirection: "row", alignItems: "flex-start", gap: 6 },
});

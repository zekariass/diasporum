/**
 * CreativeEditorForm — reusable editor for one dedicated or promoted-content
 * creative. The standalone creative route and the campaign-creation wizard
 * both use this component so media validation and the live preview stay in
 * sync. Backend validation remains authoritative.
 */

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import * as ImagePicker from "expo-image-picker";

import { ThemedText } from "@/components/themed-text";
import { useSession } from "@/core/session/session-provider";
import { getMediaUrl } from "@/features/feed/utils/media-cache";
import { useTheme } from "@/hooks/use-theme";
import { ErrorState } from "@/shared/components/error-state";
import { FormInput } from "@/shared/components/form-input";
import { PrimaryButton } from "@/shared/components/primary-button";
import { uploadMedia } from "@/shared/services/media-upload";
import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import { ChipGroup, Section, type IconName } from "./ads-ui";
import { AssetRoleTile } from "./creative-asset-tiles";
import { OptionPickerModal } from "./option-picker-modal";
import { SponsoredCard } from "./sponsored-card";
import { useAdvertiserApi } from "../hooks/use-advertiser-api";
import { PROMOTABLE_SOURCES, type PromotableSourceType } from "../services/advertiser-api";
import type {
  AssetRole,
  CallToActionView,
  CampaignView,
  CreativeType,
  CreativeView,
  PickOption,
  PlacementView,
} from "../types/advertiser-types";
import type { AdSlot } from "../types/ads-types";
import { friendlyAdsMessage } from "../utils/ads-errors";
import { sourceIcon } from "../utils/ad-labels";
import {
  emptyCreativeForm,
  FORMAT_LABELS,
  formFromCreative,
  MAX_ASSETS,
  placeableFormats,
  rolesForFormat,
  toCreativeInput,
  validateCreativeForm,
  type CreativeFormErrors,
  type CreativeFormState,
} from "../utils/creative-form";

const NO_CTA = "__none__";
const HEADLINE_MAX = 300;
const TEXT_MAX = 2000;

const FORMAT_ICONS: Record<string, IconName> = {
  NATIVE_CARD: "newspaper-outline",
  BANNER: "albums-outline",
  INTERSTITIAL: "phone-portrait-outline",
  CAROUSEL: "images-outline",
  VIDEO: "videocam-outline",
};

const TYPE_CARDS: { value: CreativeType; title: string; text: string; icon: IconName }[] = [
  {
    value: "DEDICATED",
    title: "Sponsored post",
    text: "Your own headline, text, image and link.",
    icon: "megaphone-outline",
  },
  {
    value: "PROMOTED_CONTENT",
    title: "Promote content",
    text: "Show one of your published posts or listings; tapping opens it.",
    icon: "pricetag-outline",
  },
];

function counter(value: string, max: number): string {
  return `${value.length}/${max}`;
}

export function CreativeEditorForm({
  campaign,
  creative = null,
  submitLabel,
  onSaved,
}: {
  campaign: CampaignView;
  creative?: CreativeView | null;
  submitLabel?: string;
  onSaved: (creative: CreativeView) => void;
}) {
  const api = useAdvertiserApi();
  const { apiClient, session } = useSession();
  const theme = useTheme();
  const creativeId = creative?.id ?? null;

  const [catalogue, setCatalogue] = useState<PlacementView[] | null>(null);
  const [ctas, setCtas] = useState<CallToActionView[]>([]);
  const [form, setForm] = useState<CreativeFormState>(() =>
    creative ? formFromCreative(creative) : emptyCreativeForm(""),
  );
  const [errors, setErrors] = useState<CreativeFormErrors>({});
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState<AssetRole | null>(null);
  const [pickingSource, setPickingSource] = useState(false);
  /** Signed URLs for saved assets (fresh uploads carry a local previewUri). */
  const [resolved, setResolved] = useState<Record<string, string>>({});

  const loadReference = useCallback(async () => {
    setLoadError(null);
    try {
      const [placements, actions] = await Promise.all([
        api.placements(),
        api.callToActions().catch(() => ({ items: [] as CallToActionView[] })),
      ]);
      setCatalogue(placements.items);
      setCtas(actions.items);
    } catch (e) {
      setLoadError(friendlyAdsMessage(e, "We couldn't load the creative editor."));
    }
  }, [api]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadReference();
  }, [loadReference]);

  const formats = useMemo(
    () => (catalogue ? placeableFormats(campaign.placements, catalogue) : []),
    [campaign.placements, catalogue],
  );

  // New creatives use the first placement-compatible format until the user
  // explicitly picks another one; no state write is needed for that fallback.
  const selectedFormat = form.format || formats[0] || "";

  // Saved assets only have a media id in older responses: resolve signed URLs
  // so the tiles and live preview show the real image and logo.
  const unresolvedKey =
    form.assets
      .filter((a) => !a.previewUri && a.role !== "PRIMARY_VIDEO" && !resolved[a.mediaId])
      .map((a) => a.mediaId)
      .join(",") || "";
  useEffect(() => {
    if (!unresolvedKey) return;
    let cancelled = false;
    for (const mediaId of unresolvedKey.split(",")) {
      getMediaUrl(apiClient, mediaId)
        .then((url) => {
          if (!cancelled) setResolved((r) => ({ ...r, [mediaId]: url }));
        })
        .catch(() => {});
    }
    return () => {
      cancelled = true;
    };
  }, [apiClient, unresolvedKey]);

  // Existing promoted listing: look up its title for display.
  const sourceKey = !form.sourceLabel ? `${form.sourceType}:${form.sourceId}` : null;
  useEffect(() => {
    if (!sourceKey || !form.sourceType || !form.sourceId) return;
    let cancelled = false;
    const wanted = form.sourceId;
    api
      .ownListings(form.sourceType as PromotableSourceType, campaign.businessAccountId)
      .then((items) => {
        const hit = items.find((i) => i.id === wanted);
        if (!cancelled && hit) setForm((f) => ({ ...f, sourceLabel: hit.label }));
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api, sourceKey, campaign.businessAccountId]);

  const update = useCallback((patch: Partial<CreativeFormState>) => {
    setForm((f) => ({ ...f, ...patch }));
    setErrors((e) => {
      const next = { ...e };
      for (const key of Object.keys(patch)) delete next[key as keyof CreativeFormState];
      if ("sourceType" in patch || "sourceId" in patch) delete next.sourceId;
      return next;
    });
  }, []);

  const sourceType = form.sourceType ?? null;
  const advertiserAccountId = campaign.businessAccountId ?? null;
  const loadListings = useCallback(
    () =>
      sourceType
        ? api.ownListings(sourceType as PromotableSourceType, advertiserAccountId)
        : Promise.resolve([] as PickOption[]),
    [api, sourceType, advertiserAccountId],
  );

  const pickFile = async (role: AssetRole) => {
    if (uploading) return;
    setSaveError(null);
    const video = role === "PRIMARY_VIDEO";
    try {
      const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permission.granted) {
        setSaveError("Allow photo library access to add images.");
        return;
      }
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: video ? ["videos"] : ["images"],
        allowsEditing: !video && role !== "CAROUSEL_IMAGE",
        aspect: role === "LOGO" ? [1, 1] : role === "THUMBNAIL" ? [16, 9] : [1.91, 1],
        quality: 0.85,
      });
      if (result.canceled) return;
      const asset = result.assets[0];
      setUploading(role);
      const mimeType = (asset.mimeType ?? (video ? "video/mp4" : "image/jpeg")).toLowerCase();
      const mediaId = await uploadMedia(
        apiClient,
        { uri: asset.uri, mimeType, fileName: asset.fileName ?? undefined },
        "AD_CREATIVE",
      );
      setForm((f) => {
        // One main image/video/logo/thumbnail; carousel images accumulate.
        const kept = role === "CAROUSEL_IMAGE" ? f.assets : f.assets.filter((a) => a.role !== role);
        return {
          ...f,
          assets: [...kept, { mediaId, role, previewUri: video ? undefined : asset.uri }],
        };
      });
      setErrors((e) => ({ ...e, assets: undefined }));
    } catch (e) {
      setSaveError(friendlyAdsMessage(e, "That file couldn't be uploaded. Please try another."));
    } finally {
      setUploading(null);
    }
  };

  const save = async () => {
    const formToSave = { ...form, format: selectedFormat };
    const found = validateCreativeForm(formToSave);
    if (!formats.includes(selectedFormat))
      found.format = "Choose a format that matches one of the campaign's placements.";
    setErrors(found);
    setSaveError(null);
    if (Object.values(found).some(Boolean)) {
      setSaveError("Check the highlighted fields.");
      return;
    }
    setSaving(true);
    try {
      const input = toCreativeInput(formToSave);
      const saved = creativeId
        ? await api.updateCreative(creativeId, input)
        : await api.addCreative(campaign.id, input);
      onSaved(saved);
    } catch (e) {
      setSaveError(friendlyAdsMessage(e, "We couldn't save this creative. Please try again."));
    } finally {
      setSaving(false);
    }
  };

  if (loadError) {
    return (
      <View style={styles.state}>
        <ErrorState message={loadError} onRetry={loadReference} />
      </View>
    );
  }
  if (!catalogue) {
    return <ActivityIndicator accessibilityLabel="Loading creative editor" color={theme.primary} />;
  }

  const promoted = form.creativeType === "PROMOTED_CONTENT";
  const roles = rolesForFormat(selectedFormat);
  const uriOf = (a: { mediaId: string; previewUri?: string }) =>
    a.previewUri ?? resolved[a.mediaId] ?? null;
  const preview: AdSlot = {
    // Previews are never reported, so they carry no serve token.
    serveToken: "",
    campaignId: campaign.id,
    creativeId: creativeId ?? "preview",
    placementCode: campaign.placements[0] ?? "FEED_NATIVE",
    communityId: "",
    format: selectedFormat,
    advertiserName: campaign.businessAccountId
      ? "Your business"
      : (session?.profile?.displayName ?? session?.profile?.username ?? "You"),
    headline: form.headline.trim() || (promoted ? form.sourceLabel : null) || "Your headline",
    primaryText: form.primaryText.trim() || null,
    description: form.description.trim() || null,
    callToActionCode: form.callToActionCode,
    callToActionLabel: ctas.find((c) => c.code === form.callToActionCode)?.label ?? null,
    callToActionUrl: form.callToActionUrl.trim() || null,
    sourceType: promoted ? form.sourceType : null,
    sourceId: promoted ? form.sourceId : null,
    assets: form.assets.map((a, i) => ({
      mediaId: a.mediaId,
      role: a.role,
      displayOrder: i,
      url: uriOf(a),
    })),
    attributes: {},
    engagementPostId: form.sourceType === "FEED_POST" && promoted ? form.sourceId : null,
  };
  const feedPreview = preview.placementCode.startsWith("FEED_");
  const sourceLabel = PROMOTABLE_SOURCES.find((s) => s.type === form.sourceType)?.label;
  const sourceNoun = form.sourceType === "FEED_POST" ? "post" : "listing";
  const buttonLabel = submitLabel ?? (creativeId ? "Save creative" : "Add creative");

  return (
    <View style={styles.root}>
      {creative?.status === "APPROVED" ? (
        <View style={[styles.notice, { backgroundColor: theme.warningSurface }]}
        >
          <Ionicons name="information-circle" size={18} color={theme.warning} />
          <ThemedText style={[styles.small, styles.flex]}>
            This creative is approved. Saving changes sends it back to review, and it stops showing
            until it&apos;s approved again.
          </ThemedText>
        </View>
      ) : null}

      <Section title="What are you creating?" icon="sparkles-outline">
        <View style={styles.typeCards}>
          {TYPE_CARDS.map((type) => {
            const on = form.creativeType === type.value;
            return (
              <Pressable
                key={type.value}
                onPress={() => update({ creativeType: type.value })}
                accessibilityRole="button"
                accessibilityState={{ selected: on }}
                accessibilityLabel={type.title}
                style={[
                  styles.typeCard,
                  {
                    borderColor: on ? theme.primary : theme.border,
                    backgroundColor: on ? theme.primarySurface : theme.background,
                  },
                ]}
              >
                <View style={styles.typeTop}>
                  <View
                    style={[
                      styles.typeIcon,
                      { backgroundColor: on ? theme.primary : theme.backgroundElement },
                    ]}
                  >
                    <Ionicons
                      name={type.icon}
                      size={18}
                      color={on ? theme.onPrimary : theme.textSecondary}
                    />
                  </View>
                  <Ionicons
                    name={on ? "radio-button-on" : "radio-button-off"}
                    size={20}
                    color={on ? theme.primary : theme.border}
                  />
                </View>
                <ThemedText style={styles.typeTitle}>{type.title}</ThemedText>
                <ThemedText style={styles.small} themeColor="textSecondary">
                  {type.text}
                </ThemedText>
              </Pressable>
            );
          })}
        </View>
        <FormInput
          label="Creative name (only you see this)"
          value={form.name}
          onChangeText={(name) => update({ name })}
          error={errors.name}
          maxLength={200}
          placeholder="e.g. Spring offer — square image"
          required
        />
      </Section>

      <Section title="Format" icon="grid-outline" error={errors.format}>
        {formats.length === 0 ? (
          <ThemedText style={styles.small} themeColor="textSecondary">
            The campaign has no placements yet. Choose placements before creating a creative.
          </ThemedText>
        ) : (
          <ChipGroup
            accessibilityLabel="Creative format"
            options={formats.map((format) => ({
              value: format,
              label: FORMAT_LABELS[format] ?? format,
              icon: FORMAT_ICONS[format] ?? "square-outline",
            }))}
            selected={[selectedFormat]}
            onToggle={(format) => update({ format })}
          />
        )}
      </Section>

      {promoted ? (
        <Section
          title="Content to promote"
          subtitle="Must be published and openable by the audience when you submit. A community post can only be boosted inside its own community."
          icon="pricetag-outline"
          error={errors.sourceId}
        >
          <ChipGroup
            accessibilityLabel="Content type"
            options={PROMOTABLE_SOURCES.map((source) => ({
              value: source.type as string,
              label: source.label,
              icon: sourceIcon(source.type),
            }))}
            selected={form.sourceType ? [form.sourceType] : []}
            onToggle={(next) => update({ sourceType: next, sourceId: null, sourceLabel: null })}
          />
          {form.sourceType ? (
            <Pressable
              onPress={() => setPickingSource(true)}
              accessibilityRole="button"
              accessibilityLabel={`Choose ${sourceNoun}`}
              style={({ pressed }) => [
                styles.pickRow,
                {
                  borderColor: form.sourceId ? theme.primary : theme.border,
                  backgroundColor: theme.backgroundElement,
                },
                pressed && styles.pressed,
              ]}
            >
              <View style={[styles.pickIcon, { backgroundColor: theme.primarySurface }]}
              >
                <Ionicons name={sourceIcon(form.sourceType)} size={18} color={theme.primary} />
              </View>
              <View style={styles.flex}>
                <ThemedText style={styles.pickCaption} themeColor="textSecondary">
                  {sourceLabel ?? "Listing"}
                </ThemedText>
                <ThemedText style={styles.pickValue} numberOfLines={1}>
                  {form.sourceId
                    ? (form.sourceLabel ?? `Selected ${sourceNoun}`)
                    : `Choose a ${sourceNoun}`}
                </ThemedText>
              </View>
              <ThemedText style={[styles.pickAction, { color: theme.primary }]}>
                {form.sourceId ? "Change" : "Choose"}
              </ThemedText>
            </Pressable>
          ) : null}
        </Section>
      ) : null}

      <Section title="Ad copy" icon="text-outline">
        <FormInput
          label={promoted ? "Headline (optional)" : "Headline"}
          value={form.headline}
          onChangeText={(headline) => update({ headline })}
          error={errors.headline}
          maxLength={HEADLINE_MAX}
          placeholder={promoted ? "Uses the listing title if empty" : "A short, clear promise"}
          hint={`About 40 characters shows in full · ${counter(form.headline, HEADLINE_MAX)}`}
          required={!promoted}
        />
        <FormInput
          label="Text (optional)"
          value={form.primaryText}
          onChangeText={(primaryText) => update({ primaryText })}
          error={errors.primaryText}
          multiline
          maxLength={TEXT_MAX}
          placeholder="Shown above the image"
          hint={counter(form.primaryText, TEXT_MAX)}
        />
        <FormInput
          label="Description (optional)"
          value={form.description}
          onChangeText={(description) => update({ description })}
          error={errors.description}
          maxLength={TEXT_MAX}
          placeholder="Shown under the headline"
          hint={counter(form.description, TEXT_MAX)}
        />
        <FormInput
          label="Language (optional)"
          value={form.languageCode}
          onChangeText={(languageCode) => update({ languageCode })}
          error={errors.languageCode}
          placeholder="en"
          hint="Language code such as en or am-ET."
          autoCapitalize="none"
          autoCorrect={false}
        />
      </Section>

      <Section title="Button" icon="hand-left-outline">
        <ChipGroup
          accessibilityLabel="Call to action"
          options={[
            { value: NO_CTA, label: "Default" },
            ...ctas.map((cta) => ({ value: cta.code, label: cta.label })),
          ]}
          selected={[form.callToActionCode ?? NO_CTA]}
          onToggle={(code) => update({ callToActionCode: code === NO_CTA ? null : code })}
        />
        {!promoted ? (
          <FormInput
            label="Link"
            value={form.callToActionUrl}
            onChangeText={(callToActionUrl) => update({ callToActionUrl })}
            error={errors.callToActionUrl}
            placeholder="https://"
            hint="Must start with https://"
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="url"
          />
        ) : null}
      </Section>

      <Section
        title="Images"
        subtitle={`JPEG, PNG or WebP${roles.includes("PRIMARY_VIDEO") ? ", or an MP4 video" : ""}. Up to ${MAX_ASSETS} files.`}
        icon="image-outline"
        error={errors.assets}
      >
        {roles.map((role) => (
          <AssetRoleTile
            key={role}
            role={role}
            files={form.assets
              .filter((asset) => asset.role === role)
              .map((asset) => ({ mediaId: asset.mediaId, uri: uriOf(asset) }))}
            uploading={uploading === role}
            disabled={uploading !== null}
            canAddMore={form.assets.length < MAX_ASSETS}
            onAdd={() => void pickFile(role)}
            onRemove={(mediaId) =>
              update({ assets: form.assets.filter((asset) => asset.mediaId !== mediaId) })
            }
          />
        ))}
      </Section>

      <View style={[styles.previewPanel, { backgroundColor: theme.primarySurface }]}
      >
        <View style={styles.previewHead}>
          <Ionicons name="eye-outline" size={16} color={theme.primaryDark} />
          <ThemedText style={[styles.previewTitle, { color: theme.primaryDark }]}
          >
            Live preview
          </ThemedText>
        </View>
        <ThemedText style={[styles.small, { color: theme.primaryDark }]}
        >
          This is how your ad may appear. Review and delivery eligibility are decided by the backend.
        </ThemedText>
        <SponsoredCard
          slot={preview}
          onPress={() => {}}
          variant={feedPreview ? "post" : "card"}
          style={feedPreview ? styles.previewPost : styles.previewCard}
        />
      </View>

      {saveError ? (
        <View style={[styles.notice, { backgroundColor: theme.errorSurface }]}
        >
          <Ionicons name="alert-circle" size={18} color={theme.error} />
          <ThemedText
            style={[styles.small, styles.flex, { color: theme.error }]}
            accessibilityRole="alert"
          >
            {saveError}
          </ThemedText>
        </View>
      ) : null}
      <PrimaryButton
        label={buttonLabel}
        onPress={() => void save()}
        loading={saving}
        disabled={saving || uploading !== null || formats.length === 0}
      />

      <OptionPickerModal
        visible={pickingSource}
        title={form.sourceType === "FEED_POST" ? "Your posts" : "Your listings"}
        load={loadListings}
        selectedIds={form.sourceId ? [form.sourceId] : []}
        emptyText={
          campaign.businessAccountId
            ? `This business account has no ${sourceNoun}s of this type.`
            : `You have no personal ${sourceNoun}s of this type.`
        }
        onPick={(option) => {
          update({ sourceId: option.id, sourceLabel: option.label });
          setPickingSource(false);
        }}
        onClose={() => setPickingSource(false)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { gap: Spacing.three },
  state: { minHeight: 320 },
  notice: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: Spacing.two,
    borderRadius: BorderRadius.md,
    padding: Spacing.three - 4,
  },
  small: { fontSize: 13, lineHeight: 18 },
  flex: { flex: 1 },
  pressed: { opacity: 0.85 },
  typeCards: { gap: Spacing.two },
  typeCard: {
    flex: 1,
    borderWidth: 1.5,
    borderRadius: BorderRadius.md,
    padding: Spacing.three - 4,
    gap: Spacing.one,
  },
  typeTop: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: Spacing.one,
  },
  typeIcon: {
    width: 34,
    height: 34,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  typeTitle: { fontSize: 15, lineHeight: 20, fontWeight: "700" },
  pickRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.three - 4,
    borderWidth: 1.5,
    borderRadius: BorderRadius.md,
    paddingHorizontal: Spacing.three - 4,
    minHeight: 64,
  },
  pickIcon: {
    width: 38,
    height: 38,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  pickCaption: { fontSize: 12, lineHeight: 16 },
  pickValue: { fontSize: 15, lineHeight: 20, fontWeight: "600" },
  pickAction: { fontSize: 14, lineHeight: 20, fontWeight: "700" },
  previewPanel: {
    borderRadius: BorderRadius.lg,
    paddingTop: Spacing.three,
    paddingHorizontal: Spacing.three,
    paddingBottom: Spacing.one,
    gap: Spacing.one,
  },
  previewHead: { flexDirection: "row", alignItems: "center", gap: 6 },
  previewTitle: { fontSize: 15, lineHeight: 20, fontWeight: "700" },
  previewCard: { marginHorizontal: 0, marginTop: Spacing.two, marginBottom: Spacing.three },
  previewPost: {
    marginTop: Spacing.two,
    marginBottom: Spacing.three,
    borderRadius: BorderRadius.md,
    borderBottomWidth: 0,
    overflow: "hidden",
  },
});

/**
 * EditProfileScreen (concept "Edit profile"): back · title · Save header, the
 * photo picker, then display name, username, bio, where the member is from
 * and lives, city and date of birth. Saves via PATCH /api/v1/me/profile.
 */

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Image,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { AppStatusBar } from "@/shared/components/app-status-bar";
import * as ImagePicker from "expo-image-picker";
import { Ionicons } from "@expo/vector-icons";

import { ThemedText } from "@/components/themed-text";
import { ThemedView } from "@/components/themed-view";
import { ApiError } from "@/core/api/api-error";
import { safeBack } from "@/core/navigation/safe-back";
import { useSession } from "@/core/session/session-provider";
import type { CountryView } from "@/features/communities/types/community-types";
import { confirmCountryMove } from "@/features/communities/utils/confirm-country-move";
import { createTaxonomyApi } from "@/features/onboarding/services/taxonomy-api";
import { useTheme } from "@/hooks/use-theme";
import { RoundIconButton } from "@/shared/components/concept-kit";
import { DobSelect } from "@/shared/components/dob-select";
import { FormInput } from "@/shared/components/form-input";
import { Avatar } from "@/shared/components/social/avatar";
import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import { TextStyles } from "@/shared/theme/text-styles";
import { formatDob, toIsoDate } from "@/shared/utils/date-of-birth";

import { CountryField } from "../components/country-field";

const USERNAME_PATTERN = /^[a-z0-9_]{3,20}$/;
const AVATAR_SIZE = 88;

/** Active countries for the From / Living in pickers. */
function useCountries() {
  const { apiClient } = useSession();
  const api = useMemo(() => createTaxonomyApi(apiClient), [apiClient]);
  const [countries, setCountries] = useState<CountryView[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setCountries((await api.countries({ active: true })).items);
    } catch (err) {
      setError(ApiError.isApiError(err) ? err.userMessage : "Failed to load countries.");
    } finally {
      setLoading(false);
    }
  }, [api]);
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { void load(); }, [load]);
  return { countries, loading, error, retry: load };
}

export default function EditProfileScreen() {
  const theme = useTheme();
  const { session, apiClient, updateProfile } = useSession();
  const profile = session?.profile;
  const countries = useCountries();

  const [displayName, setDisplayName] = useState(profile?.displayName ?? "");
  const [username, setUsername] = useState(profile?.username ?? "");
  const [bio, setBio] = useState(profile?.bio ?? "");
  const [city, setCity] = useState(profile?.city ?? "");
  const [originId, setOriginId] = useState<string | null>(profile?.originCountryId ?? null);
  const [currentId, setCurrentId] = useState<string | null>(profile?.currentCountryId ?? null);
  // DOB is one-time immutable: when a value exists it renders read-only and
  // is never re-sent (the backend rejects a second write with 409 anyway).
  const dobStored = Boolean(profile?.dateOfBirth);
  const [dob, setDob] = useState(profile?.dateOfBirth ?? "");
  const [photo, setPhoto] = useState<{ uri: string; mime: string } | null>(null);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  async function pickPhoto() {
    setPhotoError(null);
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      setPhotoError("Photo library access is required to add a photo.");
      return;
    }
    const res = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ["images"],
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.85,
    });
    if (res.canceled || !res.assets[0]) return;
    const asset = res.assets[0];
    setPhoto({ uri: asset.uri, mime: asset.mimeType ?? "image/jpeg" });
  }

  /** Upload the picked photo and return its media asset id (null if none). */
  async function uploadAvatar(): Promise<string | null> {
    if (!photo) return null;
    const init = await apiClient.post<{ assetId: string; uploadUrl: string }>(
      "/api/v1/media/uploads",
      { purpose: "AVATAR", mimeType: photo.mime },
      { authenticated: true },
    );
    const fileRes = await fetch(photo.uri);
    const blob = await fileRes.blob();
    const uploadRes = await fetch(init.uploadUrl, {
      method: "PUT",
      body: blob,
      headers: { "Content-Type": photo.mime },
    });
    if (!uploadRes.ok) throw new Error("Photo upload failed");
    await apiClient.post(`/api/v1/media/uploads/${init.assetId}/complete`, {}, { authenticated: true });
    return init.assetId;
  }

  function validate(): boolean {
    const errs: Record<string, string> = {};
    if (!displayName.trim()) errs.displayName = "Display name is required.";
    else if (displayName.trim().length > 80) errs.displayName = "Maximum 80 characters.";
    if (!username.trim()) errs.username = "Username is required.";
    else if (!USERNAME_PATTERN.test(username))
      errs.username = "3–20 chars; lowercase letters, numbers and underscores only.";
    if (bio.length > 800) errs.bio = "Maximum 800 characters.";
    if (city.length > 120) errs.city = "Maximum 120 characters.";
    setErrors(errs);
    return Object.keys(errs).length === 0;
  }

  async function handleSave() {
    // Saved: the screen closes shortly; a second tap would re-send the PATCH.
    if (saving || saved || !validate()) return;
    setSaving(true);
    setSaveError(null);
    try {
      const originChanged = Boolean(originId && originId !== profile?.originCountryId);
      const currentChanged = Boolean(currentId && currentId !== profile?.currentCountryId);
      // A new country can move the home community: confirm (and respect the
      // move cooldown) before anything is saved, as the dating profile does.
      if (
        (originChanged || currentChanged) &&
        !(await confirmCountryMove(apiClient, {
          ...(originChanged ? { originCountryId: originId! } : {}),
          ...(currentChanged ? { currentCountryId: currentId! } : {}),
        }))
      ) {
        return;
      }
      const avatarMediaId = await uploadAvatar();
      await updateProfile({
        displayName: displayName.trim(),
        username: username.trim(),
        bio: bio.trim() || undefined,
        city: city.trim() || undefined,
        // Only changed countries are sent: a change re-homes the member.
        ...(originChanged ? { originCountryId: originId! } : {}),
        ...(currentChanged ? { currentCountryId: currentId! } : {}),
        ...(dob && !dobStored ? { dateOfBirth: dob } : {}),
        ...(avatarMediaId ? { avatarMediaId } : {}),
      });
      setSaved(true);
      setTimeout(() => safeBack(), 1200);
    } catch (err) {
      if (ApiError.isApiError(err) && /COUNTRY_CHANGE_COOLDOWN/i.test(`${err.backendCode ?? ""} ${err.message ?? ""}`)) {
        setSaveError("Your home community changed recently, so your countries can't change again yet.");
      } else if (ApiError.isApiError(err) && err.httpStatus === 409 && /DATE_OF_BIRTH/i.test(err.message ?? "")) {
        setSaveError("Your date of birth is already set and cannot be changed.");
      } else if (ApiError.isApiError(err) && err.httpStatus === 409) {
        setErrors((e) => ({ ...e, username: "This username is taken." }));
      } else {
        setSaveError(ApiError.isApiError(err) ? err.userMessage : "Failed to save profile.");
      }
    } finally {
      setSaving(false);
    }
  }

  const hasPhoto = Boolean(photo || profile?.avatarMediaId);

  return (
    <ThemedView style={styles.root}>
      <AppStatusBar />
      <KeyboardAvoidingView style={styles.root} behavior={Platform.OS === "ios" ? "padding" : "height"}>
        <SafeAreaView style={styles.root}>
          <View style={styles.header}>
            <RoundIconButton icon="chevron-back" label="Back" onPress={safeBack} />
            <ThemedText style={[TextStyles.title, styles.headerTitle]} accessibilityRole="header" numberOfLines={1}>
              Edit profile
            </ThemedText>
            <Pressable
              onPress={() => void handleSave()}
              disabled={saving || saved}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel="Save changes"
              accessibilityState={{ disabled: saving || saved, busy: saving }}
              style={({ pressed }) => [styles.save, pressed && styles.pressed]}
            >
              {saving ? (
                <ActivityIndicator size="small" color={theme.brand} />
              ) : (
                <ThemedText style={TextStyles.headline} themeColor="textBrand">
                  Save
                </ThemedText>
              )}
            </Pressable>
          </View>

          <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
            <View style={styles.avatarWrap}>
              <Pressable
                onPress={() => void pickPhoto()}
                accessibilityRole="button"
                accessibilityLabel="Change profile photo"
                style={({ pressed }) => pressed && styles.pressed}
              >
                {photo ? (
                  <Image source={{ uri: photo.uri }} style={styles.avatarImage} />
                ) : (
                  <Avatar
                    name={displayName}
                    mediaId={profile?.avatarMediaId}
                    userId={session?.me?.id}
                    size={AVATAR_SIZE}
                  />
                )}
                <View style={[styles.cameraBadge, { backgroundColor: theme.brand, borderColor: theme.canvas }]}>
                  <Ionicons name="camera" size={14} color={theme.textOnBrand} />
                </View>
              </Pressable>
              <Pressable
                onPress={() => void pickPhoto()}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel="Choose profile photo"
              >
                <ThemedText style={TextStyles.labelSmall} themeColor="textBrand">
                  {hasPhoto ? "Change photo" : "Add photo"}
                </ThemedText>
              </Pressable>
              {photoError ? (
                <ThemedText style={[TextStyles.caption, styles.center]} themeColor="danger" accessibilityRole="alert">
                  {photoError}
                </ThemedText>
              ) : null}
            </View>

            <FormInput
              label="Display name"
              value={displayName}
              onChangeText={setDisplayName}
              error={errors.displayName}
              required
              maxLength={80}
              autoCapitalize="words"
            />
            <FormInput
              label="Username"
              value={username}
              onChangeText={(v) => setUsername(v.toLowerCase())}
              error={errors.username}
              required
              maxLength={20}
              autoCapitalize="none"
              autoCorrect={false}
            />
            <FormInput
              label="Bio"
              value={bio}
              onChangeText={setBio}
              error={errors.bio}
              maxLength={800}
              multiline
              numberOfLines={4}
              style={styles.bio}
            />
            <CountryField
              label="From"
              sheetSubtitle="Where your family and roots come from"
              icon="flag-outline"
              countries={countries.countries}
              value={originId}
              onChange={setOriginId}
              loading={countries.loading}
              loadError={countries.error}
              onRetry={() => void countries.retry()}
            />
            <CountryField
              label="Living in"
              sheetSubtitle="The country you call home today"
              icon="home-outline"
              countries={countries.countries}
              value={currentId}
              onChange={setCurrentId}
              loading={countries.loading}
              loadError={countries.error}
              onRetry={() => void countries.retry()}
              hint="Your two countries decide your home community."
            />
            <FormInput
              label="City"
              value={city}
              onChangeText={setCity}
              error={errors.city}
              maxLength={120}
              autoCapitalize="words"
            />

            {/* Date of birth — required for Dating eligibility (18+),
                one-time immutable once stored. */}
            <View style={styles.dobField}>
              <ThemedText style={TextStyles.labelSmall}>Date of birth</ThemedText>
              {dobStored ? (
                <View
                  style={[styles.dobInput, { backgroundColor: theme.surface, borderColor: theme.borderDefault }]}
                  accessibilityLabel={`Date of birth, ${formatDob(dob)}`}
                >
                  <ThemedText style={TextStyles.body}>{formatDob(dob)}</ThemedText>
                  <Ionicons name="lock-closed-outline" size={16} color={theme.textSecondary} />
                </View>
              ) : (
                <DobSelect
                  value={dob ? new Date(`${dob}T00:00:00`) : null}
                  onChange={(date) => setDob(date ? toIsoDate(date) : "")}
                />
              )}
              <ThemedText style={TextStyles.caption} themeColor="textSecondary">
                {dobStored
                  ? "Date of birth can't be changed."
                  : "Required for Dating — members must be 18 or older. Set once, cannot be changed."}
              </ThemedText>
            </View>

            {saveError ? (
              <ThemedText style={[TextStyles.caption, styles.center]} themeColor="danger" accessibilityRole="alert">
                {saveError}
              </ThemedText>
            ) : null}
            {saved ? (
              <ThemedText style={[TextStyles.labelSmall, styles.center]} themeColor="success">
                Profile updated ✓
              </ThemedText>
            ) : null}
          </ScrollView>
        </SafeAreaView>
      </KeyboardAvoidingView>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.two,
    paddingHorizontal: Spacing.three,
    paddingTop: Spacing.two,
    paddingBottom: Spacing.two,
  },
  headerTitle: { flex: 1 },
  save: { minWidth: 44, minHeight: 44, alignItems: "flex-end", justifyContent: "center" },
  scroll: {
    paddingHorizontal: Spacing.four,
    paddingTop: Spacing.two,
    paddingBottom: Spacing.six,
    gap: Spacing.three,
  },
  avatarWrap: { alignItems: "center", gap: Spacing.two },
  avatarImage: { width: AVATAR_SIZE, height: AVATAR_SIZE, borderRadius: AVATAR_SIZE / 2 },
  cameraBadge: {
    position: "absolute",
    right: -2,
    bottom: 0,
    width: 30,
    height: 30,
    borderRadius: BorderRadius.full,
    borderWidth: 2.5,
    alignItems: "center",
    justifyContent: "center",
  },
  bio: { minHeight: 100, textAlignVertical: "top" },
  center: { textAlign: "center" },
  dobField: { gap: Spacing.one },
  dobInput: {
    borderWidth: 1,
    borderRadius: BorderRadius.md,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two + 2,
    minHeight: 48,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  pressed: { opacity: 0.7 },
});

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { StyleSheet, Switch, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { AppStatusBar } from "@/shared/components/app-status-bar";
import { useLocalSearchParams, useRouter } from "expo-router";

import { ThemedText } from "@/components/themed-text";
import { ThemedView } from "@/components/themed-view";
import { useSession } from "@/core/session/session-provider";
import { useTheme } from "@/hooks/use-theme";
import { KeyboardAwareScrollView } from "@/shared/components/keyboard-aware-scroll-view";
import { SelectField } from "@/shared/components/select-field";
import { useDiscardGuard } from "../hooks/use-discard-guard";

import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import {
  BottomActionBar,
  Card,
  CardHeader,
  DirectoryButton,
  DirectoryChip,
  DirectoryHeader,
  Divider,
  ErrorView,
  MetaItem,
  Notice,
  SkeletonCards,
  SwitchRow,
  TextField,
  directoryStyles,
  useBrandFill,
} from "../components/directory-ui";
import { createDirectoryApi } from "../services/directory-api";
import type { AddressRequest, BranchRequest, OpeningHour } from "../types/directory-types";
import { directoryErrorMessage } from "../utils/directory-errors";
import {
  COORDINATE_KEYBOARD,
  TIME_KEYBOARD,
  getDeviceLocation,
  locationFailureMessage,
} from "../utils/directory-location";
import {
  WEEKDAYS,
  branchFieldErrors,
  deviceTimezone,
  hasBranchErrors,
  normalizeTime,
  parseDecimal,
  type HourState,
} from "../utils/directory-validation";
import { timeZoneOptions } from "@/shared/utils/time-zones";

/** Kept for existing importers. */
export { validTimezone, validateBranchForm } from "../utils/directory-validation";

interface BranchFormState {
  locationName: string;
  phone: string;
  timezone: string;
  primary: boolean;
  active: boolean;
  addressLine1: string;
  addressLine2: string;
  city: string;
  region: string;
  postalCode: string;
  formattedAddress: string;
  latitude: string;
  longitude: string;
  hoursEnabled: boolean;
  hours: HourState[];
}

interface Original {
  primary: boolean;
  active: boolean;
  latitude: number | null;
  longitude: number | null;
}

function defaultHours(): HourState[] {
  return WEEKDAYS.map((_, index) => ({
    dayOfWeek: index + 1,
    openTime: "09:00",
    closeTime: "17:00",
    closed: index >= 5,
  }));
}

function emptyBranch(): BranchFormState {
  return {
    locationName: "",
    phone: "",
    timezone: deviceTimezone(),
    primary: false,
    active: true,
    addressLine1: "",
    addressLine2: "",
    city: "",
    region: "",
    postalCode: "",
    formattedAddress: "",
    latitude: "",
    longitude: "",
    hoursEnabled: true,
    hours: defaultHours(),
  };
}

export default function BranchFormScreen() {
  const router = useRouter();
  const theme = useTheme();
  const params = useLocalSearchParams<{ businessId: string; locationId?: string }>();
  const editing = Boolean(params.locationId);
  const { apiClient } = useSession();
  const api = useMemo(() => createDirectoryApi(apiClient), [apiClient]);
  const [state, setState] = useState<BranchFormState>(emptyBranch);
  const [original, setOriginal] = useState<Original | null>(null);
  const [loading, setLoading] = useState(editing);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [forbidden, setForbidden] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [attempted, setAttempted] = useState(false);
  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const [locating, setLocating] = useState(false);
  const [locationNotice, setLocationNotice] = useState<string | null>(null);
  const savingRef = useRef(false);
  const locatingRef = useRef(false);
  /** Snapshot of the form as loaded/blank — "dirty" means it differs from this. */
  const [initialSnapshot, setInitialSnapshot] = useState(() => JSON.stringify(emptyBranch()));
  const device = useMemo(() => deviceTimezone(), []);
  const zoneOptions = useMemo(() => timeZoneOptions([device, state.timezone]), [device, state.timezone]);

  const loadBranch = useCallback(() => {
    if (!params.businessId || !params.locationId) return;
    // State is only written once the request settles (retry resets it).
    api
      .detail(params.businessId)
      .then((detail) => {
        if (!detail.business.canManage) {
          setForbidden(true);
          return;
        }
        const branch = detail.locations.find((item) => item.id === params.locationId);
        if (!branch) {
          setLoadError("This location no longer exists.");
          return;
        }
        const existing = new Map<number, OpeningHour>(branch.hours.map((hour) => [hour.dayOfWeek, hour]));
        setOriginal({
          primary: branch.primary,
          active: branch.active,
          latitude: branch.address.latitude,
          longitude: branch.address.longitude,
        });
        const loaded: BranchFormState = {
          locationName: branch.locationName ?? "",
          phone: branch.phone ?? "",
          timezone: branch.timezone,
          primary: branch.primary,
          active: branch.active,
          addressLine1: branch.address.addressLine1 ?? "",
          addressLine2: branch.address.addressLine2 ?? "",
          city: branch.address.city ?? "",
          region: branch.address.region ?? "",
          postalCode: branch.address.postalCode ?? "",
          formattedAddress: branch.address.formattedAddress ?? "",
          latitude: branch.address.latitude != null ? String(branch.address.latitude) : "",
          longitude: branch.address.longitude != null ? String(branch.address.longitude) : "",
          hoursEnabled: branch.hours.length > 0,
          hours: defaultHours().map((fallback) => {
            const hour = existing.get(fallback.dayOfWeek);
            if (!hour) return branch.hours.length ? { ...fallback, closed: true } : fallback;
            return {
              dayOfWeek: hour.dayOfWeek,
              openTime: hour.openTime?.slice(0, 5) ?? "09:00",
              closeTime: hour.closeTime?.slice(0, 5) ?? "17:00",
              closed: hour.closed,
            };
          }),
        };
        setInitialSnapshot(JSON.stringify(loaded));
        setState(loaded);
      })
      .catch((cause) => setLoadError(directoryErrorMessage(cause, "This location couldn't be loaded.")))
      .finally(() => setLoading(false));
  }, [api, params.businessId, params.locationId]);

  useEffect(() => {
    loadBranch();
  }, [loadBranch]);

  const patch = (value: Partial<BranchFormState>) => setState((previous) => ({ ...previous, ...value }));
  const touch = (key: string) => setTouched((previous) => ({ ...previous, [key]: true }));
  const patchHour = (dayOfWeek: number, value: Partial<HourState>) =>
    setState((previous) => ({
      ...previous,
      hours: previous.hours.map((hour) => (hour.dayOfWeek === dayOfWeek ? { ...hour, ...value } : hour)),
    }));

  const hadCoordinates = original?.latitude != null && original?.longitude != null;
  const coordinatesCleared = editing && hadCoordinates && !state.latitude.trim() && !state.longitude.trim();
  const errors = branchFieldErrors(
    { ...state, clearCoordinates: coordinatesCleared },
    !editing,
  );
  const show = (key: string) => attempted || touched[key];

  const locate = async () => {
    if (locatingRef.current) return;
    locatingRef.current = true;
    setLocating(true);
    setLocationNotice(null);
    const result = await getDeviceLocation(5);
    locatingRef.current = false;
    setLocating(false);
    if (result.ok) {
      patch({ latitude: String(result.latitude), longitude: String(result.longitude) });
    } else {
      setLocationNotice(locationFailureMessage(result.reason));
    }
  };

  const buildRequest = (): BranchRequest => {
    const lat = parseDecimal(state.latitude);
    const lon = parseDecimal(state.longitude);
    const address: AddressRequest = {
      addressLine1: state.addressLine1.trim(),
      addressLine2: state.addressLine2.trim(),
      city: state.city.trim(),
      region: state.region.trim(),
      postalCode: state.postalCode.trim(),
      formattedAddress: state.formattedAddress.trim(),
    };
    const updatingExisting = Boolean(params.locationId);
    if (lat !== null && lon !== null) {
      const changed = !updatingExisting || lat !== original?.latitude || lon !== original?.longitude;
      if (changed) {
        address.latitude = lat;
        address.longitude = lon;
      }
    } else if (updatingExisting && coordinatesCleared) {
      address.clearCoordinates = true;
    }
    return {
      locationName: state.locationName.trim(),
      phone: state.phone.trim(),
      primary: state.active ? state.primary : false,
      active: state.active,
      timezone: state.timezone.trim(),
      address,
      // Saved in the same transaction as the branch (an invalid day rolls the
      // whole save back); [] publishes no opening hours. Closed days carry
      // null times.
      hours: state.hoursEnabled
        ? state.hours.map((hour) => ({
            dayOfWeek: hour.dayOfWeek,
            openTime: hour.closed ? null : hour.openTime,
            closeTime: hour.closed ? null : hour.closeTime,
            closed: hour.closed,
          }))
        : [],
    };
  };

  const save = async () => {
    if (savingRef.current) return;
    setAttempted(true);
    setSaveError(null);
    if (hasBranchErrors(errors)) {
      setSaveError("Check the highlighted fields.");
      return;
    }
    savingRef.current = true;
    setSaving(true);
    try {
      const request = buildRequest();
      if (params.locationId) await api.updateBranch(params.businessId, params.locationId, request);
      else await api.createBranch(params.businessId, request);
      router.back();
    } catch (cause) {
      // Branch and hours save atomically, so nothing was stored: retrying is safe.
      setSaveError(directoryErrorMessage(cause, "This location couldn't be saved. Try again."));
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  const title = editing ? "Edit Location and Hours" : "Add Location and Hours";

  useDiscardGuard(!loading && JSON.stringify(state) !== initialSnapshot, saving);

  if (loading || forbidden || loadError) {
    return (
      <ThemedView style={styles.root}>
        <SafeAreaView style={styles.root} edges={["top"]}>
          <DirectoryHeader title={title} />
          {loading ? (
            <View style={styles.padded}>
              <SkeletonCards count={3} label="Loading location" />
            </View>
          ) : forbidden ? (
            <ErrorView
              icon="lock-closed-outline"
              title="You can't edit this location"
              message="Only people who manage this business can change its locations."
            />
          ) : (
            <ErrorView
              message={loadError as string}
              onRetry={() => {
                setLoading(true);
                setLoadError(null);
                loadBranch();
              }}
            />
          )}
        </SafeAreaView>
      </ThemedView>
    );
  }

  const primaryLocked = Boolean(editing && original?.primary && original.active && state.active);
  const monday = state.hours[0];

  return (
    <ThemedView style={styles.root}>
      <AppStatusBar />
      <SafeAreaView style={styles.root} edges={["top"]}>
        <DirectoryHeader title={title} subtitle={state.locationName.trim() || undefined} />
        <KeyboardAwareScrollView contentContainerStyle={directoryStyles.content}>
          <Card>
            <CardHeader icon="storefront-outline" title="Details" />
            <TextField
              label="Location name"
              value={state.locationName}
              onChangeText={(locationName) => patch({ locationName })}
              placeholder="e.g. City centre shop"
              hint="Optional. Helpful when you have more than one location."
              autoCapitalize="words"
              maxLength={200}
            />
            <TextField
              label="Phone for this location"
              value={state.phone}
              onChangeText={(phone) => patch({ phone })}
              onBlur={() => touch("phone")}
              placeholder="+49 30 1234567"
              keyboardType="phone-pad"
              autoCapitalize="none"
              maxLength={26}
              error={show("phone") ? errors.phone : null}
            />
          </Card>

          <Card>
            <CardHeader icon="location-outline" title="Address" detail="Shown to visitors" />
            {show("address") && errors.address ? <Notice tone="error" body={errors.address} /> : null}
            <TextField
              label="Street address"
              value={state.addressLine1}
              onChangeText={(addressLine1) => patch({ addressLine1 })}
              onBlur={() => touch("address")}
              placeholder="Street and number"
              autoComplete="street-address"
              maxLength={240}
            />
            <TextField
              label="Address line 2"
              value={state.addressLine2}
              onChangeText={(addressLine2) => patch({ addressLine2 })}
              placeholder="Floor, unit, building (optional)"
              maxLength={240}
            />
            <View style={directoryStyles.rowFields}>
              <View style={directoryStyles.rowField}>
                <TextField
                  label="City"
                  value={state.city}
                  onChangeText={(city) => patch({ city })}
                  onBlur={() => touch("address")}
                  autoCapitalize="words"
                  maxLength={120}
                />
              </View>
              <View style={directoryStyles.rowField}>
                <TextField
                  label="Postal code"
                  value={state.postalCode}
                  onChangeText={(postalCode) => patch({ postalCode })}
                  autoCapitalize="characters"
                  maxLength={40}
                />
              </View>
            </View>
            <TextField
              label="Region or state"
              value={state.region}
              onChangeText={(region) => patch({ region })}
              autoCapitalize="words"
              maxLength={120}
            />
            <TextField
              label="Full address as shown"
              value={state.formattedAddress}
              onChangeText={(formattedAddress) => patch({ formattedAddress })}
              onBlur={() => touch("address")}
              placeholder="Optional. Overrides the lines above on your profile"
              maxLength={1000}
            />
          </Card>

          <Card>
            <CardHeader
              icon="map-outline"
              title="Map pin"
              detail="Optional. Lets people find you with “Nearest”."
            />
            {locationNotice ? <Notice tone="warning" body={locationNotice} /> : null}
            {state.latitude.trim() && state.longitude.trim() && !errors.latitude && !errors.longitude ? (
              <MetaItem icon="pin" label={`${state.latitude}, ${state.longitude}`} color={theme.brand} />
            ) : null}
            <DirectoryButton
              label="Use my current location"
              icon="locate-outline"
              variant="secondary"
              loading={locating}
              onPress={() => void locate()}
              accessibilityHint="Fills in the coordinates from this device. Use it while you're at the location."
            />
            <View style={directoryStyles.rowFields}>
              <View style={directoryStyles.rowField}>
                <TextField
                  label="Latitude"
                  value={state.latitude}
                  onChangeText={(latitude) => patch({ latitude })}
                  onBlur={() => touch("coordinates")}
                  placeholder="52.52"
                  keyboardType={COORDINATE_KEYBOARD}
                  autoCapitalize="none"
                  maxLength={14}
                  error={show("coordinates") ? errors.latitude : null}
                />
              </View>
              <View style={directoryStyles.rowField}>
                <TextField
                  label="Longitude"
                  value={state.longitude}
                  onChangeText={(longitude) => patch({ longitude })}
                  onBlur={() => touch("coordinates")}
                  placeholder="-0.1276"
                  keyboardType={COORDINATE_KEYBOARD}
                  autoCapitalize="none"
                  maxLength={15}
                  error={show("coordinates") ? errors.longitude : null}
                />
              </View>
            </View>
            <ThemedText style={styles.hint} themeColor="textSecondary">
              {coordinatesCleared
                ? "The map pin will be removed when you save."
                : "Use a minus sign for south and west. Leave both empty for no pin."}
            </ThemedText>
            {hadCoordinates && !coordinatesCleared ? (
              <DirectoryButton
                label="Remove map pin"
                variant="ghost"
                size="sm"
                onPress={() => patch({ latitude: "", longitude: "" })}
              />
            ) : null}
          </Card>

          <Card>
            <CardHeader icon="options-outline" title="Settings" />
            <SwitchRow
              label="Visible to customers"
              detail={
                state.active
                  ? null
                  : editing && original?.primary
                    ? "Hidden. Another active location becomes your main one."
                    : "Hidden from your public profile."
              }
              value={state.active}
              onValueChange={(active) => patch({ active, primary: active ? state.primary : false })}
            />
            <SwitchRow
              label="Main location"
              detail={
                primaryLocked
                  ? "This is your main location. To change it, make another location the main one."
                  : !state.active
                    ? "Hidden locations can't be the main one."
                    : editing
                      ? "Shown first, and its city appears on your profile."
                      : "Your first visible location becomes the main one automatically."
              }
              value={state.active && state.primary}
              onValueChange={(primary) => patch({ primary })}
              disabled={!state.active || primaryLocked}
            />
            <SelectField
              label="Time zone"
              value={state.timezone}
              options={zoneOptions}
              onChange={(timezone) => {
                patch({ timezone });
                touch("timezone");
              }}
              placeholder="Choose a time zone"
              modalTitle="Time zone"
              searchPlaceholder="Search city, region or GMT offset"
              leadingIcon="globe-outline"
              hint="Opening hours are shown in this time zone."
              error={show("timezone") ? (errors.timezone ?? undefined) : undefined}
            />
            {state.timezone.trim() !== device ? (
              <View style={styles.chipLine}>
                <DirectoryChip
                  label={`Use ${device.replaceAll("_", " ")}`}
                  icon="phone-portrait-outline"
                  onPress={() => patch({ timezone: device })}
                />
              </View>
            ) : null}
          </Card>

          <Card>
            <CardHeader icon="time-outline" title="Opening hours" />
            <SwitchRow
              label="Show opening hours"
              detail={state.hoursEnabled ? null : "Visitors will see “Opening hours not provided”."}
              value={state.hoursEnabled}
              onValueChange={(hoursEnabled) => patch({ hoursEnabled })}
            />
            {state.hoursEnabled ? (
              <>
                {state.hours.map((hour, index) => (
                  <React.Fragment key={hour.dayOfWeek}>
                    {index > 0 ? <Divider /> : null}
                    <HourRow
                      hour={hour}
                      showErrors={attempted || Boolean(touched[`hour-${hour.dayOfWeek}`])}
                      error={errors.hours[hour.dayOfWeek]}
                      onChange={(value) => patchHour(hour.dayOfWeek, value)}
                      onBlur={() => touch(`hour-${hour.dayOfWeek}`)}
                    />
                  </React.Fragment>
                ))}
                {!monday.closed && !errors.hours[1] ? (
                  <DirectoryButton
                    label="Copy Monday to all open days"
                    icon="copy-outline"
                    variant="ghost"
                    size="sm"
                    onPress={() =>
                      setState((previous) => ({
                        ...previous,
                        hours: previous.hours.map((item) =>
                          item.closed ? item : { ...item, openTime: monday.openTime, closeTime: monday.closeTime },
                        ),
                      }))
                    }
                  />
                ) : null}
                <ThemedText style={styles.hint} themeColor="textSecondary">
                  Use 24-hour times. A closing time earlier than the opening time means you close after midnight.
                </ThemedText>
              </>
            ) : null}
          </Card>
        </KeyboardAwareScrollView>
        <BottomActionBar>
          {saveError ? <Notice tone="error" body={saveError} /> : null}
          <DirectoryButton
            label="Save Location and Hours"
            icon="checkmark"
            onPress={() => void save()}
            loading={saving}
          />
        </BottomActionBar>
      </SafeAreaView>
    </ThemedView>
  );
}

function HourRow({
  hour,
  error,
  showErrors,
  onChange,
  onBlur,
}: {
  hour: HourState;
  error?: { open?: string; close?: string };
  showErrors: boolean;
  onChange: (value: Partial<HourState>) => void;
  onBlur: () => void;
}) {
  
  const theme = useTheme();
  const fill = useBrandFill();
  const day = WEEKDAYS[hour.dayOfWeek - 1];
  const message = showErrors ? (error?.open ?? error?.close) : undefined;
  const timeInput = (key: "openTime" | "closeTime", label: string, invalid: boolean) => (
    <TextInput
      accessibilityLabel={label}
      value={hour[key]}
      onChangeText={(text) => onChange({ [key]: text })}
      onBlur={() => {
        onChange({ [key]: normalizeTime(hour[key]) });
        onBlur();
      }}
      placeholder={key === "openTime" ? "09:00" : "17:00"}
      placeholderTextColor={theme.textMuted}
      keyboardType={TIME_KEYBOARD}
      autoCapitalize="none"
      autoCorrect={false}
      maxLength={5}
      style={[
        styles.timeInput,
        {
          color: theme.text,
          backgroundColor: theme.backgroundElement,
          borderColor: invalid ? theme.error : theme.border,
        },
      ]}
    />
  );
  return (
    <View style={styles.hourBlock}>
      <View style={styles.hourRow}>
        <ThemedText type="smallBold" style={styles.day}>
          {day}
        </ThemedText>
        {hour.closed ? (
          <ThemedText type="small" themeColor="textSecondary" style={styles.flex}>
            Closed
          </ThemedText>
        ) : (
          <View style={styles.times}>
            {timeInput("openTime", `${day} opening time`, showErrors && Boolean(error?.open))}
            <ThemedText themeColor="textSecondary">–</ThemedText>
            {timeInput("closeTime", `${day} closing time`, showErrors && Boolean(error?.close))}
          </View>
        )}
        <Switch
          accessibilityLabel={`Open on ${day}`}
          value={!hour.closed}
          onValueChange={(open) => onChange({ closed: !open })}
          trackColor={{ false: theme.backgroundSelected, true: fill }}
          thumbColor={theme.staticWhite}
          ios_backgroundColor={theme.backgroundSelected}
        />
      </View>
      {message ? (
        <ThemedText style={[styles.hint, { color: theme.error }]} accessibilityRole="alert">
          {message}
        </ThemedText>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  flex: { flex: 1 },
  padded: { padding: Spacing.three },
  hint: { fontSize: 12, lineHeight: 17 },
  chipLine: { flexDirection: "row" },
  hourBlock: { gap: 4 },
  hourRow: { flexDirection: "row", alignItems: "center", gap: Spacing.two, minHeight: 44 },
  day: { width: 92 },
  times: { flex: 1, flexDirection: "row", alignItems: "center", gap: 6 },
  timeInput: {
    flex: 1,
    minWidth: 0,
    borderWidth: 1,
    borderRadius: BorderRadius.sm,
    paddingHorizontal: Spacing.two,
    paddingVertical: 8,
    fontSize: 15,
    textAlign: "center",
  },
});

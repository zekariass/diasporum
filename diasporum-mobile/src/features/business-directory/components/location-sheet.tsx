/**
 * "Where should we look?" — the search-location picker shared by the
 * directory search-row chip and the filter sheet's Location row. Combines a
 * branch-city text filter with the device-location origin used by distance
 * display, the radius slider and nearest sorting; typed coordinates are the
 * fallback when the device fix isn't available. Applies on "Done".
 */
import React, { useRef, useState } from "react";
import { Linking, StyleSheet, View } from "react-native";

import { ThemedText } from "@/components/themed-text";
import { Sheet } from "@/shared/components/sheet";
import { Spacing } from "@/shared/theme/spacing";
import {
  describeOrigin,
  type DiscoveryOrigin,
} from "../utils/directory-discovery";
import {
  COORDINATE_KEYBOARD,
  getDeviceLocation,
  locationFailureMessage,
} from "../utils/directory-location";
import { coordinateErrors, parseDecimal } from "../utils/directory-validation";
import {
  DirectoryButton,
  MetaItem,
  Notice,
  TextField,
  directoryStyles,
} from "./directory-ui";

export function LocationSheet({
  city,
  origin,
  initialNotice,
  initialDenied = false,
  onApply,
  onClose,
}: {
  city: string;
  origin: DiscoveryOrigin | null;
  /** Shown above the location section (e.g. why a fix was needed). */
  initialNotice?: string | null;
  /** The notice is a refused permission — offer the system settings. */
  initialDenied?: boolean;
  /** City may be empty (no city filter); origin may be null (no fix). */
  onApply: (next: { city: string; origin: DiscoveryOrigin | null }) => void;
  onClose: () => void;
}) {
  const [draftCity, setDraftCity] = useState(city);
  const [draftOrigin, setDraftOrigin] = useState<DiscoveryOrigin | null>(origin);
  // Coordinates stay tucked away unless the person already typed some; a
  // refused permission points at Settings and the city field first.
  const [manualOpen, setManualOpen] = useState(origin?.source === "manual");
  const [latText, setLatText] = useState(
    origin?.source === "manual" ? String(origin.latitude) : "",
  );
  const [lonText, setLonText] = useState(
    origin?.source === "manual" ? String(origin.longitude) : "",
  );
  const [locating, setLocating] = useState(false);
  const [notice, setNotice] = useState<string | null>(initialNotice ?? null);
  const [denied, setDenied] = useState(initialDenied);
  const [showErrors, setShowErrors] = useState(false);
  const locatingRef = useRef(false);

  const manualErrors = manualOpen ? coordinateErrors(latText, lonText) : {};
  const lat = parseDecimal(latText);
  const lon = parseDecimal(lonText);
  const manualOrigin =
    manualOpen && lat !== null && lon !== null && !manualErrors.latitude && !manualErrors.longitude
      ? { latitude: lat, longitude: lon, source: "manual" as const }
      : null;

  const locate = async () => {
    if (locatingRef.current) return;
    locatingRef.current = true;
    setLocating(true);
    setNotice(null);
    setDenied(false);
    const result = await getDeviceLocation(4);
    locatingRef.current = false;
    setLocating(false);
    if (result.ok) {
      setDraftOrigin({
        latitude: result.latitude,
        longitude: result.longitude,
        source: "device",
      });
      setManualOpen(false);
      setLatText("");
      setLonText("");
    } else {
      setNotice(locationFailureMessage(result.reason));
      setDenied(result.reason === "denied");
    }
  };

  const apply = () => {
    setShowErrors(true);
    if (manualErrors.latitude || manualErrors.longitude) return;
    // Empty coordinate fields mean "no typed location" — keep any device fix.
    onApply({
      city: draftCity.trim(),
      origin: manualOpen
        ? (manualOrigin ?? (origin?.source === "manual" ? null : draftOrigin))
        : draftOrigin,
    });
  };

  return (
    <Sheet
      visible
      title="Location"
      onClose={onClose}
      footer={<DirectoryButton label="Done" onPress={apply} />}
    >
      {notice ? (
        <Notice
          tone="warning"
          body={notice}
          actionLabel={denied ? "Open Settings" : undefined}
          onAction={denied ? () => void Linking.openSettings() : undefined}
        />
      ) : null}
      <DirectoryButton
        label={
          draftOrigin && !manualOpen
            ? `Using ${describeOrigin(draftOrigin).toLowerCase()}`
            : "Use my current location"
        }
        icon="locate-outline"
        variant={draftOrigin && !manualOpen ? "outline" : "secondary"}
        loading={locating}
        onPress={() => void locate()}
      />
      {draftOrigin && !manualOpen ? (
        <View style={styles.originRow}>
          <MetaItem icon="navigate" label={describeOrigin(draftOrigin)} />
          <DirectoryButton
            label="Remove"
            variant="ghost"
            size="sm"
            onPress={() => setDraftOrigin(null)}
          />
        </View>
      ) : null}
      {manualOpen ? (
        <>
          <View style={directoryStyles.rowFields}>
            <View style={directoryStyles.rowField}>
              <TextField
                label="Latitude"
                value={latText}
                onChangeText={setLatText}
                placeholder="52.5200"
                keyboardType={COORDINATE_KEYBOARD}
                autoCapitalize="none"
                maxLength={14}
                error={showErrors || latText ? manualErrors.latitude : null}
              />
            </View>
            <View style={directoryStyles.rowField}>
              <TextField
                label="Longitude"
                value={lonText}
                onChangeText={setLonText}
                placeholder="-0.1276"
                keyboardType={COORDINATE_KEYBOARD}
                autoCapitalize="none"
                maxLength={15}
                error={showErrors || lonText ? manualErrors.longitude : null}
              />
            </View>
          </View>
          <ThemedText style={styles.hint} themeColor="textSecondary">
            Use a minus sign for south and west, e.g. -33.87 for Sydney.
          </ThemedText>
        </>
      ) : (
        <DirectoryButton
          label="Enter coordinates instead"
          variant="ghost"
          size="sm"
          onPress={() => setManualOpen(true)}
        />
      )}
      <TextField
        label="City"
        value={draftCity}
        onChangeText={setDraftCity}
        placeholder="e.g. Leeds"
        autoCapitalize="words"
        maxLength={120}
      />
      <ThemedText style={styles.hint} themeColor="textSecondary">
        Shows businesses with a branch in this city. Your location adds
        distances and lets you sort by nearest.
      </ThemedText>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  originRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: Spacing.two,
  },
  hint: { fontSize: 12, lineHeight: 17 },
});

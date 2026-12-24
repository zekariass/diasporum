/**
 * Shop Marketplace UI kit — Vinted-style primitives shared by buyer and seller
 * screens: money formatting, product grid cards, status pills, chips, headers.
 */
import React from "react";
import {
  Image,
  Pressable,
  StyleSheet,
  Text,
  View,
  type ColorValue,
  type StyleProp,
  type TextStyle,
  type ViewStyle,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";

import { useTheme } from "@/hooks/use-theme";
import { ThemedText } from "@/components/themed-text";
import { ThemedView } from "@/components/themed-view";
import { TextStyles } from "@/shared/theme/text-styles";
import { BorderRadius, Elevation, Spacing } from "@/shared/theme/spacing";
import type { Money, ProductCard } from "../types/shop-types";
import { shipByNote } from "../utils/fulfilment";
import { currencyExponent } from "../utils/money-input";
import { StaticColors, Fonts } from '@/constants/theme';

// ------------------------------------------------------------------ money

/** Formats a bare minor-unit amount using the currency's own exponent (JPY 0, KWD 3, …). */
export function formatMinorIn(amountMinor: number, currencyCode: string | null | undefined): string {
  const code = currencyCode?.trim() ?? "";
  return formatMoney({ amountMinor, currencyCode: code, exponent: currencyExponent(code) });
}

export function formatMoney(money: Money | null | undefined): string {
  if (!money) return "—";
  const exponent = Number.isFinite(money.exponent) ? money.exponent : 2;
  const amount = money.amountMinor / 10 ** exponent;
  try {
    return new Intl.NumberFormat(undefined, {
      style: "currency",
      currency: money.currencyCode.trim(),
      minimumFractionDigits: exponent,
      maximumFractionDigits: exponent,
    }).format(amount);
  } catch {
    return `${amount.toFixed(exponent)} ${money.currencyCode.trim()}`;
  }
}

export function PriceText({
  money,
  compareAt,
  style,
}: {
  money: Money | null | undefined;
  compareAt?: Money | null;
  style?: StyleProp<TextStyle>;
}) {
  const theme = useTheme();
  return (
    <View style={styles.priceRow}>
      <ThemedText style={[styles.price, { color: theme.text }, style]}>
        {formatMoney(money)}
      </ThemedText>
      {compareAt && compareAt.amountMinor > (money?.amountMinor ?? 0) ? (
        <ThemedText style={[styles.compareAt, { color: theme.textMuted }]}>
          {formatMoney(compareAt)}
        </ThemedText>
      ) : null}
    </View>
  );
}

// ------------------------------------------------------------------ labels

// Matches products.condition CHECK in V28.
const CONDITION_LABELS: Record<string, string> = {
  NEW: "New",
  LIKE_NEW: "Like new",
  USED_GOOD: "Good",
  USED_FAIR: "Fair",
  REFURBISHED: "Refurbished",
  OTHER: "Other",
};

export function conditionLabel(condition: string | null | undefined): string {
  if (!condition) return "";
  return CONDITION_LABELS[condition] ?? condition.replaceAll("_", " ").toLowerCase();
}

// Human labels for statuses whose code reads poorly when de-underscored.
const STATUS_LABELS: Record<string, string> = {
  PAYMENT_PENDING: "Awaiting payment",
  PARTIALLY_FULFILLED: "Partly fulfilled",
  FULFILLED: "Fulfilled",
  RETURN_REQUESTED: "Return requested",
  LABEL_PENDING: "Label pending",
  LABEL_CREATED: "Label ready",
  READY_TO_DISPATCH: "Ready to dispatch",
  PARTIALLY_DISPATCHED: "Partly dispatched",
  PARTIALLY_RETURNED: "Partly returned",
  PARTIALLY_REFUNDED: "Partly refunded",
  CANCEL_REQUESTED: "Cancel requested",
  RETURNED_TO_SENDER: "Returned to sender",
  LOST: "Lost in transit",
  AWAITING_RETURN: "Awaiting return",
  RETURN_IN_TRANSIT: "Return in transit",
  // buyer cases
  NEEDS_RESPONSE: "Needs response",
  UNDER_REVIEW: "Under review",
  // payout accounts
  PENDING_VERIFICATION: "Waiting for verification",
  VERIFIED: "Verified",
};

export function statusLabel(status: string): string {
  return STATUS_LABELS[status] ?? status.replaceAll("_", " ").toLowerCase();
}

/** Pill for a shipment: "failed" on its own reads as a payment problem, so say what failed. */
export function ShipmentStatusPill({ status }: { status: string }) {
  return <StatusPill status={status} label={status === "FAILED" ? "Delivery failed" : undefined} />;
}

export function StatusPill({ status, label }: { status: string; label?: string }) {
  const theme = useTheme();
  const tone = ((): { bg: ColorValue; fg: ColorValue } => {
    switch (status) {
      case "ACTIVE": case "PUBLISHED": case "PAID": case "DELIVERED": case "SUCCEEDED":
      case "APPROVED": case "COMPLETED": case "FULFILLED": case "REFUNDED": case "VERIFIED":
        return { bg: theme.successSurface, fg: theme.success };
      case "PENDING_REVIEW": case "PROCESSING": case "ACCEPTED": case "IN_TRANSIT":
      case "OUT_FOR_DELIVERY": case "PAYMENT_PENDING": case "PENDING": case "REQUESTED":
      case "DISPATCHED": case "PARTIALLY_FULFILLED": case "RETURN_REQUESTED":
      case "LABEL_PENDING": case "READY_TO_DISPATCH": case "PARTIALLY_DISPATCHED":
      case "CANCEL_REQUESTED": case "AWAITING_RETURN": case "RETURN_IN_TRANSIT":
      case "NEEDS_RESPONSE": case "UNDER_REVIEW": case "PARTIALLY_REFUNDED": case "PENDING_VERIFICATION":
        return { bg: theme.warningSurface, fg: theme.warning };
      case "REJECTED": case "SUSPENDED": case "CANCELLED": case "FAILED":
      case "PAYMENT_FAILED": case "RETURNED_TO_SENDER": case "LOST":
        return { bg: theme.errorSurface, fg: theme.error };
      default:
        return { bg: theme.backgroundElement, fg: theme.textSecondary };
    }
  })();
  return (
    <View style={[styles.pill, { backgroundColor: tone.bg }]}>
      <Text style={[styles.pillText, { color: tone.fg }]}>
        {label ?? statusLabel(status)}
      </Text>
    </View>
  );
}

/**
 * Seller-side "Ship by 20 Dec" line for an order still waiting to be dispatched. An overdue date is shown
 * in the error colour. Nothing is shown once the order is shipped, cancelled or fully refunded
 * (`unshipped` false = every item is dispatched or cancelled; undefined = unknown, e.g. in a list row).
 */
export function SellerShipBy({ shipBy, status, refundStatus, unshipped }: {
  shipBy: string | null | undefined;
  status: string;
  refundStatus?: string | null;
  unshipped?: boolean;
}) {
  const theme = useTheme();
  const note = refundStatus === "REFUNDED" ? null : shipByNote(shipBy, status, unshipped);
  if (!note) return null;
  return (
    <ThemedText type={note.overdue ? "smallBold" : "small"}
      style={{ color: note.overdue ? theme.error : theme.textSecondary }}>
      {note.text}
    </ThemedText>
  );
}

/**
 * Buyer-facing seller identity badge — "Business" chip for shops backed by a
 * Business Account, plus a verified checkmark once Stripe identity
 * verification has cleared. Individual sellers show nothing extra; the
 * shop name alone is enough.
 */
export function SellerTypeBadge({
  sellerType,
  verificationStatus,
}: {
  sellerType: string;
  verificationStatus?: string;
}) {
  const theme = useTheme();
  if (sellerType !== "BUSINESS" && verificationStatus !== "VERIFIED") return null;
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
      {sellerType === "BUSINESS" ? (
        <View style={[styles.pill, { backgroundColor: theme.backgroundElement, flexDirection: "row", gap: 4 }]}>
          <Ionicons name="briefcase" size={11} color={theme.textSecondary} />
          <Text style={[styles.pillText, { color: theme.textSecondary }]}>Business</Text>
        </View>
      ) : null}
      {verificationStatus === "VERIFIED" ? (
        <Ionicons name="checkmark-circle" size={16} color={theme.success} accessibilityLabel="Verified seller" />
      ) : null}
    </View>
  );
}

// ------------------------------------------------------------------ product card (grid)

/** The shop, plus the condition when the item is not new. */
function sellerLine(product: ProductCard): string {
  const used = product.condition && product.condition !== "NEW" ? conditionLabel(product.condition) : null;
  return used ? `${product.shopName} · ${used}` : product.shopName;
}

/** Stand-in for a listing without photos: a soft panel with a shopping-bag badge, not a flat block. */
function ProductPlaceholder() {
  const theme = useTheme();
  return (
    <View style={styles.placeholder} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <View style={[styles.placeholderBlob, styles.placeholderBlobTop, { backgroundColor: theme.categoryShop }]} />
      <View style={[styles.placeholderBlob, styles.placeholderBlobBottom, { backgroundColor: theme.categoryShop }]} />
      <View style={[styles.placeholderBadge, { backgroundColor: theme.surface }]}>
        <Ionicons name="bag-handle-outline" size={26} color={theme.categoryShop} />
      </View>
    </View>
  );
}

/** Grid card: rounded photo with a save button, then price, name and the shop line. */
export function ShopProductCard({
  product,
  onPress,
  onFavourite,
  width,
}: {
  product: ProductCard;
  onPress: () => void;
  onFavourite?: () => void;
  width: number;
}) {
  const theme = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${product.name}, ${formatMoney(product.price)}`}
      style={({ pressed }) => [styles.card, { width }, pressed && styles.cardPressed]}
    >
      <View style={[styles.cardImageWrap, { backgroundColor: theme.categoryShopSubtle }]}>
        {product.imageUrl ? (
          <Image source={{ uri: product.imageUrl }} style={styles.cardImage} resizeMode="cover" />
        ) : (
          <ProductPlaceholder />
        )}
        {onFavourite ? (
          <Pressable
            onPress={onFavourite}
            accessibilityRole="button"
            accessibilityLabel={product.favourited ? "Remove from favourites" : "Add to favourites"}
            style={[styles.heart, Elevation[1], { backgroundColor: theme.surfaceRaised }]}
            hitSlop={8}
          >
            <Ionicons
              name={product.favourited ? "heart" : "heart-outline"}
              size={18}
              color={product.favourited ? theme.like : theme.textPrimary}
            />
          </Pressable>
        ) : null}
        {!product.available ? (
          <View style={[styles.soldOut, { backgroundColor: theme.mediaScrimStrong }]}>
            <Text style={[styles.soldOutText, { color: theme.staticWhite }]}>Sold</Text>
          </View>
        ) : null}
      </View>
      <View style={styles.cardBody}>
        <PriceText money={product.price} compareAt={product.compareAtPrice} style={TextStyles.headline} />
        <ThemedText numberOfLines={1} style={TextStyles.secondary} themeColor="textPrimary">
          {product.name}
        </ThemedText>
        <View style={styles.cardMeta}>
          <Ionicons name="storefront-outline" size={13} color={theme.categoryShop} />
          <ThemedText numberOfLines={1} style={[TextStyles.caption, styles.flex]} themeColor="textSecondary">
            {sellerLine(product)}
          </ThemedText>
        </View>
      </View>
    </Pressable>
  );
}

// ------------------------------------------------------------------ chips / headers

export function Chip({
  label,
  selected,
  onPress,
}: {
  label: string;
  selected?: boolean;
  onPress?: () => void;
}) {
  const theme = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected: !!selected }}
      style={({ pressed }) => [
        styles.chip,
        {
          backgroundColor: selected ? theme.inverseBackground : theme.surface,
          borderColor: selected ? theme.inverseBackground : theme.borderDefault,
        },
        pressed && styles.cardPressed,
      ]}
    >
      <Text style={[styles.chipText, { color: selected ? theme.inverseText : theme.text }]}>
        {label}
      </Text>
    </Pressable>
  );
}

/**
 * Segmented-control tabs — equal-width segments in a rounded track, the active
 * one raised as a pill. Use for in-screen tab switching (seller Manage, order
 * filters); cleaner and more compact than a row of floating chips.
 */
export function SegmentedTabs<T extends string>({
  tabs,
  active,
  onChange,
}: {
  tabs: readonly { key: T; label: string }[];
  active: T;
  onChange: (key: T) => void;
}) {
  const theme = useTheme();
  return (
    <View style={[styles.segmentedTrack, { backgroundColor: theme.backgroundElement }]}>
      {tabs.map((tab) => {
        const selected = tab.key === active;
        return (
          <Pressable
            key={tab.key}
            onPress={() => onChange(tab.key)}
            accessibilityRole="tab"
            accessibilityState={{ selected }}
            style={({ pressed }) => [
              styles.segment,
              selected && {
                backgroundColor: theme.background,
                shadowColor: StaticColors.black,
                shadowOpacity: 0.12,
                shadowRadius: 4,
                shadowOffset: { width: 0, height: 1 },
                elevation: 2,
              },
              pressed && !selected && { opacity: 0.7 },
            ]}
          >
            <Text style={[
              styles.segmentLabel,
              { color: selected ? theme.text : theme.textSecondary,
                fontFamily: selected ? Fonts.bold : Fonts.medium },
            ]}>
              {tab.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export function ShopHeader({
  title,
  subtitle,
  right,
}: {
  title: string;
  subtitle?: string;
  right?: React.ReactNode;
}) {
  const theme = useTheme();
  return (
    <View style={[styles.header, { borderBottomColor: theme.border }]}>
      <View style={styles.headerText}>
        <ThemedText type="title" style={{ color: theme.text }}>{title}</ThemedText>
        {subtitle ? (
          <ThemedText type="small" style={{ color: theme.textSecondary }}>{subtitle}</ThemedText>
        ) : null}
      </View>
      {right}
    </View>
  );
}

export function ShopEmpty({
  icon,
  title,
  message,
  action,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  title: string;
  message?: string;
  action?: React.ReactNode;
}) {
  const theme = useTheme();
  return (
    <ThemedView style={styles.empty}>
      <Ionicons name={icon} size={40} color={theme.textMuted} />
      {/* Same scale as the app's other empty states (the 32pt subtitle dwarfed the page). */}
      <ThemedText style={[TextStyles.title, styles.emptyTitle, { color: theme.text }]} accessibilityRole="header">
        {title}
      </ThemedText>
      {message ? (
        <ThemedText type="small" style={[styles.emptyMsg, { color: theme.textSecondary }]}>
          {message}
        </ThemedText>
      ) : null}
      {action}
    </ThemedView>
  );
}

/** Calm stand-in when the Shop is switched off for the viewer's active community (not an error). */
export function ShopUnavailableState() {
  return (
    <ShopEmpty icon="storefront-outline" title="Shop isn't available in this community"
      message="The marketplace isn't open for your current community. Switch community to browse it — your orders and seller tools still work." />
  );
}

export function RatingStars({ rating, count }: { rating: number | null; count?: number }) {
  const theme = useTheme();
  if (rating == null) {
    return <ThemedText type="small" style={{ color: theme.textMuted }}>No reviews yet</ThemedText>;
  }
  return (
    <View style={styles.ratingRow}>
      {[1, 2, 3, 4, 5].map((star) => (
        <Ionicons
          key={star}
          name={rating >= star - 0.25 ? "star" : "star-outline"}
          size={13}
          color={theme.warning}
        />
      ))}
      <ThemedText type="small" style={{ color: theme.textSecondary }}>
        {rating.toFixed(1)}{count != null ? ` (${count})` : ""}
      </ThemedText>
    </View>
  );
}

export function SectionTitle({ title, style }: { title: string; style?: StyleProp<ViewStyle> }) {
  const theme = useTheme();
  return (
    <ThemedText style={[TextStyles.headline, styles.section, { color: theme.text }, style]}>
      {title}
    </ThemedText>
  );
}

export const shopStyles = StyleSheet.create({
  root: { flex: 1 },
  content: { padding: 16, gap: 16 },
  grid: { gap: 12 },
  row: { flexDirection: "row", alignItems: "center", gap: 10 },
});

const styles = StyleSheet.create({
  priceRow: { flexDirection: "row", alignItems: "baseline", gap: 6 },
  price: { ...TextStyles.name },
  compareAt: { fontSize: 12, textDecorationLine: "line-through" },
  pill: { borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4, alignSelf: "flex-start" },
  pillText: { fontSize: 11, fontFamily: Fonts.bold, letterSpacing: 0.3, textTransform: "capitalize" },
  flex: { flex: 1 },
  card: { borderRadius: BorderRadius.lg },
  cardPressed: { opacity: 0.85 },
  cardImageWrap: { aspectRatio: 1, borderRadius: BorderRadius.lg, overflow: "hidden", justifyContent: "center" },
  cardImage: { width: "100%", height: "100%" },
  placeholder: { position: "absolute", top: 0, right: 0, bottom: 0, left: 0, alignItems: "center", justifyContent: "center", overflow: "hidden" },
  placeholderBlob: { position: "absolute", borderRadius: 999, opacity: 0.08 },
  placeholderBlobTop: { width: "70%", aspectRatio: 1, top: "-18%", left: "-14%" },
  placeholderBlobBottom: { width: "60%", aspectRatio: 1, bottom: "-16%", right: "-12%" },
  placeholderBadge: {
    width: 56, height: 56, borderRadius: 28, alignItems: "center", justifyContent: "center",
    shadowColor: StaticColors.black, shadowOpacity: 0.08, shadowRadius: 6, shadowOffset: { width: 0, height: 2 }, elevation: 1,
  },
  heart: {
    position: "absolute", top: Spacing.two, right: Spacing.two, width: 34, height: 34,
    borderRadius: BorderRadius.full, alignItems: "center", justifyContent: "center",
  },
  soldOut: {
    position: "absolute", left: 8, bottom: 8, borderRadius: 8,
    paddingHorizontal: 8, paddingVertical: 3,
  },
  soldOutText: { fontSize: 10, fontFamily: Fonts.bold },
  cardBody: { paddingTop: Spacing.two, gap: 2 },
  cardMeta: { flexDirection: "row", alignItems: "center", gap: Spacing.one },
  chip: { borderRadius: 999, borderWidth: 1, paddingHorizontal: 14, paddingVertical: 8 },
  chipText: { fontSize: 13, fontFamily: Fonts.semiBold },
  segmentedTrack: {
    flexDirection: "row", borderRadius: 12, padding: 3, marginHorizontal: 16,
  },
  segment: { flex: 1, alignItems: "center", paddingVertical: 7, borderRadius: 9 },
  segmentLabel: { fontSize: 13 },
  header: {
    flexDirection: "row", alignItems: "center", justifyContent: "space-between",
    paddingHorizontal: 16, paddingVertical: 14, borderBottomWidth: StyleSheet.hairlineWidth,
  },
  headerText: { gap: 2, flex: 1 },
  empty: { alignItems: "center", justifyContent: "center", padding: 32, gap: 10 },
  emptyTitle: { textAlign: "center" },
  emptyMsg: { textAlign: "center" },
  ratingRow: { flexDirection: "row", alignItems: "center", gap: 2 },
  section: { marginTop: 4, marginBottom: 2 },
});

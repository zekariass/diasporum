/**
 * Country picker bottom sheet.
 * Slides up over a dimmed backdrop, can be dragged down to dismiss, and lists
 * countries A–Z with flags, demonyms, sticky letter headers and live search
 * (name, demonym or ISO code). The current choice is pinned at the top.
 */

import React, { memo, useCallback, useEffect, useMemo, useState } from 'react';
import {
  Animated,
  Modal,
  PanResponder,
  Pressable,
  SectionList,
  StyleSheet,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';

import { ThemedText } from '@/components/themed-text';
import { t } from '@/core/i18n';
import { useTheme } from '@/hooks/use-theme';
import { PrimaryButton } from '@/shared/components/primary-button';
import { BorderRadius, Spacing } from '@/shared/theme/spacing';
import type { CountryView } from '@/features/communities/types/community-types';
import {
  filterCountries,
  groupCountriesByLetter,
  type CountrySection,
} from '@/features/onboarding/utils/country-search';
import { StaticColors, blackAlpha } from '@/constants/theme';

type IconName = React.ComponentProps<typeof Ionicons>['name'];

export function CountryFlag({ emoji, size = 40 }: { emoji: string | null | undefined; size?: number }) {
  const theme = useTheme();
  return (
    <View
      style={[
        styles.flag,
        { width: size, height: size, borderRadius: size / 2, backgroundColor: theme.backgroundElement },
      ]}>
      <ThemedText style={{ fontSize: size * 0.6, lineHeight: size * 0.78 }}>{emoji ?? '🌍'}</ThemedText>
    </View>
  );
}

const CountryRow = memo(function CountryRow({
  country,
  selected,
  onPress,
}: {
  country: CountryView;
  selected: boolean;
  onPress: (country: CountryView) => void;
}) {
  const theme = useTheme();
  return (
    <Pressable
      onPress={() => onPress(country)}
      accessibilityRole="button"
      accessibilityLabel={country.name}
      accessibilityState={{ selected }}
      style={({ pressed }) => [
        styles.row,
        selected && { backgroundColor: theme.brandSubtle },
        pressed && !selected && { backgroundColor: theme.backgroundElement },
      ]}>
      <CountryFlag emoji={country.flagEmoji} />
      <View style={styles.rowText}>
        <ThemedText
          numberOfLines={1}
          style={[styles.rowName, selected && { color: theme.brand }]}>
          {country.name}
        </ThemedText>
        {country.demonym ? (
          <ThemedText numberOfLines={1} style={styles.rowSub} themeColor="textSecondary">
            {country.demonym}
          </ThemedText>
        ) : null}
      </View>
      <View
        style={[
          styles.radio,
          { borderColor: selected ? theme.brand : theme.border },
          selected && { backgroundColor: theme.brand },
        ]}>
        {selected ? <Ionicons name="checkmark" size={14} color={theme.textOnBrand} /> : null}
      </View>
    </Pressable>
  );
});

function SkeletonRows() {
  const theme = useTheme();
  return (
    <View style={styles.skeleton} accessibilityLabel={t('onboarding.loadingCountries')}>
      {Array.from({ length: 7 }, (_, i) => (
        <View key={i} style={styles.row}>
          <View style={[styles.skelFlag, { backgroundColor: theme.backgroundElement }]} />
          <View style={styles.rowText}>
            <View style={[styles.skelLine, { width: `${48 + ((i * 17) % 35)}%`, backgroundColor: theme.backgroundElement }]} />
            <View style={[styles.skelLine, styles.skelLineSmall, { backgroundColor: theme.backgroundElement }]} />
          </View>
        </View>
      ))}
    </View>
  );
}

export function CountryPickerSheet({
  visible,
  title,
  subtitle,
  icon = 'earth-outline',
  countries,
  selectedId,
  onSelect,
  onClose,
  loading = false,
  error = null,
  onRetry,
}: {
  visible: boolean;
  title: string;
  subtitle?: string;
  icon?: IconName;
  countries: readonly CountryView[];
  selectedId: string | null;
  onSelect: (country: CountryView) => void;
  onClose: () => void;
  loading?: boolean;
  error?: string | null;
  onRetry?: () => void;
}) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();
  const sheetHeight = Math.min(windowHeight * 0.88, 760);
  const [translateY] = useState(() => new Animated.Value(sheetHeight));
  const [query, setQuery] = useState('');

  useEffect(() => {
    if (!visible) return;
    translateY.setValue(sheetHeight);
    Animated.spring(translateY, {
      toValue: 0,
      damping: 24,
      stiffness: 240,
      mass: 0.9,
      useNativeDriver: true,
    }).start();
  }, [visible, sheetHeight, translateY]);

  const close = useCallback(() => {
    setQuery('');
    onClose();
  }, [onClose]);

  const pick = useCallback(
    (country: CountryView) => {
      onSelect(country);
      close();
    },
    [onSelect, close],
  );

  const dragToDismiss = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_, g) => g.dy > 4 && Math.abs(g.dy) > Math.abs(g.dx),
        onPanResponderMove: (_, g) => translateY.setValue(Math.max(0, g.dy)),
        onPanResponderRelease: (_, g) => {
          if (g.dy > 120 || g.vy > 1.2) {
            Animated.timing(translateY, {
              toValue: sheetHeight,
              duration: 180,
              useNativeDriver: true,
            }).start(close);
          } else {
            Animated.spring(translateY, { toValue: 0, damping: 20, stiffness: 260, useNativeDriver: true }).start();
          }
        },
      }),
    [translateY, sheetHeight, close],
  );

  const backdropOpacity = translateY.interpolate({
    inputRange: [0, sheetHeight],
    outputRange: [1, 0],
    extrapolate: 'clamp',
  });

  const filtered = useMemo(() => filterCountries(countries, query), [countries, query]);
  const sections = useMemo(() => groupCountriesByLetter(filtered), [filtered]);
  const selected = countries.find((c) => c.id === selectedId) ?? null;
  const searching = query.trim().length > 0;

  let content: React.ReactNode;
  if (loading) {
    content = <SkeletonRows />;
  } else if (error) {
    content = (
      <View style={styles.state}>
        <View style={[styles.stateIcon, { backgroundColor: theme.errorSurface }]}>
          <Ionicons name="cloud-offline-outline" size={26} color={theme.error} />
        </View>
        <ThemedText style={styles.stateTitle}>{t('onboarding.countriesFailedTitle')}</ThemedText>
        <ThemedText style={styles.stateBody} themeColor="textSecondary">{error}</ThemedText>
        {onRetry ? (
          <PrimaryButton label={t('common.retry')} onPress={onRetry} style={styles.retry} />
        ) : null}
      </View>
    );
  } else {
    content = (
      <SectionList<CountryView, CountrySection>
        sections={sections}
        keyExtractor={(item) => item.id}
        stickySectionHeadersEnabled
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        showsVerticalScrollIndicator={false}
        initialNumToRender={20}
        contentContainerStyle={[styles.listContent, { paddingBottom: Math.max(insets.bottom, Spacing.three) + Spacing.three }]}
        ListHeaderComponent={
          selected && !searching ? (
            <View style={styles.pinned}>
              <ThemedText style={styles.sectionLabel} themeColor="textSecondary">
                {t('onboarding.yourSelection')}
              </ThemedText>
              <CountryRow country={selected} selected onPress={pick} />
            </View>
          ) : undefined
        }
        renderSectionHeader={({ section }) => (
          <View style={[styles.sectionHeader, { backgroundColor: theme.background }]}>
            <ThemedText style={styles.sectionLabel} themeColor="textSecondary">
              {section.title}
            </ThemedText>
          </View>
        )}
        renderItem={({ item }) => (
          <CountryRow country={item} selected={item.id === selectedId} onPress={pick} />
        )}
        ListEmptyComponent={
          <View style={styles.state}>
            <View style={[styles.stateIcon, { backgroundColor: theme.brandSubtle }]}>
              <Ionicons name="search" size={24} color={theme.brand} />
            </View>
            <ThemedText style={styles.stateTitle}>
              {t('onboarding.noCountriesMatch', { query: query.trim() })}
            </ThemedText>
            <ThemedText style={styles.stateBody} themeColor="textSecondary">
              {t('onboarding.noCountriesHint')}
            </ThemedText>
          </View>
        }
      />
    );
  }

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={close}>
      <View style={styles.root}>
        <Animated.View style={[StyleSheet.absoluteFill, styles.backdrop, { opacity: backdropOpacity }]}>
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={close}
            accessibilityRole="button"
            accessibilityLabel={t('common.closeNamed', { name: title })}
          />
        </Animated.View>

        <Animated.View
          accessibilityViewIsModal
          style={[
            styles.sheet,
            { height: sheetHeight, backgroundColor: theme.background, transform: [{ translateY }] },
          ]}>
          <View {...dragToDismiss.panHandlers}>
            <View style={styles.handleArea}>
              <View style={[styles.handle, { backgroundColor: theme.border }]} />
            </View>
            <View style={styles.header}>
              <View style={[styles.headerIcon, { backgroundColor: theme.brandSubtle }]}>
                <Ionicons name={icon} size={20} color={theme.brand} />
              </View>
              <View style={styles.headerText}>
                <ThemedText style={styles.title} accessibilityRole="header">{title}</ThemedText>
                {subtitle ? (
                  <ThemedText style={styles.subtitle} themeColor="textSecondary">{subtitle}</ThemedText>
                ) : null}
              </View>
              <Pressable
                onPress={close}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel={t('common.close')}
                style={({ pressed }) => [
                  styles.closeButton,
                  { backgroundColor: theme.backgroundElement },
                  pressed && styles.pressed,
                ]}>
                <Ionicons name="close" size={18} color={theme.text} />
              </Pressable>
            </View>
          </View>

          <View style={[styles.search, { backgroundColor: theme.backgroundElement }]}>
            <Ionicons name="search" size={18} color={theme.textSecondary} />
            <TextInput
              value={query}
              onChangeText={setQuery}
              placeholder={t('onboarding.searchCountryPlaceholder')}
              placeholderTextColor={theme.textSecondary}
              accessibilityLabel={t('onboarding.searchCountry')}
              autoCorrect={false}
              autoCapitalize="none"
              returnKeyType="search"
              style={[styles.searchInput, { color: theme.text }]}
            />
            {query ? (
              <Pressable
                onPress={() => setQuery('')}
                hitSlop={10}
                accessibilityRole="button"
                accessibilityLabel={t('common.clearSearch')}>
                <Ionicons name="close-circle" size={18} color={theme.textSecondary} />
              </Pressable>
            ) : null}
          </View>

          <View style={styles.body}>{content}</View>
        </Animated.View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, justifyContent: 'flex-end' },
  backdrop: { backgroundColor: blackAlpha(0.55) },
  sheet: {
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    overflow: 'hidden',
    shadowColor: StaticColors.black,
    shadowOpacity: 0.18,
    shadowRadius: 24,
    shadowOffset: { width: 0, height: -6 },
    elevation: 24,
  },
  handleArea: { alignItems: 'center', paddingTop: Spacing.two + 2, paddingBottom: Spacing.one },
  handle: { width: 40, height: 5, borderRadius: 3 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three - 4,
    paddingHorizontal: Spacing.four,
    paddingTop: Spacing.two,
    paddingBottom: Spacing.three,
  },
  headerIcon: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  headerText: { flex: 1, gap: 2 },
  title: { fontSize: 19, lineHeight: 24, fontWeight: '800', letterSpacing: -0.3 },
  subtitle: { fontSize: 13, lineHeight: 18 },
  closeButton: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
  pressed: { opacity: 0.6 },
  search: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    marginHorizontal: Spacing.four,
    marginBottom: Spacing.two,
    paddingHorizontal: Spacing.three,
    minHeight: 48,
    borderRadius: BorderRadius.full,
  },
  searchInput: { flex: 1, fontSize: 15, paddingVertical: Spacing.two },
  body: { flex: 1 },
  listContent: { paddingHorizontal: Spacing.three },
  pinned: { paddingTop: Spacing.two, gap: 2 },
  sectionHeader: { paddingHorizontal: Spacing.two, paddingTop: Spacing.three, paddingBottom: Spacing.one },
  sectionLabel: {
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 0.8,
    textTransform: 'uppercase',
    paddingHorizontal: Spacing.two,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three - 4,
    minHeight: 60,
    paddingHorizontal: Spacing.two,
    paddingVertical: Spacing.two,
    borderRadius: BorderRadius.md,
  },
  flag: { alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  rowText: { flex: 1, gap: 2 },
  rowName: { fontSize: 16, fontWeight: '600' },
  rowSub: { fontSize: 13 },
  radio: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  skeleton: { paddingHorizontal: Spacing.three, paddingTop: Spacing.two },
  skelFlag: { width: 40, height: 40, borderRadius: 20 },
  skelLine: { height: 12, borderRadius: 6 },
  skelLineSmall: { width: '28%', height: 10, marginTop: 6 },
  state: {
    alignItems: 'center',
    gap: Spacing.two,
    paddingHorizontal: Spacing.five,
    paddingTop: Spacing.six,
  },
  stateIcon: { width: 56, height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center', marginBottom: Spacing.one },
  stateTitle: { fontSize: 16, fontWeight: '700', textAlign: 'center' },
  stateBody: { fontSize: 14, lineHeight: 20, textAlign: 'center' },
  retry: { marginTop: Spacing.two, alignSelf: 'stretch', borderRadius: BorderRadius.md },
});

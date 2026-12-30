/**
 * "Add other communities" — optional extras to read alongside the home
 * community, which is chosen from the user's countries. They are joined once
 * onboarding completes.
 */

import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { useTheme } from '@/hooks/use-theme';
import { Sheet } from '@/shared/components/sheet';
import { PrimaryButton } from '@/shared/components/primary-button';
import { Spacing } from '@/shared/theme/spacing';
import { useSession } from '@/core/session/session-provider';
import { ApiError } from '@/core/api/api-error';
import { t } from '@/core/i18n';
import { createCommunityApi } from '@/features/communities/services/community-api';
import type { CommunityView } from '@/features/communities/types/community-types';
import { useCountriesById } from '../hooks/use-countries-by-id';
import { byRelevance, listedCommunities } from '../utils/starting-communities';
import { CommunityChoiceList } from './community-choice-list';
import { CommunitySearchField } from './community-search-field';

export function OtherCommunitiesSheet({
  visible,
  onClose,
  homeCommunityId,
  chosen,
  onToggle,
}: {
  visible: boolean;
  onClose: () => void;
  homeCommunityId: string;
  chosen: readonly string[];
  onToggle: (id: string) => void;
}) {
  const theme = useTheme();
  const { apiClient, session } = useSession();
  const origin = session?.profile?.originCountryId;
  const current = session?.profile?.currentCountryId;
  const [items, setItems] = useState<CommunityView[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const countries = useCountriesById(apiClient);

  const load = useCallback(async () => {
    setError(null);
    try {
      const res = await createCommunityApi(apiClient).availableCommunities();
      setItems(byRelevance(res.items.filter((c) => c.active && c.id !== homeCommunityId), origin, current));
    } catch (e) {
      setError(ApiError.isApiError(e) ? e.userMessage : t('onboarding.communitiesLoadFailed'));
    }
  }, [apiClient, homeCommunityId, origin, current]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (visible && items === null) void load();
  }, [visible, items, load]);

  return (
    <Sheet
      visible={visible}
      title={t('onboarding.addOtherCommunities')}
      onClose={onClose}
      footer={
        <PrimaryButton
          label={
            chosen.length === 0
              ? t('common.done')
              : chosen.length === 1
                ? t('onboarding.addCommunitiesOne')
                : t('onboarding.addCommunitiesMany', { count: chosen.length })
          }
          onPress={onClose}
        />
      }
    >
      <ThemedText style={styles.intro} themeColor="textSecondary">
        {t('onboarding.othersIntro')}
      </ThemedText>
      {error ? (
        <View style={styles.state}>
          <ThemedText style={{ color: theme.error }}>{error}</ThemedText>
          <PrimaryButton label={t('common.retry')} variant="secondary" onPress={() => void load()} />
        </View>
      ) : items === null ? (
        <View style={styles.state}>
          <ActivityIndicator color={theme.brand} />
        </View>
      ) : items.length === 0 ? (
        <View style={styles.state}>
          <ThemedText themeColor="textSecondary" style={styles.center}>
            {t('onboarding.noOtherCommunities')}
          </ThemedText>
        </View>
      ) : (
        <>
          <CommunitySearchField value={query} onChange={setQuery} />
          <CommunityChoiceList
            items={listedCommunities(items, chosen, query, session?.profile)}
            chosen={chosen}
            onToggle={onToggle}
            countries={countries}
            member={session?.profile}
          />
          {listedCommunities(items, chosen, query, session?.profile).length === 0 ? (
            <ThemedText themeColor="textSecondary" style={styles.center}>
              {query.trim() ? t('onboarding.noCommunityMatch') : t('onboarding.noneShareCountries')}
            </ThemedText>
          ) : null}
        </>
      )}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  intro: { fontSize: 14, lineHeight: 20 },
  state: { paddingVertical: Spacing.four, alignItems: 'center', gap: Spacing.three },
  center: { textAlign: 'center' },
});

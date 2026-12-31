import React, { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { safeBackOrHome } from '@/core/navigation/safe-back';
import { Ionicons } from '@expo/vector-icons';
import { ThemedText } from '@/components/themed-text';
import { PrimaryButton } from '@/shared/components/primary-button';
import { DobSelect } from '@/shared/components/dob-select';
import { useTheme } from '@/hooks/use-theme';
import { useSession } from '@/core/session/session-provider';
import { ApiError } from '@/core/api/api-error';
import { Spacing } from '@/shared/theme/spacing';
import { ageFrom, toIsoDate } from '@/shared/utils/date-of-birth';
import { StepQuestion, WizardHeader } from '../components/wizard-ui';
import { DatingRow, DatingScreen, RowCard } from '../components/dating-kit';
import { matchmakingError } from '../services/matchmaking-errors';
import { TextStyles } from '@/shared/theme/text-styles';

/**
 * One-time date-of-birth collection shown when the account has no stored
 * DOB (eligibility reason DOB_REQUIRED). The save writes the shared
 * account `date_of_birth` field and stamps the adult-eligibility
 * confirmation; the backend then re-resolves eligibility — 18+ continues
 * to setup, under-18 lands on the adults-only screen. DOB is immutable:
 * the backend rejects any second write, so this screen never reappears
 * once a value exists.
 */
export default function DatingDobScreen({ onSaved }: { onSaved: () => void }) {
  const theme = useTheme();
  const { updateProfile } = useSession();
  const [picked, setPicked] = useState<Date | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const age = picked ? ageFrom(picked) : null;

  const save = async () => {
    if (!picked || saving) return;
    setSaving(true);
    setError(null);
    try {
      await updateProfile({ dateOfBirth: toIsoDate(picked) });
      onSaved();
    } catch (cause) {
      // 409 DATE_OF_BIRTH_ALREADY_SET — DOB was stored elsewhere already;
      // re-resolve eligibility instead of blocking the user on a conflict.
      if (ApiError.isApiError(cause) && cause.httpStatus === 409) {
        onSaved();
        return;
      }
      setError(matchmakingError(cause, 'Your date of birth could not be saved.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <DatingScreen>
      <WizardHeader step={0} total={5} onBack={safeBackOrHome} />
      <ScrollView contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled">
        <StepQuestion icon="heart-outline" stage="Basic profile"
          title="When is your birthday?"
          description="Dating is for members aged 18 or older. People see your age, never your birthday." />

        <View style={styles.field}>
          <DobSelect value={picked}
            inputStyle={{ backgroundColor: theme.surfaceRaised }}
            onChange={(date) => { setPicked(date); if (date) setError(null); }} />
          <ThemedText style={TextStyles.caption} themeColor="textSecondary">
            {"Set once — it can't be edited afterwards."}
          </ThemedText>
          {age != null && age >= 18 ? (
            <View style={styles.age}>
              <Ionicons name="checkmark" size={18} color={theme.success} />
              <ThemedText style={TextStyles.secondary} themeColor="textSecondary">
                {`You'll appear as ${age}`}
              </ThemedText>
            </View>
          ) : null}
        </View>

        <RowCard>
          <DatingRow icon="shield-checkmark-outline" title="Separate from your community"
            subtitle="Your dating profile is only shown to people who are also dating. You can pause or delete it anytime." />
        </RowCard>
      </ScrollView>

      <View style={styles.footer}>
        {error ? (
          <ThemedText style={TextStyles.caption} themeColor="danger"
            accessibilityRole="alert">
            {error}
          </ThemedText>
        ) : null}
        <PrimaryButton label="Continue" onPress={() => void save()}
          loading={saving} disabled={!picked || saving} />
      </View>
    </DatingScreen>
  );
}

const styles = StyleSheet.create({
  content: {
    paddingHorizontal: Spacing.four, paddingTop: 12,
    paddingBottom: Spacing.five, gap: Spacing.four,
  },
  field: { gap: Spacing.two },
  age: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  footer: {
    gap: Spacing.two, paddingHorizontal: Spacing.four, paddingVertical: Spacing.three,
  },
});

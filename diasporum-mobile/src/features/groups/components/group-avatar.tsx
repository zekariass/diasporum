/**
 * Avatars for groups: one person (photo or coloured initials) and the
 * two-person stacked group avatar — one disc top-right, one bottom-left with
 * a canvas-coloured ring. Groups have no photo in stage 1; with fewer than
 * two other members the group shows a people icon instead.
 */
import React from 'react';
import { Image } from 'expo-image';
import { StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { ThemedText } from '@/components/themed-text';
import { useTheme } from '@/hooks/use-theme';
import { accentFor, twoInitials } from '@/shared/utils/identity-accent';
import type { Person } from '../types/group-types';

export function PersonAvatar({ person, size = 40, dashed = false }: {
  person: Pick<Person, 'userId' | 'displayName' | 'avatarUrl'>;
  size?: number;
  /** Dashed accent ring: an invited person who hasn't joined. */
  dashed?: boolean;
}) {
  const theme = useTheme();
  const accent = accentFor(theme, person.userId || person.displayName);
  const shape = { width: size, height: size, borderRadius: size / 2 };
  return (
    <View
      style={[styles.disc, shape, { backgroundColor: accent.bg },
        dashed && { borderWidth: 2, borderStyle: 'dashed', borderColor: accent.fg }]}
      accessible={false}
      importantForAccessibility="no-hide-descendants"
    >
      {person.avatarUrl ? (
        <Image transition={150} source={{ uri: person.avatarUrl }} style={shape} />
      ) : (
        <ThemedText
          style={[styles.initials, { color: accent.fg, fontSize: Math.round(size * 0.36) }]}
          allowFontScaling={false}
        >
          {twoInitials(person.displayName)}
        </ThemedText>
      )}
    </View>
  );
}

export function GroupAvatar({ people, size = 52 }: { people: Person[]; size?: number }) {
  const theme = useTheme();
  if (people.length < 2) {
    return (
      <View
        style={[styles.disc, { width: size, height: size, borderRadius: size / 2, backgroundColor: theme.brandSubtle }]}
        importantForAccessibility="no-hide-descendants"
      >
        <Ionicons name="people-outline" size={Math.round(size * 0.46)} color={theme.textOnBrandSubtle} />
      </View>
    );
  }
  const inner = Math.round(size * 0.66);
  const ring = size >= 80 ? 3 : 2;
  return (
    <View style={{ width: size, height: size }} importantForAccessibility="no-hide-descendants">
      <View style={styles.topRight}>
        <PersonAvatar person={people[0]} size={inner} />
      </View>
      <View
        style={[styles.bottomLeft, {
          borderRadius: (inner + ring * 2) / 2, padding: ring, margin: -ring, backgroundColor: theme.canvas,
        }]}
      >
        <PersonAvatar person={people[1]} size={inner} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  disc: { alignItems: 'center', justifyContent: 'center', overflow: 'hidden', flexShrink: 0 },
  initials: { fontWeight: '700' },
  topRight: { position: 'absolute', top: 0, right: 0 },
  bottomLeft: { position: 'absolute', bottom: 0, left: 0 },
});

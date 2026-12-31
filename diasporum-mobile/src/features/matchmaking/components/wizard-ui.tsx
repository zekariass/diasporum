import React, { useEffect, useState } from 'react';
import {
  Animated, Pressable, StyleSheet, View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { ThemedText } from '@/components/themed-text';
import { useTheme } from '@/hooks/use-theme';
import { RoundIconButton } from '@/shared/components/concept-kit';
import { BorderRadius, Spacing } from '@/shared/theme/spacing';
import { TextStyles } from '@/shared/theme/text-styles';
import {
  needsOptionSheet,
  OptionSheet,
} from '@/shared/components/option-sheet';
import type { Choice } from '../types/matchmaking-options';
import type { ReferenceOption } from '../types/matchmaking-types';

type IconName = keyof typeof Ionicons.glyphMap;

/** Option shape shared by the wizard pickers — icon is a decorative aid. */
export interface WizardOption {
  value: string;
  label: string;
  icon?: IconName;
  hint?: string;
}

/** Setup top bar: back, one segment per stage, and "n of 5". */
export function WizardHeader({ step, total, onBack }: {
  step: number;
  total: number;
  onBack: () => void;
}) {
  const theme = useTheme();
  return (
    <View style={styles.header}>
      <RoundIconButton variant="raised" icon="chevron-back" label="Back" onPress={onBack} />
      <View style={styles.segments} accessible accessibilityRole="progressbar"
        accessibilityLabel={`Step ${step + 1} of ${total}`}
        accessibilityValue={{ min: 0, max: total, now: step + 1 }}>
        {Array.from({ length: total }, (_, index) => (
          <View key={index} style={[
            styles.segment,
            { backgroundColor: index <= step ? theme.brand : theme.borderDefault },
          ]} />
        ))}
      </View>
      <ThemedText style={TextStyles.labelSmall} themeColor="textSecondary"
        accessibilityElementsHidden importantForAccessibility="no">
        {step + 1} of {total}
      </ThemedText>
    </View>
  );
}

/**
 * Question block at the top of every step: round icon, the stage (and the
 * question's place in it), large question text and a short description.
 */
export function StepQuestion({ icon, stage, question, title, description }: {
  icon: IconName;
  /** Stage name, e.g. "Basic profile". */
  stage: string;
  /** Place of this question inside a stage that has several. */
  question?: { number: number; total: number };
  title: string;
  description?: string;
}) {
  const theme = useTheme();
  return (
    <View style={styles.question}>
      <View style={[styles.questionIcon, { backgroundColor: theme.brandSubtle }]}
        accessibilityElementsHidden importantForAccessibility="no">
        <Ionicons name={icon} size={28} color={theme.brand} />
      </View>
      <ThemedText style={[TextStyles.overline, styles.stage]} themeColor="textBrand"
        accessibilityLabel={question
          ? `Profile question ${question.number} of ${question.total}`
          : stage}>
        {question ? `${stage} · Question ${question.number} of ${question.total}` : stage}
      </ThemedText>
      <ThemedText style={TextStyles.largeTitle} accessibilityRole="header">{title}</ThemedText>
      {description ? (
        <ThemedText style={TextStyles.body} themeColor="textSecondary">
          {description}
        </ThemedText>
      ) : null}
    </View>
  );
}

/** Small label heading used above each question inside a two-question step. */
export function FieldLabel({ label, required = false }: { label: string; required?: boolean }) {
  return (
    <ThemedText style={TextStyles.name}>
      {label}{required ? ' *' : ''}
    </ThemedText>
  );
}

/**
 * Large visual selection card — used for gender and relationship intention.
 * The whole card is the touch target; selection shows a tinted fill, a violet
 * border and a check badge.
 */
export function OptionCard({ icon, label, hint, selected, onPress, accessibilityLabel }: {
  icon: IconName;
  label: string;
  hint?: string;
  selected: boolean;
  onPress: () => void;
  accessibilityLabel?: string;
}) {
  const theme = useTheme();
  return (
    <Pressable onPress={onPress} accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ selected }}
      style={({ pressed }) => [
        styles.card,
        {
          backgroundColor: selected ? theme.brandSubtle : theme.surfaceRaised,
          borderColor: selected ? theme.brand : theme.borderDefault,
        },
        pressed && styles.pressed,
      ]}>
      <View style={styles.cardTop}>
        <View style={[styles.cardIcon, {
          backgroundColor: selected ? theme.surfaceRaised : theme.brandSubtle,
        }]}>
          <Ionicons name={icon} size={20} color={theme.brand} />
        </View>
        {selected ? (
          <View style={[styles.cardCheck, { backgroundColor: theme.brand }]}>
            <Ionicons name="checkmark" size={15} color={theme.textOnBrand} />
          </View>
        ) : null}
      </View>
      <View style={styles.cardCopy}>
        <ThemedText style={TextStyles.name}>{label}</ThemedText>
        {hint ? (
          <ThemedText style={TextStyles.caption} themeColor="textSecondary">{hint}</ThemedText>
        ) : null}
      </View>
    </Pressable>
  );
}

/** Two-column grid for OptionCards; the last odd card stretches full width. */
export function OptionGrid({ children }: { children: React.ReactNode }) {
  return <View style={styles.grid}>{children}</View>;
}

/**
 * Single-select group of large OptionCards for visually rich questions.
 * Option sets larger than INLINE_OPTION_LIMIT collapse into a bottom sheet.
 */
export function OptionCardGroup({
  options,
  value,
  onChange,
  clearable = false,
  placeholder = 'Select',
}: {
  options: { value: string; label: string; icon?: IconName; hint?: string }[];
  value: string | null;
  onChange: (value: string | null) => void;
  /** Allow clearing the selection (retap a card, or the sheet's clear row). */
  clearable?: boolean;
  placeholder?: string;
}) {
  const [sheetOpen, setSheetOpen] = useState(false);
  if (needsOptionSheet(options.length)) {
    const selected = options.find(option => option.value === value);
    return (
      <>
        <SheetTrigger
          value={selected?.label ?? null}
          placeholder={placeholder}
          accessibilityLabel={
            selected ? `${selected.label} selected` : 'Choose an option'
          }
          onPress={() => setSheetOpen(true)}
        />
        <OptionSheet
          visible={sheetOpen}
          title={placeholder}
          options={options.map(option => ({
            id: option.value,
            label: option.label,
            sublabel: option.hint,
            icon: option.icon,
          }))}
          value={value}
          onSelect={onChange}
          clearLabel={clearable ? 'Not specified' : undefined}
          onClose={() => setSheetOpen(false)}
        />
      </>
    );
  }
  return (
    <OptionGrid>
      {options.map((option, index) => (
        <GridItem
          key={option.value}
          wide={options.length % 2 === 1 && index === options.length - 1}
        >
          <OptionCard
            icon={option.icon ?? 'square-outline'}
            label={option.label}
            hint={option.hint}
            selected={value === option.value}
            accessibilityLabel={option.label}
            onPress={() =>
              onChange(clearable && value === option.value ? null : option.value)
            }
          />
        </GridItem>
      ))}
    </OptionGrid>
  );
}

export function GridItem({ children, wide = false }: {
  children: React.ReactNode;
  wide?: boolean;
}) {
  return <View style={[styles.gridItem, wide && styles.gridItemWide]}>{children}</View>;
}

/** Dropdown-style field row that opens the option bottom sheet. */
function SheetTrigger({
  value,
  placeholder = 'Select',
  onPress,
  accessibilityLabel,
}: {
  value: string | null;
  placeholder?: string;
  onPress: () => void;
  accessibilityLabel?: string;
}) {
  const theme = useTheme();
  return (
    <Pressable onPress={onPress} accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      style={({ pressed }) => [
        styles.sheetTrigger,
        {
          backgroundColor: theme.surfaceRaised,
          borderColor: theme.borderDefault,
        },
        pressed && styles.pressed,
      ]}>
      <ThemedText
        style={[styles.sheetTriggerText, !value && { color: theme.textSecondary }]}
        numberOfLines={1}>
        {value ?? placeholder}
      </ThemedText>
      <Ionicons name="chevron-down" size={16} color={theme.textSecondary} />
    </Pressable>
  );
}

/**
 * Single-select list of full-width rows with a leading icon (optional) and a
 * trailing check — used for longer enum questions where chips feel cramped.
 * Option sets larger than INLINE_OPTION_LIMIT collapse into a bottom sheet.
 */
export function OptionRows({ label, options, value, onChange, required = false }: {
  label: string;
  options: (WizardOption | Choice | ReferenceOption)[];
  value: string | null;
  onChange: (value: string | null) => void;
  required?: boolean;
}) {
  const theme = useTheme();
  const [sheetOpen, setSheetOpen] = useState(false);
  const normalized = options.map(option => ({
    value: 'value' in option ? option.value : option.id,
    label: option.label,
    icon: 'icon' in option ? option.icon : undefined,
    hint: 'hint' in option ? option.hint : undefined,
  }));
  if (needsOptionSheet(normalized.length)) {
    const selected = normalized.find(option => option.value === value);
    return (
      <View style={styles.field} accessibilityLabel={label}>
        <FieldLabel label={label} required={required} />
        <SheetTrigger
          value={selected?.label ?? null}
          accessibilityLabel={
            selected ? `${label}: ${selected.label}` : `${label}: choose`
          }
          onPress={() => setSheetOpen(true)}
        />
        <OptionSheet
          visible={sheetOpen}
          title={label}
          options={normalized.map(option => ({
            id: option.value,
            label: option.label,
            sublabel: option.hint,
            icon: option.icon,
          }))}
          value={value}
          onSelect={onChange}
          clearLabel={required ? undefined : 'Not specified'}
          onClose={() => setSheetOpen(false)}
        />
      </View>
    );
  }
  return (
    <View style={styles.field} accessibilityLabel={label}>
      <FieldLabel label={label} required={required} />
      <View style={styles.rows}>
        {normalized.map(option => {
          const active = value === option.value;
          return (
            <Pressable key={option.value} onPress={() =>
                onChange(active && !required ? null : option.value)}
              accessibilityRole="button"
              accessibilityLabel={`${label}: ${option.label}`}
              accessibilityState={{ selected: active }}
              style={({ pressed }) => [
                styles.row,
                {
                  backgroundColor: active ? theme.brandSubtle : theme.surfaceRaised,
                  borderColor: active ? theme.brand : theme.borderDefault,
                },
                pressed && styles.pressed,
              ]}>
              {option.icon ? (
                <View style={[styles.rowIcon, {
                  backgroundColor: active ? theme.surfaceRaised : theme.brandSubtle,
                }]}>
                  <Ionicons name={option.icon} size={18} color={theme.brand} />
                </View>
              ) : null}
              <View style={styles.rowCopy}>
                <ThemedText style={TextStyles.name}>
                  {option.label}
                </ThemedText>
                {option.hint ? (
                  <ThemedText type="small" themeColor="textSecondary">{option.hint}</ThemedText>
                ) : null}
              </View>
              {active ? (
                <Ionicons name="checkmark-circle" size={20} color={theme.brand} />
              ) : (
                <View style={[styles.rowCircle, { borderColor: theme.border }]} />
              )}
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

/**
 * Compact selection chips (with optional leading icons) for short option
 * lists and paired lifestyle questions. Option sets larger than
 * INLINE_OPTION_LIMIT collapse into a bottom sheet.
 */
export function OptionChips({ label, options, value, onChange, required = false }: {
  label: string;
  options: (WizardOption | Choice | ReferenceOption)[];
  value: string | null;
  onChange: (value: string | null) => void;
  required?: boolean;
}) {
  const theme = useTheme();
  const [sheetOpen, setSheetOpen] = useState(false);
  const normalized = options.map(option => ({
    value: 'value' in option ? option.value : option.id,
    label: option.label,
    icon: 'icon' in option ? option.icon : undefined,
  }));
  if (needsOptionSheet(normalized.length)) {
    const selected = normalized.find(option => option.value === value);
    return (
      <View style={styles.field} accessibilityLabel={label}>
        <FieldLabel label={label} required={required} />
        <SheetTrigger
          value={selected?.label ?? null}
          accessibilityLabel={
            selected ? `${label}: ${selected.label}` : `${label}: choose`
          }
          onPress={() => setSheetOpen(true)}
        />
        <OptionSheet
          visible={sheetOpen}
          title={label}
          options={normalized.map(option => ({
            id: option.value,
            label: option.label,
            icon: option.icon,
          }))}
          value={value}
          onSelect={onChange}
          clearLabel={required ? undefined : 'Not specified'}
          onClose={() => setSheetOpen(false)}
        />
      </View>
    );
  }
  return (
    <View style={styles.field} accessibilityLabel={label}>
      <FieldLabel label={label} required={required} />
      <View style={styles.chips}>
        {normalized.map(option => {
          const active = value === option.value;
          return (
            <Pressable key={option.value} onPress={() =>
                onChange(active && !required ? null : option.value)}
              accessibilityRole="button"
              accessibilityLabel={`${label}: ${option.label}`}
              accessibilityState={{ selected: active }}
              style={({ pressed }) => [
                styles.chip,
                {
                  backgroundColor: active ? theme.inverseBackground : theme.surfaceRaised,
                  borderColor: active ? theme.inverseBackground : theme.borderDefault,
                },
                pressed && styles.pressed,
              ]}>
              {option.icon ? (
                <Ionicons name={option.icon} size={15}
                  color={active ? theme.inverseText : theme.brand} />
              ) : null}
              <ThemedText style={TextStyles.labelSmall} themeColor={active ? 'inverseText' : 'textSecondary'}>
                {option.label}
              </ThemedText>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

/** Tinted note under a question, with a lock unless another icon fits better. */
export function PrivacyNote({ children, icon = 'lock-closed-outline' }: {
  children: React.ReactNode;
  icon?: IconName;
}) {
  const theme = useTheme();
  return (
    <View style={[styles.note, { backgroundColor: theme.brandSubtle }]}>
      <Ionicons name={icon} size={20} color={theme.textOnBrandSubtle} />
      <ThemedText style={[TextStyles.caption, styles.noteText]} themeColor="textOnBrandSubtle">
        {children}
      </ThemedText>
    </View>
  );
}

/**
 * Fade-and-slide transition applied whenever the step changes. Uses the
 * built-in Animated API with the native driver — cheap and test-safe.
 */
export function StepTransition({ step, direction, children }: {
  step: number;
  direction: 1 | -1;
  children: React.ReactNode;
}) {
  const [progress] = useState(() => new Animated.Value(0));
  useEffect(() => {
    progress.setValue(0);
    const animation = Animated.timing(progress, {
      toValue: 1,
      duration: 220,
      useNativeDriver: true,
    });
    animation.start();
    return () => animation.stop();
  }, [step, progress]);
  return (
    <Animated.View style={{
      flex: 1,
      opacity: progress,
      transform: [{
        translateX: progress.interpolate({
          inputRange: [0, 1],
          outputRange: [direction * 28, 0],
        }),
      }],
    }}>
      {children}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row', alignItems: 'center', gap: 12,
    paddingHorizontal: Spacing.three, paddingTop: Spacing.two, paddingBottom: 12,
  },
  segments: { flex: 1, flexDirection: 'row', gap: 6 },
  segment: { flex: 1, height: 6, borderRadius: BorderRadius.full },
  question: { gap: Spacing.two },
  questionIcon: {
    width: 64, height: 64, borderRadius: 32,
    alignItems: 'center', justifyContent: 'center', marginBottom: Spacing.two,
  },
  stage: { textTransform: 'uppercase' },
  field: { gap: Spacing.two },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  gridItem: { flexBasis: '46%', flexGrow: 1 },
  gridItemWide: { flexBasis: '100%' },
  // One border width in both states, so choosing a card never moves its content.
  card: {
    flexGrow: 1, minHeight: 128, borderWidth: 2, borderRadius: 20,
    padding: Spacing.three, gap: Spacing.three, justifyContent: 'space-between',
  },
  cardTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  cardIcon: {
    width: 36, height: 36, borderRadius: BorderRadius.md,
    alignItems: 'center', justifyContent: 'center',
  },
  cardCopy: { gap: 2 },
  cardCheck: {
    width: 24, height: 24, borderRadius: 12,
    alignItems: 'center', justifyContent: 'center',
  },
  rows: { gap: Spacing.two },
  row: {
    flexDirection: 'row', alignItems: 'center', gap: 12,
    borderWidth: 1, borderRadius: BorderRadius.lg,
    paddingHorizontal: Spacing.three, paddingVertical: Spacing.three,
    minHeight: 56,
  },
  rowIcon: {
    width: 36, height: 36, borderRadius: BorderRadius.md,
    alignItems: 'center', justifyContent: 'center',
  },
  rowCopy: { flex: 1, gap: 2 },
  rowCircle: {
    width: 20, height: 20, borderRadius: 10, borderWidth: 1.5,
  },
  sheetTrigger: {
    flexDirection: 'row', alignItems: 'center', gap: 12,
    borderWidth: 1, borderRadius: BorderRadius.md,
    paddingHorizontal: Spacing.three, minHeight: 52,
  },
  sheetTriggerText: { flex: 1, fontSize: 15 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  chip: {
    flexDirection: 'row', alignItems: 'center', gap: 6,
    borderWidth: 1, borderRadius: BorderRadius.full,
    paddingHorizontal: Spacing.three, minHeight: 40,
  },
  note: {
    flexDirection: 'row', gap: 12, alignItems: 'flex-start',
    padding: Spacing.three, borderRadius: BorderRadius.lg,
  },
  noteText: { flex: 1 },
  pressed: { opacity: 0.75, transform: [{ scale: 0.98 }] },
});

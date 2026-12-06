/**
 * Formatting tools for the composer. A tool lights up when the cursor is in
 * that format and switches it off when pressed again. Indent and outdent only
 * appear on a list line.
 */
import React from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { MaterialCommunityIcons } from "@expo/vector-icons";

import { useTheme } from "@/hooks/use-theme";
import { BorderRadius } from "@/shared/theme/spacing";
import {
  activeFormats,
  checkboxLines,
  cycleHeading,
  indentLines,
  numberLines,
  prefixLine,
  toggleInline,
  type TextPatch,
  type TextRange,
} from "../../utils/markdown-edit";

type IconName = React.ComponentProps<typeof MaterialCommunityIcons>["name"];

interface Tool {
  label: string;
  icon: IconName;
  active?: boolean;
  run: () => void;
}

export function FormatBar({
  text,
  selection,
  onPatch,
  onLink,
  disabled = false,
}: {
  text: string;
  selection: TextRange;
  onPatch: (patch: TextPatch) => void;
  /** Asks for the link's text and address. */
  onLink: () => void;
  disabled?: boolean;
}) {
  const theme = useTheme();
  const active = activeFormats(text, selection);
  const onList = active.bullet || active.numbered || active.checklist;
  const edit = (patch: TextPatch) => () => onPatch(patch);
  const run = (make: () => TextPatch) => () => edit(make())();

  const groups: Tool[][] = [
    [
      { label: "Heading", icon: "format-header-pound", active: active.heading, run: run(() => cycleHeading(text, selection)) },
      { label: "Bold", icon: "format-bold", active: active.bold, run: run(() => toggleInline(text, selection, "bold")) },
      { label: "Italic", icon: "format-italic", active: active.italic, run: run(() => toggleInline(text, selection, "italic")) },
      { label: "Strikethrough", icon: "format-strikethrough-variant", active: active.strike, run: run(() => toggleInline(text, selection, "strike")) },
    ],
    [
      { label: "Bullet list", icon: "format-list-bulleted", active: active.bullet, run: run(() => prefixLine(text, selection, "- ")) },
      { label: "Numbered list", icon: "format-list-numbered", active: active.numbered, run: run(() => numberLines(text, selection)) },
      { label: "Checklist", icon: "format-list-checkbox", active: active.checklist, run: run(() => checkboxLines(text, selection)) },
      ...(onList
        ? ([
            { label: "Indent", icon: "format-indent-increase", run: run(() => indentLines(text, selection, 1)) },
            { label: "Outdent", icon: "format-indent-decrease", run: run(() => indentLines(text, selection, -1)) },
          ] satisfies Tool[])
        : []),
    ],
    [
      { label: "Quote", icon: "format-quote-close", active: active.quote, run: run(() => prefixLine(text, selection, "> ")) },
      { label: "Link", icon: "link-variant", run: onLink },
      { label: "Code", icon: "code-tags", active: active.code, run: run(() => toggleInline(text, selection, "code")) },
    ],
  ];

  return (
    <View style={[styles.bar, { backgroundColor: theme.surface }]}>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        keyboardShouldPersistTaps="always"
        contentContainerStyle={styles.row}
        accessibilityRole="toolbar">
        {groups.map((tools, index) => (
          <View key={tools[0].label} style={styles.group}>
            {index > 0 ? <View style={[styles.rule, { backgroundColor: theme.borderDefault }]} /> : null}
            {tools.map((tool) => (
              <Pressable
                key={tool.label}
                onPress={tool.run}
                disabled={disabled}
                accessibilityRole="button"
                accessibilityLabel={tool.label}
                accessibilityState={{ selected: !!tool.active, disabled }}
                style={({ pressed }) => [
                  styles.tool,
                  tool.active && { backgroundColor: theme.brand },
                  pressed && !tool.active && { backgroundColor: theme.pressed },
                ]}>
                <MaterialCommunityIcons
                  name={tool.icon}
                  size={20}
                  color={tool.active ? theme.textOnBrand : theme.textPrimary}
                />
              </Pressable>
            ))}
          </View>
        ))}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { borderRadius: BorderRadius.lg - 2, marginHorizontal: 8, marginTop: 8, overflow: "hidden" },
  row: { paddingHorizontal: 2, paddingVertical: 4, alignItems: "center" },
  group: { flexDirection: "row", alignItems: "center" },
  rule: { width: 1, height: 22, marginHorizontal: 3 },
  // Narrow enough that heading to link fit a 360-wide phone; code scrolls in.
  tool: { width: 35, height: 36, borderRadius: 10, alignItems: "center", justifyContent: "center" },
});

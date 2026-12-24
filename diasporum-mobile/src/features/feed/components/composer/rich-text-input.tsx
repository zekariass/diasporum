/**
 * A multiline field that shows formatting as you type: bold looks bold and the
 * markers fade. The stored text is unchanged markdown-lite.
 *
 * The cursor is left to the platform. It is only placed after a toolbar action
 * or a continued list, then released again, which keeps typing smooth.
 */
import React, { forwardRef, useMemo } from "react";
import { Platform, StyleSheet, Text, TextInput, type TextInputProps } from "react-native";

import { useTheme } from "@/hooks/use-theme";
import { continueList, type TextPatch, type TextRange } from "../../utils/markdown-edit";
import { highlight, type Segment } from "../../utils/markdown-highlight";
import { Fonts } from "@/constants/theme";

export interface RichTextState {
  selection: TextRange;
  /** Set while the cursor must be moved; undefined leaves it alone. */
  forced?: TextRange;
}

export const initialRichTextState: RichTextState = { selection: { start: 0, end: 0 } };

/** The state that applies a toolbar edit's cursor position. */
export function movedCursor(patch: TextPatch): RichTextState {
  return { selection: patch.selection, forced: patch.selection };
}

type Props = Omit<TextInputProps, "value" | "onChangeText" | "selection" | "onSelectionChange" | "children"> & {
  value: string;
  onChangeText: (text: string) => void;
  state: RichTextState;
  onStateChange: (state: RichTextState) => void;
};

const MONO = Platform.OS === "ios" ? "Menlo" : "monospace";

export const RichTextInput = forwardRef<React.ComponentRef<typeof TextInput>, Props>(function RichTextInput(
  { value, onChangeText, state, onStateChange, style, ...props },
  ref,
) {
  const theme = useTheme();
  const segments = useMemo(() => highlight(value), [value]);

  const styleFor = (s: Segment) => [
    s.heading && styles.heading,
    s.bold && styles.bold,
    (s.italic || s.quote) && styles.italic,
    s.strike && styles.strike,
    s.code && [styles.code, { backgroundColor: theme.surface }],
    s.quote && { color: theme.textSecondary },
    s.link && [styles.link, { color: theme.textBrand }],
    s.tag && { color: theme.textBrand },
    s.marker && { color: theme.textMuted },
  ];

  // The browser's text area cannot hold styled runs, so it gets the plain value.
  const plain = Platform.OS === "web";

  return (
    <TextInput
      ref={ref}
      {...props}
      value={plain ? value : undefined}
      multiline
      style={style}
      selection={state.forced}
      onChangeText={(next) => {
        const continued = continueList(value, state.selection, next);
        if (continued) {
          onChangeText(continued.text);
          onStateChange(movedCursor(continued));
        } else {
          onChangeText(next);
        }
      }}
      onSelectionChange={(e) => onStateChange({ selection: e.nativeEvent.selection })}>
      {plain
        ? undefined
        : segments.map((segment, index) => (
            <Text key={index} style={styleFor(segment)}>
              {segment.text}
            </Text>
          ))}
    </TextInput>
  );
});

const styles = StyleSheet.create({
  heading: { fontSize: 21, fontFamily: Fonts.bold },
  bold: { fontFamily: Fonts.bold },
  italic: { fontStyle: "italic" },
  strike: { textDecorationLine: "line-through" },
  code: { fontFamily: MONO, fontSize: 15 },
  link: { textDecorationLine: "underline" },
});

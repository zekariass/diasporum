/**
 * Editing actions for the composer: each takes the text and selection and
 * returns the new text with where the cursor should go.
 */
import { highlight } from "./markdown-highlight";

export interface TextRange {
  start: number;
  end: number;
}

export interface TextPatch {
  text: string;
  selection: TextRange;
}

/** Start/end offsets of every line the selection touches. */
function lineBounds(text: string, sel: TextRange): { lineStart: number; lineEnd: number } {
  const lineStart = text.lastIndexOf("\n", sel.start - 1) + 1;
  let selEnd = sel.end;
  if (selEnd > sel.start && text[selEnd - 1] === "\n") selEnd -= 1;
  const nl = text.indexOf("\n", selEnd);
  return { lineStart, lineEnd: nl === -1 ? text.length : nl };
}

/** Replace the touched-line block and pick a sensible post-edit selection. */
function patchLines(
  text: string,
  sel: TextRange,
  transform: (lines: string[]) => string[],
  caretShift = 0,
): TextPatch {
  const { lineStart, lineEnd } = lineBounds(text, sel);
  const block = transform(text.slice(lineStart, lineEnd).split("\n")).join("\n");
  const next = text.slice(0, lineStart) + block + text.slice(lineEnd);
  if (sel.start === sel.end) {
    const pos = Math.max(lineStart, Math.min(lineStart + block.length, sel.start + caretShift));
    return { text: next, selection: { start: pos, end: pos } };
  }
  return { text: next, selection: { start: lineStart, end: lineStart + block.length } };
}

/** Toggle a line-start prefix ("- ", "> ") on every line the selection touches. */
export function prefixLine(text: string, sel: TextRange, prefix: string): TextPatch {
  const { lineStart, lineEnd } = lineBounds(text, sel);
  const lines = text.slice(lineStart, lineEnd).split("\n");
  const allSet = lines.every((l) => l.startsWith(prefix));
  return patchLines(
    text,
    sel,
    () => lines.map((l) => (allSet ? l.slice(prefix.length) : l.startsWith(prefix) ? l : prefix + l)),
    (allSet ? -1 : 1) * prefix.length,
  );
}

/** Cycle the touched lines through heading levels: none → # → ## → ### → none. */
export function cycleHeading(text: string, sel: TextRange): TextPatch {
  const { lineStart, lineEnd } = lineBounds(text, sel);
  const lines = text.slice(lineStart, lineEnd).split("\n");
  const m = /^(#{1,3})\s+/.exec(lines[0]);
  const level = m ? (m[1].length >= 3 ? 0 : m[1].length + 1) : 1;
  return patchLines(
    text,
    sel,
    () =>
      lines.map((l) => {
        const stripped = l.replace(/^#{1,3}\s+/, "");
        return level === 0 ? stripped : "#".repeat(level) + " " + stripped;
      }),
    level === 0 ? -((m?.[1].length ?? 0) + 1) : level + 1,
  );
}

/** Toggle "1. " numbering — continues the previous numbered line, else starts at 1. */
export function numberLines(text: string, sel: TextRange): TextPatch {
  const { lineStart, lineEnd } = lineBounds(text, sel);
  const lines = text.slice(lineStart, lineEnd).split("\n");
  const NUMBERED = /^\d+[.)]\s+/;
  if (lines.every((l) => NUMBERED.test(l))) {
    return patchLines(text, sel, () => lines.map((l) => l.replace(NUMBERED, "")), -3);
  }
  let startNum = 1;
  if (lineStart > 0) {
    const prevStart = text.lastIndexOf("\n", lineStart - 2) + 1;
    const prev = /^(\d+)[.)]\s/.exec(text.slice(prevStart, lineStart - 1));
    if (prev) startNum = Number(prev[1]) + 1;
  }
  const marker = `${startNum}. `;
  return patchLines(
    text,
    sel,
    () => lines.map((l, i) => (NUMBERED.test(l) ? l : `${startNum + i}. ${l}`)),
    marker.length,
  );
}

/** Toggle "- [ ] " checkboxes on the touched lines. */
export function checkboxLines(text: string, sel: TextRange): TextPatch {
  const { lineStart, lineEnd } = lineBounds(text, sel);
  const lines = text.slice(lineStart, lineEnd).split("\n");
  const CHECKED = /^[-•]\s*\[[ xX]\]\s+/;
  if (lines.every((l) => CHECKED.test(l))) {
    return patchLines(text, sel, () => lines.map((l) => l.replace(CHECKED, "")), -6);
  }
  return patchLines(text, sel, () =>
    lines.map((l) => (CHECKED.test(l) ? l : `- [ ] ${l}`)), 6,
  );
}

/** Indent/outdent the touched lines by two spaces (nested bullets/quotes). */
export function indentLines(text: string, sel: TextRange, dir: 1 | -1): TextPatch {
  return patchLines(
    text,
    sel,
    (lines) => lines.map((l) => (dir > 0 ? "  " + l : l.replace(/^ {1,2}/, ""))),
    dir * 2,
  );
}

/**
 * Detect Enter pressed at the end of a list/quote line and continue it:
 * "1. item↵" → "2. ", "- [ ] x↵" → "- [ ] ", "- x↵" → "- ", "> x↵" → "> ".
 * Pressing Enter on an empty marker exits the list instead. Returns null when
 * the change isn't a single newline insertion after a marker.
 */
export function continueList(
  prev: string,
  sel: TextRange,
  next: string,
): TextPatch | null {
  if (sel.start !== sel.end) return null;
  const at = sel.start;
  if (next.length !== prev.length + 1) return null;
  if (next[at] !== "\n") return null;
  if (next.slice(0, at) !== prev.slice(0, at)) return null;
  if (next.slice(at + 1) !== prev.slice(at)) return null;
  const lineStart = prev.lastIndexOf("\n", at - 1) + 1;
  const line = prev.slice(lineStart, at);
  const m = /^(\s*)(- \[[ xX]\] |[-•] |(\d+)[.)] |> )/.exec(line);
  if (!m) return null;
  const [full, indent, marker, num] = m;
  if (line === full) {
    // Empty item — drop the marker (and the newline) to exit the list.
    const patched = prev.slice(0, lineStart) + prev.slice(at);
    return { text: patched, selection: { start: lineStart, end: lineStart } };
  }
  const nextMarker =
    num !== undefined ? `${Number(num) + 1}. ` : marker.startsWith("- [") ? "- [ ] " : marker;
  const patched = next.slice(0, at + 1) + indent + nextMarker + next.slice(at + 1);
  const pos = at + 1 + indent.length + nextMarker.length;
  return { text: patched, selection: { start: pos, end: pos } };
}

/** Insert a link, replacing the selection. A missing scheme becomes https. */
export function insertLink(text: string, sel: TextRange, label: string, url: string): TextPatch {
  const target = /^(https?:\/\/|www\.)/i.test(url.trim()) ? url.trim() : `https://${url.trim()}`;
  const insert = `[${(label.trim() || target).replace(/[[\]]/g, "")}](${target.replace(/[()\s]/g, "")})`;
  const next = text.slice(0, sel.start) + insert + text.slice(sel.end);
  const at = sel.start + insert.length;
  return { text: next, selection: { start: at, end: at } };
}

export type InlineFormat = "bold" | "italic" | "strike" | "code";

const MARKERS: Record<InlineFormat, string> = { bold: "**", italic: "*", strike: "~~", code: "`" };

interface Span {
  open: [number, number];
  close: [number, number];
}

/** The formatted run of this kind around the selection, with its marker offsets. */
function enclosing(text: string, sel: TextRange, format: InlineFormat): Span | null {
  let at = 0;
  const open: [number, number][] = [];
  for (const segment of highlight(text)) {
    const range: [number, number] = [at, at + segment.text.length];
    at = range[1];
    if (segment.marker !== format) continue;
    if (segment.opens) {
      open.push(range);
      continue;
    }
    const start = open.pop();
    if (start && sel.start >= start[1] && sel.end <= range[0]) return { open: start, close: range };
  }
  return null;
}

/** An empty pair of markers with the cursor between them, ready to type into. */
function emptyPair(text: string, sel: TextRange, marker: string): boolean {
  if (sel.start !== sel.end) return false;
  const before = text.slice(Math.max(0, sel.start - marker.length), sel.start);
  const after = text.slice(sel.end, sel.end + marker.length);
  if (before !== marker || after !== marker) return false;
  // "**|**" is an empty bold pair, not two italic ones.
  return marker !== "*" || (text[sel.start - 2] !== "*" && text[sel.end + 1] !== "*");
}

/** The word the cursor sits inside, if it is inside one. */
function wordAt(text: string, at: number): TextRange | null {
  const letter = /[\p{L}\p{N}_']/u;
  if (!letter.test(text[at - 1] ?? "") || !letter.test(text[at] ?? "")) return null;
  let start = at;
  let end = at;
  while (start > 0 && letter.test(text[start - 1])) start -= 1;
  while (end < text.length && letter.test(text[end])) end += 1;
  return { start, end };
}

/** Turn a format on or off for the selection, or for the word at the cursor. */
export function toggleInline(text: string, sel: TextRange, format: InlineFormat): TextPatch {
  const marker = MARKERS[format];
  const span = enclosing(text, sel, format);
  if (span) {
    const next =
      text.slice(0, span.open[0]) +
      text.slice(span.open[1], span.close[0]) +
      text.slice(span.close[1]);
    const shift = span.open[1] - span.open[0];
    return { text: next, selection: { start: sel.start - shift, end: sel.end - shift } };
  }
  if (emptyPair(text, sel, marker)) {
    const at = sel.start - marker.length;
    return {
      text: text.slice(0, at) + text.slice(sel.end + marker.length),
      selection: { start: at, end: at },
    };
  }
  const word = sel.start === sel.end ? wordAt(text, sel.start) : null;
  if (word) {
    const at = sel.start + marker.length;
    const next =
      text.slice(0, word.start) + marker + text.slice(word.start, word.end) + marker + text.slice(word.end);
    return { text: next, selection: { start: at, end: at } };
  }
  // Leave surrounding spaces outside the markers, or the run would not render.
  let { start, end } = sel;
  while (start < end && /\s/.test(text[start])) start += 1;
  while (end > start && /\s/.test(text[end - 1])) end -= 1;
  const selected = text.slice(start, end);
  const next = text.slice(0, start) + marker + selected + marker + text.slice(end);
  const cursor = selected ? end + marker.length * 2 : start + marker.length;
  return { text: next, selection: { start: cursor, end: cursor } };
}

export interface ActiveFormats {
  bold: boolean;
  italic: boolean;
  strike: boolean;
  code: boolean;
  heading: boolean;
  bullet: boolean;
  numbered: boolean;
  checklist: boolean;
  quote: boolean;
}

/** What applies where the cursor is, to light up the matching tools. */
export function activeFormats(text: string, sel: TextRange): ActiveFormats {
  const { lineStart, lineEnd } = lineBounds(text, sel);
  const line = text.slice(lineStart, lineEnd).replace(/^\s+/, "");
  const inline = (format: InlineFormat) =>
    enclosing(text, sel, format) !== null || emptyPair(text, sel, MARKERS[format]);
  const checklist = /^[-•]\s*\[[ xX]\]\s/.test(line);
  return {
    bold: inline("bold"),
    italic: inline("italic"),
    strike: inline("strike"),
    code: inline("code"),
    heading: /^#{1,3}\s/.test(line),
    bullet: !checklist && /^[-•]\s/.test(line),
    numbered: /^\d+[.)]\s/.test(line),
    checklist,
    quote: /^>\s?/.test(line),
  };
}


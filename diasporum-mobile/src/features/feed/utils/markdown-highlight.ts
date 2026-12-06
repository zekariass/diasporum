/**
 * Splits composer text into styled runs for display inside the text field. The
 * runs always join back to exactly the original text: markers are dimmed, never
 * removed.
 */
import { BULLET, CHECKBOX, HEADING, INDENT, INLINE, LINK, NUMBERED, QUOTE } from "./markdown-syntax";

export interface Segment {
  text: string;
  /** Set on the characters that switch a format on or off. */
  marker?: "bold" | "italic" | "strike" | "code" | "link" | "line";
  /** True for the opening marker of a pair. */
  opens?: boolean;
  bold?: boolean;
  italic?: boolean;
  strike?: boolean;
  code?: boolean;
  link?: boolean;
  tag?: boolean;
  heading?: boolean;
  quote?: boolean;
}

type Style = Pick<Segment, "bold" | "italic" | "strike" | "code" | "link" | "heading" | "quote">;

function inline(line: string, out: Segment[], style: Style) {
  const re = new RegExp(INLINE.source, "gu");
  let last = 0;
  let match: RegExpExecArray | null;
  const plain = (text: string) => {
    if (text) out.push({ text, ...style });
  };
  const pair = (token: string, size: number, marker: "bold" | "italic" | "strike" | "code") => {
    out.push({ ...style, text: token.slice(0, size), marker, opens: true });
    inline(token.slice(size, -size), out, { ...style, [marker]: true });
    out.push({ ...style, text: token.slice(-size), marker, opens: false });
  };
  while ((match = re.exec(line))) {
    plain(line.slice(last, match.index));
    const [token] = match;
    if (token.startsWith("[")) {
      const link = LINK.exec(token);
      if (link) {
        out.push({ ...style, text: "[", marker: "link", opens: true });
        inline(link[1], out, { ...style, link: true });
        out.push({ ...style, text: token.slice(link[1].length + 1), marker: "link", opens: false });
      } else {
        plain(token);
      }
    } else if (token.startsWith("**")) {
      pair(token, 2, "bold");
    } else if (token.startsWith("~~")) {
      pair(token, 2, "strike");
    } else if (token.startsWith("`")) {
      pair(token, 1, "code");
    } else if (token.startsWith("*") || token.startsWith("_")) {
      pair(token, 1, "italic");
    } else {
      out.push({ ...style, text: token, tag: true });
    }
    last = match.index + token.length;
  }
  plain(line.slice(last));
}

export function highlight(text: string): Segment[] {
  const out: Segment[] = [];
  text.split("\n").forEach((line, index) => {
    if (index > 0) out.push({ text: "\n" });
    let rest = line;
    const indent = INDENT.exec(rest);
    if (indent) {
      out.push({ text: indent[1] });
      rest = rest.slice(indent[1].length);
    }
    const heading = HEADING.exec(rest);
    const quote = QUOTE.exec(rest);
    const prefix = heading ?? CHECKBOX.exec(rest) ?? NUMBERED.exec(rest) ?? BULLET.exec(rest) ?? quote;
    const style: Style = { heading: !!heading, quote: !heading && prefix === quote && !!quote };
    if (prefix) {
      out.push({ text: prefix[0], marker: "line", heading: style.heading });
      rest = rest.slice(prefix[0].length);
    }
    inline(rest, out, style);
  });
  return out;
}

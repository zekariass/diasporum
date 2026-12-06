/**
 * The markdown-lite the composer writes and the feed renders. Kept in one place
 * so what an author sees while typing matches the published post.
 */

export const INLINE = new RegExp(
  "(\\[[^\\]\\n]+\\]\\((?:https?:\\/\\/|www\\.)[^)\\s]+\\))" + // link
  "|(\\*\\*[^*\\n]+\\*\\*)" + // bold
  "|(~~[^~\\n]+~~)" + // strikethrough
  "|(`[^`\\n]+`)" + // code
  "|(\\*[^*\\n]+\\*|_[^\\n_]+_)" + // italic
  "|(#[\\p{L}\\p{N}_]{2,50})", // hashtag
  "gu",
);
export const LINK = /^\[([^\]]+)\]\(([^)]+)\)$/;
export const INDENT = /^(\s{2,}|\t)/;
export const CHECKBOX = /^[-•]\s*\[([ xX])\]\s+/;
export const HEADING = /^(#{1,3})\s+/;
export const NUMBERED = /^(\d+)[.)]\s+/;
export const BULLET = /^[-•]\s+/;
export const QUOTE = /^>\s?/;

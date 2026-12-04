/** Initials and a stable accent colour for avatars without a photo (Figma "Avatar"). */
import type { ThemeTokens } from "@/constants/theme";
import { firstGrapheme } from "@/shared/utils/intl";

const ACCENTS = [
  { fg: "brand", bg: "brandSubtle" },
  { fg: "categoryEvents", bg: "categoryEventsSubtle" },
  { fg: "categoryQuestions", bg: "categoryQuestionsSubtle" },
  { fg: "categoryJobs", bg: "categoryJobsSubtle" },
  { fg: "categorySpareBag", bg: "categorySpareBagSubtle" },
  { fg: "categoryProperty", bg: "categoryPropertySubtle" },
] as const;

/** Up to two initials: first letters of the first and last word, grapheme-safe (Ethiopic, emoji). */
export function twoInitials(name?: string | null): string {
  const words = (name ?? "").trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return "?";
  const first = firstGrapheme(words[0]);
  const last = words.length > 1 ? firstGrapheme(words[words.length - 1]) : "";
  return `${first}${last}`.toLocaleUpperCase();
}

/** The same seed always gets the same accent. */
export function accentFor(theme: ThemeTokens, seed?: string | null): { fg: string; bg: string } {
  let hash = 0;
  for (const ch of seed ?? "") hash = (hash * 31 + ch.codePointAt(0)!) >>> 0;
  const pick = ACCENTS[hash % ACCENTS.length];
  return { fg: theme[pick.fg], bg: theme[pick.bg] };
}

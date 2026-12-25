import { createHash } from "node:crypto";

import {
  ACHIEVEMENT_MIN_LENGTH,
  SKILL_SPELLINGS,
  EVIDENCE_BODY_MAX_LENGTH,
  NUMBER_PATTERN,
} from "../constants/sources.constants";
import type {
  AchievementPayload,
  ParentPayload,
  SuggestionDraft,
} from "./types";

/** Lowercase, single-spaced: the form used for matching and dedupe keys. */
export function norm(value: string): string {
  return value.toLowerCase().replace(/\s+/g, " ").trim();
}

export function shortHash(value: string): string {
  return createHash("sha256").update(value).digest("hex").slice(0, 12);
}

export function clip(value: string, max = EVIDENCE_BODY_MAX_LENGTH): string {
  const text = value.trim();
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

const ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
};

export function decodeEntities(value: string): string {
  return value.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (match, code: string) => {
    if (code[0] === "#") {
      const point =
        code[1] === "x" || code[1] === "X"
          ? Number.parseInt(code.slice(2), 16)
          : Number.parseInt(code.slice(1), 10);
      return Number.isFinite(point) && point > 0 && point < 0x110000
        ? String.fromCodePoint(point)
        : match;
    }
    return ENTITIES[code.toLowerCase()] ?? match;
  });
}

/** Readable text from HTML: no scripts, styles, or tags. */
export function stripHtml(html: string): string {
  return decodeEntities(
    html
      .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
      .replace(/<(script|style|noscript|svg)[\s\S]*?<\/\1>/gi, " ")
      .replace(/<br\s*\/?>|<\/(p|div|li|h[1-6])>/gi, "\n")
      .replace(/<[^>]+>/g, " "),
  )
    .replace(/[ \t\f\v]+/g, " ")
    .replace(/\s*\n\s*/g, "\n")
    .trim();
}

/** Every number in the text, as written. */
export function numbersIn(text: string): string[] {
  return [...text.matchAll(NUMBER_PATTERN)].map((match) => match[0].trim());
}

/** Digits only, so "1,200" in a claim matches "1200" in the evidence. */
export function digitsOf(token: string): string {
  return token.replace(/[^0-9.]/g, "").replace(/\.$/, "");
}

/** True when every number in `claim` appears somewhere in `evidence`. */
export function numbersGrounded(claim: string, evidence: string): boolean {
  const available = new Set(numbersIn(evidence).map(digitsOf));
  return numbersIn(claim).every((token) => available.has(digitsOf(token)));
}

/** True when the term appears in the text as a word, not inside another. */
export function mentions(text: string, term: string): boolean {
  const needle = norm(term);
  if (!needle) return false;
  const haystack = norm(text);
  let from = 0;
  while (true) {
    const index = haystack.indexOf(needle, from);
    if (index < 0) return false;
    const before = haystack[index - 1];
    const after = haystack[index + needle.length];
    const boundary = (char: string | undefined) =>
      char === undefined || !/[a-z0-9]/.test(char);
    if (boundary(before) && boundary(after)) return true;
    from = index + 1;
  }
}

/** Bullet lines from a free-text description (LinkedIn, project notes). */
export function descriptionLines(text: string): string[] {
  return text
    .split(/\r?\n|(?:^|\s)[•▪◦●·]\s+/)
    .map((line) => line.replace(/^\s*[-*–—•▪◦●·]\s*/, "").trim())
    .filter((line) => line.length >= ACHIEVEMENT_MIN_LENGTH);
}

/** A slug or tag ("postgresql", "machine-learning") as people write it. */
export function skillFromSlug(slug: string): string {
  const known = SKILL_SPELLINGS[slug.toLowerCase()];
  if (known) return known;
  return slug
    .split(/[-_]/)
    .map((word) =>
      word.length <= 2
        ? word.toUpperCase()
        : word[0].toUpperCase() + word.slice(1),
    )
    .join(" ");
}

// ---- suggestion builders: one place decides keys ----

export function skillSuggestion(
  name: string,
  evidence: string[],
  category = "",
): SuggestionDraft {
  return {
    type: "skill",
    key: `skill:${norm(name)}`,
    payload: { name: name.trim(), category },
    evidence,
  };
}

export function parentKey(parent: {
  kind: string;
  name: string;
  title: string;
}): string {
  return `${parent.kind}:${norm(parent.name)}:${norm(parent.title)}`;
}

export function parentSuggestion(
  parent: ParentPayload,
  evidence: string[],
): SuggestionDraft {
  return {
    type: parent.kind,
    key: parentKey(parent),
    payload: parent,
    evidence,
  };
}

export function achievementSuggestion(
  parent: SuggestionDraft & { payload: ParentPayload },
  input: Pick<AchievementPayload, "text" | "metrics" | "skills"> & {
    date_range?: string;
  },
  evidence: string[],
): SuggestionDraft {
  const payload: AchievementPayload = {
    parent_key: parent.key,
    parent_name: parent.payload.name,
    parent_kind: parent.payload.kind,
    text: input.text.trim(),
    metrics: input.metrics,
    skills: input.skills,
    date_range: input.date_range ?? parent.payload.date_range,
  };
  return {
    type: "achievement",
    key: `achievement:${parent.key}:${shortHash(norm(payload.text))}`,
    payload,
    evidence,
  };
}

/** Same key from two places: keep the first payload, join the evidence. */
export function mergeSuggestions(drafts: SuggestionDraft[]): SuggestionDraft[] {
  const byKey = new Map<string, SuggestionDraft>();
  for (const draft of drafts) {
    const existing = byKey.get(draft.key);
    if (!existing) {
      byKey.set(draft.key, { ...draft, evidence: [...draft.evidence] });
      continue;
    }
    for (const id of draft.evidence) {
      if (!existing.evidence.includes(id)) existing.evidence.push(id);
    }
  }
  return [...byKey.values()];
}

/** "Jan 2021" + "" → "Jan 2021 – Present". */
export function dateRange(start: string, end: string): string {
  const from = start.trim();
  const to = end.trim();
  if (!from && !to) return "";
  if (!from) return to;
  return `${from} – ${to || "Present"}`;
}

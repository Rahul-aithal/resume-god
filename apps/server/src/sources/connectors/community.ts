import {
  HUGGINGFACE_API,
  HUGGINGFACE_LIBRARY_SKILLS,
  HUGGINGFACE_MAX_ITEMS,
  HUGGINGFACE_MIN_DOWNLOADS,
  PASTE_ITEM_MAX_LENGTH,
  STACKEXCHANGE_API,
  STACKOVERFLOW_MAX_SKILLS,
  STACKOVERFLOW_MAX_TAGS,
  STACKOVERFLOW_MIN_TAG_SCORE,
} from "../constants/sources.constants";
import { fetchJson } from "./safe-fetch";
import {
  achievementSuggestion,
  clip,
  mergeSuggestions,
  parentSuggestion,
  shortHash,
  skillFromSlug,
  skillSuggestion,
} from "./text";
import type {
  ConnectorContext,
  ConnectorResult,
  EvidenceDraft,
  ParentPayload,
  SuggestionDraft,
} from "./types";

// ---- Hugging Face ----

interface HubItem {
  id: string;
  likes?: number;
  downloads?: number;
  pipeline_tag?: string;
  tags?: string[];
  createdAt?: string;
  lastModified?: string;
}

const HUB_KINDS = [
  { path: "models", kind: "model", url: "" },
  { path: "datasets", kind: "dataset", url: "datasets/" },
  { path: "spaces", kind: "space", url: "spaces/" },
] as const;

export async function fetchHuggingFace(
  username: string,
  context: ConnectorContext,
): Promise<ConnectorResult> {
  const evidence: EvidenceDraft[] = [];
  const suggestions: SuggestionDraft[] = [];
  const warnings: string[] = [];
  for (const hub of HUB_KINDS) {
    let items: HubItem[];
    try {
      items = await fetchJson<HubItem[]>(
        context.fetch,
        `${HUGGINGFACE_API}/${hub.path}?author=${encodeURIComponent(username)}&sort=likes&direction=-1&limit=${HUGGINGFACE_MAX_ITEMS}&full=true`,
        "Hugging Face",
      );
    } catch (error) {
      warnings.push(`${hub.path}: ${(error as Error).message}`);
      continue;
    }
    for (const item of items) {
      const externalId = `${hub.kind}:${item.id}`;
      const url = `https://huggingface.co/${hub.url}${item.id}`;
      const libraries = (item.tags ?? [])
        .map((tag) => HUGGINGFACE_LIBRARY_SKILLS[tag])
        .filter((name): name is string => Boolean(name));
      evidence.push({
        externalId,
        kind: hub.kind,
        title: item.id,
        url,
        body: [
          item.pipeline_tag ? `Task: ${item.pipeline_tag}` : "",
          libraries.length ? `Libraries: ${libraries.join(", ")}` : "",
          item.downloads != null ? `Downloads: ${item.downloads}` : "",
          item.likes != null ? `Likes: ${item.likes}` : "",
        ]
          .filter(Boolean)
          .join("\n"),
        occurredAt: (item.lastModified ?? item.createdAt ?? "").slice(0, 10),
        data: { likes: item.likes ?? 0, downloads: item.downloads ?? 0 },
      });
      for (const library of libraries) {
        suggestions.push(skillSuggestion(library, [externalId]));
      }
      const project = parentSuggestion(
        {
          kind: "project",
          name: item.id.split("/").pop() ?? item.id,
          title: "",
          url,
          date_range: (item.createdAt ?? "").slice(0, 4),
        },
        [externalId],
      ) as SuggestionDraft & { payload: ParentPayload };
      suggestions.push(project);
      const downloads = item.downloads ?? 0;
      suggestions.push(
        achievementSuggestion(
          project,
          {
            text: `Published the ${item.id} ${hub.kind} on Hugging Face`,
            metrics:
              downloads >= HUGGINGFACE_MIN_DOWNLOADS
                ? [`${downloads} downloads`]
                : [],
            skills: libraries,
          },
          [externalId],
        ),
      );
    }
  }
  if (evidence.length === 0 && warnings.length === HUB_KINDS.length) {
    throw new Error(warnings[0]);
  }
  return { evidence, suggestions: mergeSuggestions(suggestions), warnings };
}

// ---- Stack Overflow ----

interface StackUser {
  user_id: number;
  display_name: string;
  reputation: number;
  link: string;
  badge_counts: { gold: number; silver: number; bronze: number };
  creation_date: number;
}
interface StackTag {
  tag_name: string;
  answer_count: number;
  answer_score: number;
  question_count: number;
}

export async function fetchStackOverflow(
  userId: string,
  context: ConnectorContext,
): Promise<ConnectorResult> {
  const site = "site=stackoverflow";
  const users = await fetchJson<{ items: StackUser[] }>(
    context.fetch,
    `${STACKEXCHANGE_API}/users/${userId}?${site}`,
    "Stack Overflow",
  );
  const user = users.items[0];
  if (!user) throw new Error("Stack Overflow has no user with that id.");
  const tags = await fetchJson<{ items: StackTag[] }>(
    context.fetch,
    `${STACKEXCHANGE_API}/users/${userId}/top-tags?${site}&pagesize=${STACKOVERFLOW_MAX_TAGS}`,
    "Stack Overflow",
  );
  const externalId = `user:${user.user_id}`;
  const evidence: EvidenceDraft[] = [
    {
      externalId,
      kind: "profile",
      title: `${user.display_name} on Stack Overflow`,
      url: user.link,
      body: [
        `Reputation: ${user.reputation}`,
        `Badges: ${user.badge_counts.gold} gold, ${user.badge_counts.silver} silver, ${user.badge_counts.bronze} bronze`,
        "Top tags:",
        ...tags.items.map(
          (tag) =>
            `${tag.tag_name}: ${tag.answer_count} answers, answer score ${tag.answer_score}`,
        ),
      ].join("\n"),
      occurredAt: new Date(user.creation_date * 1000)
        .toISOString()
        .slice(0, 10),
      data: { reputation: user.reputation },
    },
  ];
  const suggestions = tags.items
    .filter((tag) => tag.answer_score >= STACKOVERFLOW_MIN_TAG_SCORE)
    .slice(0, STACKOVERFLOW_MAX_SKILLS)
    .map((tag) => skillSuggestion(skillFromSlug(tag.tag_name), [externalId]));
  return { evidence, suggestions, warnings: [] };
}

// ---- pasted text (X posts, notes, anything without an API) ----

export function pastedEvidence(
  kind: string,
  items: Array<{ text: string; url?: string; date?: string }>,
): EvidenceDraft[] {
  return items
    .filter((item) => item.text.trim())
    .map((item) => {
      const text = clip(item.text, PASTE_ITEM_MAX_LENGTH);
      return {
        externalId: `paste:${shortHash(text)}`,
        kind: kind === "x" ? "post" : "note",
        title: text.split("\n")[0].slice(0, 80),
        url: item.url ?? "",
        body: text,
        occurredAt: item.date ?? "",
        data: {},
      };
    });
}

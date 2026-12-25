import { numbersGrounded } from "../sources/connectors/text";
import {
  HEADLINE_MAX_LENGTH,
  INSIGHTS_EVIDENCE_CHARS,
  MAX_TRAITS,
  PROFILE_HEADLINE_SKILLS,
  SUMMARY_MAX_LENGTH,
} from "./constants/profile.constants";

export interface InsightsInput {
  name: string;
  experiences: Array<{ name: string; title: string; date_range: string }>;
  projects: Array<{ name: string }>;
  skills: Array<{ name: string; achievements: number; evidence_count: number }>;
  achievements: string[];
  softSkills: Array<{ name: string; detail: string }>;
  evidence: Array<{ id: string; source: string; title: string; body: string }>;
}

export interface Insights {
  headline: string;
  summary: string;
  traits: Array<{ name: string; detail: string; evidence_ids: string[] }>;
}

/** Everything the claims may draw on: numbers must come from here. */
export function insightsCorpus(input: InsightsInput): string {
  return [
    ...input.experiences.map(
      (row) => `${row.title} ${row.name} ${row.date_range}`,
    ),
    ...input.projects.map((row) => row.name),
    ...input.skills.map((row) => row.name),
    ...input.achievements,
    ...input.softSkills.map((row) => `${row.name} ${row.detail}`),
    ...input.evidence.map((row) => `${row.title}\n${row.body}`),
    String(input.experiences.length),
    String(input.projects.length),
  ].join("\n");
}

export function insightsPrompt(input: InsightsInput): string {
  const lines = (items: string[]) =>
    items.length ? items.map((item) => `- ${item}`).join("\n") : "(none)";
  return `Write a short professional profile from the facts below. Use only these facts.
Every number you write must appear in them. Don't name employers that aren't listed.

Name: ${input.name}

Roles:
${lines(input.experiences.map((row) => `${row.title || "Role"} at ${row.name} (${row.date_range || "dates not given"})`))}

Projects:
${lines(input.projects.map((row) => row.name))}

Skills, with how many achievements show each:
${lines(input.skills.map((row) => `${row.name} (${row.achievements})`))}

Achievements:
${lines(input.achievements)}

Working traits the person confirmed:
${lines(input.softSkills.map((row) => `${row.name}: ${row.detail}`))}

Public work (cite by [id]):
${input.evidence.map((row) => `[${row.id}] (${row.source}) ${row.title}: ${row.body.slice(0, INSIGHTS_EVIDENCE_CHARS)}`).join("\n") || "(none)"}

Answer with JSON only:
{"headline":"one line, at most 12 words: role and focus",
 "summary":"2 or 3 sentences in the third person, no first names, concrete",
 "traits":[{"name":"2-3 words, e.g. Clear communicator","detail":"one sentence on what shows it","evidence":["id"]}]}
At most ${MAX_TRAITS} traits, each citing public work.`;
}

/** Keeps what the facts support: grounded numbers and traits that cite real evidence. */
export function groundInsights(
  raw: Record<string, unknown>,
  input: InsightsInput,
): Insights | null {
  const corpus = insightsCorpus(input);
  const ids = new Set(input.evidence.map((row) => row.id));
  const text = (value: unknown, max: number) =>
    typeof value === "string" ? value.trim().slice(0, max) : "";
  const headline = text(raw.headline, HEADLINE_MAX_LENGTH);
  const summary = text(raw.summary, SUMMARY_MAX_LENGTH);
  if (!headline || !summary) return null;
  if (!numbersGrounded(headline, corpus) || !numbersGrounded(summary, corpus))
    return null;
  const traits = (Array.isArray(raw.traits) ? raw.traits : [])
    .filter(
      (item): item is Record<string, unknown> =>
        Boolean(item) && typeof item === "object",
    )
    .map((item) => ({
      name: text(item.name, 60),
      detail: text(item.detail, 300),
      evidence_ids: (Array.isArray(item.evidence) ? item.evidence : []).filter(
        (id): id is string => typeof id === "string" && ids.has(id),
      ),
    }))
    .filter(
      (trait) =>
        trait.name &&
        trait.detail &&
        trait.evidence_ids.length > 0 &&
        numbersGrounded(trait.detail, corpus),
    )
    .slice(0, MAX_TRAITS);
  return { headline, summary, traits };
}

/** Without an LLM: a plain headline and summary built from the graph's own words. */
export function deterministicInsights(input: InsightsInput): Insights {
  const current =
    input.experiences.find((row) => /present/i.test(row.date_range)) ??
    input.experiences[0];
  const top = input.skills
    .slice(0, PROFILE_HEADLINE_SKILLS)
    .map((row) => row.name);
  const headline = [current?.title, top.join(", ")].filter(Boolean).join(" · ");
  const parts: string[] = [];
  if (current) {
    parts.push(
      `${current.title ? `${current.title} at` : "Works at"} ${current.name}.`,
    );
  }
  if (top.length > 0) {
    parts.push(`Most of the recorded work uses ${top.join(", ")}.`);
  }
  if (input.projects.length > 0) {
    const named = input.projects
      .slice(0, 3)
      .map((row) => row.name)
      .join(", ");
    parts.push(`Projects include ${named}.`);
  }
  return {
    headline,
    summary: parts.join(" "),
    traits: input.softSkills.slice(0, MAX_TRAITS).map((row) => ({
      name: row.name,
      detail: row.detail,
      evidence_ids: [],
    })),
  };
}

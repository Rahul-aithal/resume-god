import type { LlmProvider } from "../llm/llm-provider.interface";
import {
  EXTRACT_ITEM_MAX_LENGTH,
  EXTRACT_MAX_SOFT_SKILLS,
} from "./constants/sources.constants";
import {
  achievementSuggestion,
  clip,
  mentions,
  numbersGrounded,
  numbersIn,
  skillSuggestion,
  norm,
} from "./connectors/text";
import type { ParentPayload, SuggestionDraft } from "./connectors/types";

export interface ExtractEvidence {
  /** profile_evidence.id */
  id: string;
  source: string;
  title: string;
  body: string;
}

export interface ExtractParent {
  key: string;
  payload: ParentPayload;
}

export function extractPrompt(
  evidence: ExtractEvidence[],
  parents: ExtractParent[],
): string {
  const items = evidence
    .map(
      (item) =>
        `[${item.id}] (${item.source}) ${item.title}\n${clip(item.body, EXTRACT_ITEM_MAX_LENGTH)}`,
    )
    .join("\n\n");
  const parentList = parents.length
    ? parents
        .map(
          (parent) =>
            `- ${parent.key}: ${parent.payload.kind} "${parent.payload.name}"${parent.payload.title ? ` (${parent.payload.title})` : ""}`,
        )
        .join("\n")
    : "(none)";
  return `You read a person's public work and list facts for their resume.

Rules:
- Use only what the evidence says. Never guess, never add numbers.
- Every number you write must appear in the evidence you cite.
- Skills are technologies, tools, methods, or domains named in the evidence.
- Achievements are one sentence, past tense, starting with a verb, about something
  this person did. Put each under one of the listed parents by its key; skip the
  achievement if none fits.
- Soft skills are working traits (for example "Clear technical writer") that the
  evidence shows; say in "detail" what shows it. At most ${EXTRACT_MAX_SOFT_SKILLS}.
- Cite evidence by its [id].

Parents:
${parentList}

Evidence:
${items}

Answer with JSON only:
{"skills":[{"name":"","evidence":["id"]}],
 "achievements":[{"parent":"key","text":"","metrics":[""],"skills":[""],"evidence":["id"]}],
 "soft_skills":[{"name":"","detail":"","evidence":["id"]}]}`;
}

const strings = (value: unknown): string[] =>
  Array.isArray(value)
    ? value.filter(
        (item): item is string =>
          typeof item === "string" && item.trim() !== "",
      )
    : [];

const records = (value: unknown): Array<Record<string, unknown>> =>
  Array.isArray(value)
    ? value.filter(
        (item): item is Record<string, unknown> =>
          Boolean(item) && typeof item === "object",
      )
    : [];

/**
 * Turns the model's answer into suggestions, keeping only what the cited
 * evidence supports: a skill must be named there, and every number in an
 * achievement must appear there. Everything else is dropped, not repaired.
 */
export function groundExtraction(
  raw: Record<string, unknown>,
  evidence: ExtractEvidence[],
  parents: ExtractParent[],
): { suggestions: SuggestionDraft[]; dropped: number } {
  const byId = new Map(evidence.map((item) => [item.id, item]));
  const parentByKey = new Map(parents.map((parent) => [parent.key, parent]));
  const suggestions: SuggestionDraft[] = [];
  let dropped = 0;

  const cited = (value: unknown) => strings(value).filter((id) => byId.has(id));
  const textOf = (ids: string[]) =>
    ids.map((id) => `${byId.get(id)!.title}\n${byId.get(id)!.body}`).join("\n");

  for (const skill of records(raw.skills)) {
    const name = typeof skill.name === "string" ? skill.name.trim() : "";
    const ids = cited(skill.evidence);
    if (!name || ids.length === 0 || !mentions(textOf(ids), name)) {
      dropped += 1;
      continue;
    }
    suggestions.push(skillSuggestion(name, ids));
  }

  for (const achievement of records(raw.achievements)) {
    const text =
      typeof achievement.text === "string" ? achievement.text.trim() : "";
    const parent = parentByKey.get(String(achievement.parent ?? ""));
    const ids = cited(achievement.evidence);
    const source = textOf(ids);
    const metrics = strings(achievement.metrics).map((metric) => metric.trim());
    if (
      !text ||
      !parent ||
      ids.length === 0 ||
      !numbersGrounded(text, source) ||
      !metrics.every(
        (metric) =>
          numbersIn(metric).length > 0 && numbersGrounded(metric, source),
      )
    ) {
      dropped += 1;
      continue;
    }
    const skills = strings(achievement.skills).filter((name) =>
      mentions(source, name),
    );
    suggestions.push(
      achievementSuggestion(
        {
          type: parent.payload.kind,
          key: parent.key,
          payload: parent.payload,
          evidence: [],
        },
        { text, metrics, skills },
        ids,
      ),
    );
    for (const name of skills) suggestions.push(skillSuggestion(name, ids));
  }

  const seen = new Set<string>();
  for (const trait of records(raw.soft_skills)) {
    const name = typeof trait.name === "string" ? trait.name.trim() : "";
    const detail = typeof trait.detail === "string" ? trait.detail.trim() : "";
    const ids = cited(trait.evidence);
    if (
      !name ||
      !detail ||
      ids.length === 0 ||
      seen.has(norm(name)) ||
      seen.size >= EXTRACT_MAX_SOFT_SKILLS ||
      !numbersGrounded(detail, textOf(ids))
    ) {
      dropped += 1;
      continue;
    }
    seen.add(norm(name));
    suggestions.push({
      type: "soft_skill",
      key: `soft_skill:${norm(name)}`,
      payload: { name, detail },
      evidence: ids,
    });
  }

  return { suggestions, dropped };
}

export async function extractWithProvider(
  provider: LlmProvider,
  evidence: ExtractEvidence[],
  parents: ExtractParent[],
) {
  const raw = await provider.completeJson(extractPrompt(evidence, parents));
  return groundExtraction(raw, evidence, parents);
}

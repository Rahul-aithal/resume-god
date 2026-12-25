import type {
  ContactField,
  SuggestionType,
} from "../constants/sources.constants";

/** One raw item a source holds: a repo, a position, a post. */
export interface EvidenceDraft {
  /** Stable within the source, so a re-sync updates the same row. */
  externalId: string;
  kind: string;
  title: string;
  url: string;
  body: string;
  occurredAt: string;
  data: Record<string, unknown>;
}

export interface SkillPayload {
  name: string;
  category?: string;
}
export interface ParentPayload {
  kind: "experience" | "project";
  name: string;
  title: string;
  url: string;
  date_range: string;
}
export interface AchievementPayload {
  /** Key of the experience or project suggestion it belongs to. */
  parent_key: string;
  /** Shown in review, and used to find the parent in the graph. */
  parent_name: string;
  parent_kind: "experience" | "project";
  text: string;
  metrics: string[];
  /** Skill names, not ids: they're matched or created on accept. */
  skills: string[];
  date_range: string;
}
export interface EducationPayload {
  institution: string;
  credential: string;
  date_range: string;
}
export interface CertificationPayload {
  name: string;
  issuer: string;
  issued_on: string;
}
export interface SoftSkillPayload {
  name: string;
  detail: string;
}
export interface ContactPayload {
  field: ContactField;
  value: string;
}

export type SuggestionPayload =
  | SkillPayload
  | ParentPayload
  | AchievementPayload
  | EducationPayload
  | CertificationPayload
  | SoftSkillPayload
  | ContactPayload;

export interface SuggestionDraft {
  type: SuggestionType;
  key: string;
  payload: SuggestionPayload;
  /** External ids of the evidence it came from (same source). */
  evidence: string[];
}

export interface ConnectorResult {
  evidence: EvidenceDraft[];
  suggestions: SuggestionDraft[];
  /** Something went partly wrong but the sync still has results. */
  warnings: string[];
}

/** Fetch with the server's safety rules (see safe-fetch.ts). Tests swap it. */
export type Fetcher = (url: string, init?: RequestInit) => Promise<Response>;

export interface ConnectorContext {
  fetch: Fetcher;
  githubToken?: string;
}

import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";

import { GraphRepository } from "../graph/graph.repository";
import { GraphService } from "../graph/graph.service";
import { LlmProviderChainService } from "../llm/provider-chain.service";
import { SettingsService } from "../settings/settings.service";
import { pastedEvidence } from "./connectors/community";
import { normalizeHandle, runConnector, sourceUrl } from "./connectors/index";
import { importLinkedIn } from "./connectors/linkedin";
import { safeFetch } from "./connectors/safe-fetch";
import { mergeSuggestions, norm, parentKey } from "./connectors/text";
import type {
  AchievementPayload,
  CertificationPayload,
  ConnectorResult,
  ContactPayload,
  EducationPayload,
  Fetcher,
  ParentPayload,
  SkillPayload,
  SoftSkillPayload,
  SuggestionDraft,
} from "./connectors/types";
import {
  CONTACT_FIELDS,
  EXTRACT_BATCH_SIZE,
  EXTRACT_MAX_ITEMS,
  EXTRACT_MIN_BODY_LENGTH,
  FETCHED_KINDS,
  LINKEDIN_EXPORT_HANDLE,
  type SourceKind,
  type SuggestionStatus,
  type SuggestionType,
} from "./constants/sources.constants";
import type { SuggestionEditDto } from "./dto/sources.dto";
import {
  extractWithProvider,
  type ExtractEvidence,
  type ExtractParent,
} from "./extract";
import {
  SourcesRepository,
  type SourceRow,
  type SuggestionRow,
} from "./sources.repository";

/** What's already in the graph, by the same keys suggestions use. */
interface GraphIndex {
  skills: Map<string, string>;
  parents: Map<string, string>;
  parentsByName: Map<string, string>;
  achievements: Set<string>;
  education: Set<string>;
  certifications: Set<string>;
  softSkills: Set<string>;
  contact: Record<string, string>;
}

/** Accept parents and skills first, so achievements can attach to them. */
const DECIDE_ORDER: SuggestionType[] = [
  "experience",
  "project",
  "skill",
  "achievement",
  "education",
  "certification",
  "soft_skill",
  "contact",
];

@Injectable()
export class SourcesService {
  private readonly logger = new Logger(SourcesService.name);
  /** Syncs running in this process. A "syncing" row not here was orphaned. */
  private readonly running = new Set<number>();
  private readonly inflight = new Set<Promise<void>>();
  /** Network access for connectors. Tests replace it with a stub. */
  fetcher: Fetcher = safeFetch;

  constructor(
    private readonly repo: SourcesRepository,
    private readonly graph: GraphService,
    private readonly graphRepo: GraphRepository,
    private readonly settings: SettingsService,
    private readonly chain: LlmProviderChainService,
    @Inject(ConfigService) private readonly config: ConfigService,
  ) {}

  // ---- sources ----

  async list(userId: string) {
    const [sources, evidence, pending] = await Promise.all([
      this.repo.listSources(userId),
      this.repo.evidenceCounts(userId),
      this.repo.pendingCounts(userId),
    ]);
    return sources.map((row) => this.sourceResponse(row, evidence, pending));
  }

  private sourceResponse(
    row: SourceRow,
    evidence: Map<number, number>,
    pending: Map<number, number>,
  ) {
    const status =
      row.status === "syncing" && !this.running.has(row.id)
        ? "error"
        : row.status;
    return {
      id: row.id,
      kind: row.kind,
      handle: row.handle,
      url: sourceUrl(row.kind as SourceKind, row.handle),
      status,
      error:
        status === "error" && row.status === "syncing"
          ? "The sync stopped when the server restarted. Sync again."
          : row.error,
      warning: row.warning,
      last_synced_at: row.lastSyncedAt?.toISOString() ?? null,
      evidence_count: evidence.get(row.id) ?? 0,
      pending_count: pending.get(row.id) ?? 0,
      fetchable: FETCHED_KINDS.includes(row.kind as SourceKind),
    };
  }

  private async respond(userId: string, id: number) {
    const row = await this.repo.getSource(userId, id);
    if (!row) throw new NotFoundException(`Source not found: ${id}`);
    const [evidence, pending] = await Promise.all([
      this.repo.evidenceCounts(userId),
      this.repo.pendingCounts(userId),
    ]);
    return this.sourceResponse(row, evidence, pending);
  }

  async create(userId: string, kind: SourceKind, input: string) {
    const handle = normalizeHandle(kind, input);
    if (await this.repo.findSource(userId, kind, handle)) {
      throw new ConflictException("That source is already connected.");
    }
    const row = await this.repo.insertSource(userId, kind, handle);
    if (FETCHED_KINDS.includes(kind)) return this.sync(userId, row.id);
    return this.respond(userId, row.id);
  }

  async remove(userId: string, id: number): Promise<void> {
    if (!(await this.repo.getSource(userId, id))) {
      throw new NotFoundException(`Source not found: ${id}`);
    }
    await this.repo.deleteSource(userId, id);
  }

  /** Starts reading the source in the background; poll the list for status. */
  async sync(userId: string, id: number) {
    const row = await this.repo.getSource(userId, id);
    if (!row) throw new NotFoundException(`Source not found: ${id}`);
    const kind = row.kind as SourceKind;
    if (!FETCHED_KINDS.includes(kind)) {
      throw new BadRequestException(
        kind === "linkedin"
          ? "Upload a new LinkedIn export to update it."
          : "This source has nothing to sync. Paste text into it instead.",
      );
    }
    const githubToken = this.config.get<string>("GITHUB_TOKEN") || undefined;
    this.start(userId, row, () =>
      runConnector(kind, row.handle, { fetch: this.fetcher, githubToken })!,
    );
    return this.respond(userId, id);
  }

  async importLinkedIn(
    userId: string,
    files: Array<{ name: string; text: string }>,
  ) {
    const source =
      (await this.repo.findSource(
        userId,
        "linkedin",
        LINKEDIN_EXPORT_HANDLE,
      )) ??
      (await this.repo.insertSource(
        userId,
        "linkedin",
        LINKEDIN_EXPORT_HANDLE,
      ));
    const byName = Object.fromEntries(
      files.map((file) => [file.name, file.text]),
    );
    this.start(userId, source, async () => importLinkedIn(byName));
    return this.respond(userId, source.id);
  }

  async paste(
    userId: string,
    id: number,
    items: Array<{ text: string; url?: string; date?: string }>,
  ) {
    const row = await this.repo.getSource(userId, id);
    if (!row) throw new NotFoundException(`Source not found: ${id}`);
    this.start(userId, row, async () => ({
      evidence: pastedEvidence(row.kind, items),
      suggestions: [],
      warnings: [],
    }));
    return this.respond(userId, id);
  }

  /** Resolves when every background sync has finished (tests, shutdown). */
  async idle(): Promise<void> {
    while (this.inflight.size > 0) await Promise.all([...this.inflight]);
  }

  private start(
    userId: string,
    source: SourceRow,
    read: () => Promise<ConnectorResult>,
  ): void {
    if (this.running.has(source.id)) {
      throw new ConflictException("This source is already syncing.");
    }
    this.running.add(source.id);
    const task = (async () => {
      try {
        await this.repo.setStatus(source.id, "syncing");
        const result = await read();
        const warnings = await this.store(userId, source.id, result);
        await this.repo.setStatus(source.id, "ok", {
          warning: warnings.length ? warnings.join(" ") : null,
          synced: true,
        });
      } catch (error) {
        this.logger.warn(
          `Sync of source ${source.id} failed: ${String(error)}`,
        );
        await this.repo
          .setStatus(source.id, "error", {
            error: error instanceof Error ? error.message : String(error),
          })
          .catch(() => undefined);
      } finally {
        this.running.delete(source.id);
      }
    })();
    this.inflight.add(task);
    void task.finally(() => this.inflight.delete(task));
  }

  // ---- storing results ----

  private async graphIndex(userId: string): Promise<GraphIndex> {
    const [
      skills,
      parents,
      achievements,
      education,
      certifications,
      softSkills,
      contact,
    ] = await Promise.all([
      this.graphRepo.listSkills(userId),
      this.graphRepo.listParents(userId),
      this.graphRepo.listAchievements(userId),
      this.graph.listEducation(userId),
      this.graph.listCertifications(userId),
      this.graph.listSoftSkills(userId),
      this.graphRepo.getContact(userId),
    ]);
    const skillMap = new Map<string, string>();
    for (const skill of skills) {
      skillMap.set(norm(skill.name), skill.id);
      for (const alias of skill.aliases) skillMap.set(norm(alias), skill.id);
    }
    return {
      skills: skillMap,
      parents: new Map(parents.map((parent) => [parentKey(parent), parent.id])),
      parentsByName: new Map(
        parents.map((parent) => [
          `${parent.kind}:${norm(parent.name)}`,
          parent.id,
        ]),
      ),
      achievements: new Set(achievements.map((row) => norm(row.text))),
      education: new Set(
        education.map(
          (row) => `${norm(row.institution)}:${norm(row.credential)}`,
        ),
      ),
      certifications: new Set(certifications.map((row) => norm(row.name))),
      softSkills: new Set(softSkills.map((row) => norm(row.name))),
      contact: {
        location: contact?.location ?? "",
        linkedin: contact?.linkedin ?? "",
        github: contact?.github ?? "",
        personal_site: contact?.personalSite ?? "",
      },
    };
  }

  private inGraph(draft: SuggestionDraft, index: GraphIndex): boolean {
    const payload = draft.payload as unknown as Record<string, string>;
    switch (draft.type) {
      case "skill":
        return index.skills.has(norm(payload.name));
      case "experience":
      case "project":
        return (
          index.parents.has(draft.key) ||
          index.parentsByName.has(`${draft.type}:${norm(payload.name)}`)
        );
      case "achievement":
        return index.achievements.has(norm(payload.text));
      case "education":
        return index.education.has(
          `${norm(payload.institution)}:${norm(payload.credential)}`,
        );
      case "certification":
        return index.certifications.has(norm(payload.name));
      case "soft_skill":
        return index.softSkills.has(norm(payload.name));
      case "contact":
        return Boolean(index.contact[payload.field]);
    }
  }

  /** Saves evidence and suggestions; returns warnings for the source row. */
  private async store(
    userId: string,
    sourceId: number,
    result: ConnectorResult,
  ): Promise<string[]> {
    const warnings = [...result.warnings];
    const { ids, changed } = await this.repo.upsertEvidence(
      userId,
      sourceId,
      result.evidence,
    );
    const index = await this.graphIndex(userId);

    const connectorDrafts = result.suggestions.map((draft) => ({
      ...draft,
      evidence: draft.evidence
        .map((externalId) => ids.get(externalId))
        .filter((id): id is string => Boolean(id)),
    }));
    await this.saveDrafts(
      userId,
      sourceId,
      connectorDrafts,
      "connector",
      index,
    );

    // Prose goes to the LLM: new or changed items with enough text.
    const prose: ExtractEvidence[] = result.evidence
      .filter((draft) => {
        const id = ids.get(draft.externalId);
        return (
          id && changed.has(id) && draft.body.length >= EXTRACT_MIN_BODY_LENGTH
        );
      })
      .slice(0, EXTRACT_MAX_ITEMS)
      .map((draft) => ({
        id: ids.get(draft.externalId)!,
        source: draft.kind,
        title: draft.title,
        body: draft.body,
      }));
    if (prose.length === 0) return warnings;

    const parents = await this.parentCandidates(userId, connectorDrafts);
    const { order, userKeys, models } = await this.settings.llmContext(userId);
    const { providers } = this.chain.resolveList(
      "auto",
      order,
      userKeys,
      models,
    );
    if (providers.length === 0) {
      warnings.push(
        "No AI provider is set up, so posts and descriptions weren't read for skills and achievements. Add a key in Settings and sync again.",
      );
      return warnings;
    }
    let dropped = 0;
    for (let start = 0; start < prose.length; start += EXTRACT_BATCH_SIZE) {
      const batch = prose.slice(start, start + EXTRACT_BATCH_SIZE);
      const attempt = await this.chain.attemptEach(
        providers,
        async (provider) => {
          if (!provider) return { result: null, ok: false, detail: "" };
          try {
            return {
              result: await extractWithProvider(provider, batch, parents),
              ok: true,
              detail: "",
            };
          } catch (error) {
            return { result: null, ok: false, detail: String(error) };
          }
        },
      );
      if (!attempt.result) {
        warnings.push(
          `Reading text with AI failed: ${attempt.errors.join("; ")}`,
        );
        break;
      }
      dropped += attempt.result.dropped;
      await this.saveDrafts(
        userId,
        sourceId,
        mergeSuggestions(attempt.result.suggestions),
        attempt.used,
        index,
      );
    }
    if (dropped > 0) {
      this.logger.log(
        `Dropped ${dropped} AI suggestions the evidence didn't support.`,
      );
    }
    return warnings;
  }

  /** Parents an extracted achievement may attach to: this sync's and the graph's. */
  private async parentCandidates(
    userId: string,
    drafts: SuggestionDraft[],
  ): Promise<ExtractParent[]> {
    const candidates = new Map<string, ExtractParent>();
    for (const draft of drafts) {
      if (draft.type === "experience" || draft.type === "project") {
        candidates.set(draft.key, {
          key: draft.key,
          payload: draft.payload as ParentPayload,
        });
      }
    }
    for (const parent of await this.graphRepo.listParents(userId)) {
      const key = parentKey(parent);
      if (candidates.has(key)) continue;
      candidates.set(key, {
        key,
        payload: {
          kind: parent.kind,
          name: parent.name,
          title: parent.title,
          url: parent.url,
          date_range: parent.dateRange,
        },
      });
    }
    return [...candidates.values()];
  }

  private async saveDrafts(
    userId: string,
    sourceId: number,
    drafts: SuggestionDraft[],
    origin: string,
    index: GraphIndex,
  ): Promise<void> {
    const existing = new Map(
      (
        await this.repo.suggestionsByKeys(
          userId,
          drafts.map((draft) => draft.key),
        )
      ).map((row) => [row.key, row]),
    );
    for (const draft of drafts) {
      const current = existing.get(draft.key);
      if (current) {
        // Already suggested: a pending one gains the new evidence. Decided ones stay decided.
        if (current.status === "pending") {
          const merged = [
            ...new Set([...current.evidenceIds, ...draft.evidence]),
          ];
          if (merged.length !== current.evidenceIds.length) {
            await this.repo.setSuggestionEvidence(current.id, merged);
          }
        }
        continue;
      }
      if (this.inGraph(draft, index)) continue;
      await this.repo.insertSuggestion({
        userId,
        sourceId,
        type: draft.type,
        key: draft.key,
        payload: draft.payload as unknown as Record<string, unknown>,
        evidenceIds: draft.evidence,
        origin,
      });
    }
  }

  // ---- suggestions ----

  async listSuggestions(userId: string, status?: SuggestionStatus) {
    const [rows, sources, counts] = await Promise.all([
      this.repo.listSuggestions(userId, status),
      this.repo.listSources(userId),
      this.repo.statusCounts(userId),
    ]);
    const evidence = new Map(
      (
        await this.repo.evidenceByIds(userId, [
          ...new Set(rows.flatMap((row) => row.evidenceIds)),
        ])
      ).map((row) => [row.id, row]),
    );
    const sourceById = new Map(sources.map((source) => [source.id, source]));
    const typeRank = (type: string) =>
      DECIDE_ORDER.indexOf(type as SuggestionType);
    return {
      counts,
      suggestions: rows
        .sort((a, b) => typeRank(a.type) - typeRank(b.type))
        .map((row) => {
          const source =
            row.sourceId != null ? sourceById.get(row.sourceId) : undefined;
          return {
            id: row.id,
            type: row.type,
            status: row.status,
            origin: row.origin,
            payload: row.payload,
            node_id: row.nodeId,
            source: source
              ? { id: source.id, kind: source.kind, handle: source.handle }
              : null,
            evidence: row.evidenceIds
              .map((id) => evidence.get(id))
              .filter((item) => item !== undefined)
              .map((item) => ({
                id: item.id,
                title: item.title,
                url: item.url,
                occurred_at: item.occurredAt,
              })),
            created_at: row.createdAt.toISOString(),
          };
        }),
    };
  }

  async reject(userId: string, id: string) {
    const row = await this.pending(userId, id);
    await this.repo.decide(row.id, "rejected");
    return { id: row.id, status: "rejected" as const, node_id: null };
  }

  async accept(userId: string, id: string, edit?: SuggestionEditDto) {
    const row = await this.pending(userId, id);
    const payload = this.applyEdit(row, edit);
    const nodeId = await this.createNode(
      userId,
      row.type as SuggestionType,
      payload,
    );
    await this.repo.decide(row.id, "accepted", { nodeId, payload });
    return { id: row.id, status: "accepted" as const, node_id: nodeId };
  }

  async decideMany(
    userId: string,
    ids: string[],
    decision: "accept" | "reject",
  ) {
    const rows = (
      await Promise.all(ids.map((id) => this.repo.getSuggestion(userId, id)))
    )
      .filter(
        (row): row is SuggestionRow =>
          row !== undefined && row.status === "pending",
      )
      .sort(
        (a, b) =>
          DECIDE_ORDER.indexOf(a.type as SuggestionType) -
          DECIDE_ORDER.indexOf(b.type as SuggestionType),
      );
    const results: Array<{
      id: string;
      status: string;
      node_id: string | null;
      error?: string;
    }> = [];
    for (const row of rows) {
      // An earlier accept may have accepted this one already (a parent or skill).
      const fresh = await this.repo.getSuggestion(userId, row.id);
      if (fresh?.status !== "pending") continue;
      try {
        results.push(
          decision === "accept"
            ? await this.accept(userId, row.id)
            : await this.reject(userId, row.id),
        );
      } catch (error) {
        results.push({
          id: row.id,
          status: "pending",
          node_id: null,
          error: error instanceof Error ? error.message : String(error),
        });
      }
    }
    return { results };
  }

  private async pending(userId: string, id: string): Promise<SuggestionRow> {
    const row = await this.repo.getSuggestion(userId, id);
    if (!row) throw new NotFoundException(`Suggestion not found: ${id}`);
    if (row.status !== "pending") {
      throw new ConflictException(`This suggestion was already ${row.status}.`);
    }
    return row;
  }

  private applyEdit(
    row: SuggestionRow,
    edit?: SuggestionEditDto,
  ): Record<string, unknown> {
    const payload = { ...row.payload };
    if (edit) {
      for (const [field, value] of Object.entries(edit)) {
        if (value !== undefined && field in payload) payload[field] = value;
      }
    }
    const required: Record<SuggestionType, string[]> = {
      skill: ["name"],
      experience: ["name"],
      project: ["name"],
      achievement: ["text"],
      education: ["institution"],
      certification: ["name"],
      soft_skill: ["name"],
      contact: ["value"],
    };
    for (const field of required[row.type as SuggestionType] ?? []) {
      if (
        typeof payload[field] !== "string" ||
        !(payload[field] as string).trim()
      ) {
        throw new BadRequestException(`${field} cannot be empty`);
      }
    }
    return payload;
  }

  // ---- turning a suggestion into a graph node ----

  private async createNode(
    userId: string,
    type: SuggestionType,
    payload: Record<string, unknown>,
  ): Promise<string> {
    switch (type) {
      case "skill":
        return this.ensureSkill(
          userId,
          (payload as unknown as SkillPayload).name,
          payload.category as string,
        );
      case "experience":
      case "project": {
        const parent = payload as unknown as ParentPayload;
        const index = await this.graphIndex(userId);
        const existing =
          index.parents.get(parentKey(parent)) ??
          index.parentsByName.get(`${parent.kind}:${norm(parent.name)}`);
        if (existing) return existing;
        const created = await this.graph.createParent(userId, {
          kind: parent.kind,
          name: parent.name,
          title: parent.title,
          url: parent.url,
          date_range: parent.date_range,
        });
        return created.id;
      }
      case "achievement": {
        const achievement = payload as unknown as AchievementPayload;
        const parentId = await this.resolveParent(userId, achievement);
        const skills: string[] = [];
        for (const name of achievement.skills) {
          const skillId = await this.ensureSkill(userId, name);
          if (!skills.includes(skillId)) skills.push(skillId);
        }
        const created = await this.graph.createAchievement(userId, {
          parent_id: parentId,
          text: achievement.text,
          date_range: achievement.date_range,
          metrics: achievement.metrics,
          skills,
        });
        return created.id;
      }
      case "education": {
        const education = payload as unknown as EducationPayload;
        const created = await this.graph.createEducation(userId, education);
        return created.id;
      }
      case "certification": {
        const certification = payload as unknown as CertificationPayload;
        const created = await this.graph.createCertification(
          userId,
          certification,
        );
        return created.id;
      }
      case "soft_skill": {
        const soft = payload as unknown as SoftSkillPayload;
        const created = await this.graph.createSoftSkill(userId, soft);
        return created.id;
      }
      case "contact": {
        const contact = payload as unknown as ContactPayload;
        if (!(CONTACT_FIELDS as readonly string[]).includes(contact.field)) {
          throw new BadRequestException(
            `Unknown contact field: ${contact.field}`,
          );
        }
        await this.graph.updateContact(userId, {
          [contact.field]: contact.value,
        });
        return `contact:${contact.field}`;
      }
    }
  }

  /** The skill's id, matched by name or alias, created (and its suggestion accepted) if new. */
  private async ensureSkill(
    userId: string,
    name: string,
    category = "",
  ): Promise<string> {
    const index = await this.graphIndex(userId);
    const existing = index.skills.get(norm(name));
    if (existing) return existing;
    const created = await this.graph.createSkill(userId, {
      name: name.trim(),
      category,
    });
    const suggestion = await this.repo.suggestionByKey(
      userId,
      `skill:${norm(name)}`,
    );
    if (suggestion?.status === "pending") {
      await this.repo.decide(suggestion.id, "accepted", { nodeId: created.id });
    }
    return created.id;
  }

  /** The achievement's parent: its suggestion (accepted now if needed) or a graph match. */
  private async resolveParent(
    userId: string,
    achievement: AchievementPayload,
  ): Promise<string> {
    const suggestion = await this.repo.suggestionByKey(
      userId,
      achievement.parent_key,
    );
    if (suggestion?.status === "pending") {
      return (await this.accept(userId, suggestion.id)).node_id;
    }
    if (suggestion?.status === "accepted" && suggestion.nodeId) {
      if (await this.graphRepo.getParent(userId, suggestion.nodeId))
        return suggestion.nodeId;
    }
    const index = await this.graphIndex(userId);
    const found =
      index.parents.get(achievement.parent_key) ??
      index.parentsByName.get(
        `${achievement.parent_kind}:${norm(achievement.parent_name)}`,
      );
    if (found) return found;
    throw new BadRequestException(
      `"${achievement.parent_name}" isn't in your graph${suggestion?.status === "rejected" ? " (you rejected it)" : ""}. Add it first, or reject this achievement.`,
    );
  }
}

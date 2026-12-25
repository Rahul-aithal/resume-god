import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { and, eq, ne } from "drizzle-orm";

import type { AppDb } from "../db/client";
import { APP_DB } from "../db/database.module";
import { authUser, profileCards } from "../db/schema";
import { GraphRepository } from "../graph/graph.repository";
import { GraphService } from "../graph/graph.service";
import { LlmProviderChainService } from "../llm/provider-chain.service";
import { SettingsService } from "../settings/settings.service";
import { SourcesRepository } from "../sources/sources.repository";
import { sourceUrl } from "../sources/connectors/index";
import type { SourceKind } from "../sources/constants/sources.constants";
import {
  INSIGHTS_MAX_ACHIEVEMENTS,
  INSIGHTS_MAX_EVIDENCE,
  INSIGHTS_MAX_SKILLS,
  PRIVATE_EVIDENCE_SOURCES,
  PROFILE_RECENT_EVIDENCE,
  RESERVED_HANDLES,
} from "./constants/profile.constants";
import {
  deterministicInsights,
  groundInsights,
  insightsPrompt,
  type Insights,
  type InsightsInput,
} from "./insights";

type CardRow = typeof profileCards.$inferSelect;

interface Viewer {
  /** The owner sees everything; a visitor sees the public cut. */
  public: boolean;
}

@Injectable()
export class ProfileService {
  constructor(
    // Bun does not emit design:paramtypes for symbol tokens; explicit is required.
    @Inject(APP_DB) private readonly db: AppDb,
    private readonly graph: GraphService,
    private readonly graphRepo: GraphRepository,
    private readonly sources: SourcesRepository,
    private readonly settings: SettingsService,
    private readonly chain: LlmProviderChainService,
  ) {}

  private async card(userId: string): Promise<CardRow | undefined> {
    const [row] = await this.db
      .select()
      .from(profileCards)
      .where(eq(profileCards.userId, userId));
    return row;
  }

  private async saveCard(
    userId: string,
    patch: Partial<CardRow>,
  ): Promise<void> {
    await this.db
      .insert(profileCards)
      .values({ userId, ...patch, updatedAt: new Date() })
      .onConflictDoUpdate({
        target: profileCards.userId,
        set: { ...patch, updatedAt: new Date() },
      });
  }

  async updateCard(
    userId: string,
    account: { display_name: string; email: string },
    patch: {
      handle?: string;
      is_public?: boolean;
      headline?: string;
      summary?: string;
    },
  ) {
    const current = await this.card(userId);
    if (patch.handle !== undefined) {
      if (RESERVED_HANDLES.has(patch.handle)) {
        throw new BadRequestException("That handle is reserved. Pick another.");
      }
      const [taken] = await this.db
        .select({ userId: profileCards.userId })
        .from(profileCards)
        .where(
          and(
            eq(profileCards.handle, patch.handle),
            ne(profileCards.userId, userId),
          ),
        );
      if (taken) throw new ConflictException("That handle is taken.");
    }
    if (patch.is_public && !(patch.handle ?? current?.handle)) {
      throw new BadRequestException(
        "Choose a handle before making the profile public.",
      );
    }
    await this.saveCard(userId, {
      ...(patch.handle !== undefined ? { handle: patch.handle } : {}),
      ...(patch.is_public !== undefined ? { isPublic: patch.is_public } : {}),
      ...(patch.headline !== undefined ? { headline: patch.headline } : {}),
      ...(patch.summary !== undefined ? { summary: patch.summary } : {}),
    });
    return this.view(userId, account, { public: false });
  }

  async getPublic(handle: string) {
    const [row] = await this.db
      .select({ card: profileCards, name: authUser.name })
      .from(profileCards)
      .innerJoin(authUser, eq(authUser.id, profileCards.userId))
      .where(
        and(eq(profileCards.handle, handle), eq(profileCards.isPublic, true)),
      );
    if (!row) throw new NotFoundException("No public profile at that address.");
    return this.view(
      row.card.userId,
      { display_name: row.name, email: "" },
      { public: true },
    );
  }

  async generateInsights(
    userId: string,
    account: { display_name: string; email: string },
  ) {
    const input = await this.insightsInput(userId, account.display_name);
    const { order, userKeys, models } = await this.settings.llmContext(userId);
    const { providers } = this.chain.resolveList(
      "auto",
      order,
      userKeys,
      models,
    );
    const attempt = await this.chain.attemptEach<Insights | null>(
      providers,
      async (provider) => {
        if (!provider)
          return { result: deterministicInsights(input), ok: true, detail: "" };
        try {
          const grounded = groundInsights(
            await provider.completeJson(insightsPrompt(input)),
            input,
          );
          return grounded
            ? { result: grounded, ok: true, detail: "" }
            : {
                result: null,
                ok: false,
                detail: "the answer used facts the profile doesn't have",
              };
        } catch (error) {
          return { result: null, ok: false, detail: String(error) };
        }
      },
    );
    const insights = attempt.result ?? deterministicInsights(input);
    await this.saveCard(userId, {
      headline: insights.headline,
      summary: insights.summary,
      traits: insights.traits,
      generatedBy: attempt.used,
      generatedAt: new Date(),
    });
    return {
      ...(await this.view(userId, account, { public: false })),
      warnings: attempt.errors,
    };
  }

  // ---- assembling the profile ----

  private async facts(userId: string) {
    const [
      skills,
      parents,
      achievements,
      education,
      certifications,
      softSkills,
      accepted,
      evidence,
      sources,
    ] = await Promise.all([
      this.graphRepo.listSkills(userId),
      this.graphRepo.listParents(userId),
      this.graphRepo.listAchievements(userId),
      this.graph.listEducation(userId),
      this.graph.listCertifications(userId),
      this.graph.listSoftSkills(userId),
      this.sources.acceptedWithEvidence(userId),
      this.sources.listEvidence(userId),
      this.sources.listSources(userId),
    ]);
    // Provenance: graph node → the evidence its accepted suggestion cited.
    const nodeEvidence = new Map<string, Set<string>>();
    for (const row of accepted) {
      if (!row.nodeId) continue;
      const set = nodeEvidence.get(row.nodeId) ?? new Set<string>();
      for (const id of row.evidenceIds) set.add(id);
      nodeEvidence.set(row.nodeId, set);
    }
    const evidenceById = new Map(evidence.map((row) => [row.id, row]));
    const skillRows = skills
      .map((skill) => {
        const shown = achievements.filter((row) =>
          row.skills.includes(skill.id),
        );
        const ids = new Set(nodeEvidence.get(skill.id) ?? []);
        for (const row of shown)
          for (const id of nodeEvidence.get(row.id) ?? []) ids.add(id);
        const found = [...ids]
          .map((id) => evidenceById.get(id))
          .filter((row) => row !== undefined);
        return {
          id: skill.id,
          name: skill.name,
          category: skill.category,
          achievements: shown.length,
          evidence_count: found.length,
          sources: [...new Set(found.map((row) => row.sourceKind))],
        };
      })
      .sort(
        (a, b) =>
          b.achievements +
            b.evidence_count -
            (a.achievements + a.evidence_count) || a.name.localeCompare(b.name),
      );
    return {
      skillRows,
      parents,
      achievements,
      education,
      certifications,
      softSkills,
      evidence,
      evidenceById,
      sources,
    };
  }

  private async view(
    userId: string,
    account: { display_name: string; email: string },
    viewer: Viewer,
  ) {
    const [card, facts, contact, counts] = await Promise.all([
      this.card(userId),
      this.facts(userId),
      this.graph.contact(userId, account.display_name, account.email),
      this.sources.statusCounts(userId),
    ]);
    const visible = (row: { sourceKind: string }) =>
      !viewer.public || !PRIVATE_EVIDENCE_SOURCES.has(row.sourceKind);
    const evidenceRef = (id: string) => {
      const row = facts.evidenceById.get(id);
      return row && visible(row)
        ? { id: row.id, title: row.title, url: row.url, source: row.sourceKind }
        : null;
    };
    const skillName = new Map(facts.skillRows.map((row) => [row.id, row.name]));
    const parentView = (kind: "experience" | "project") =>
      facts.parents
        .filter((parent) => parent.kind === kind)
        .map((parent) => ({
          id: parent.id,
          name: parent.name,
          title: parent.title,
          url: parent.url,
          date_range: parent.dateRange,
          achievements: facts.achievements
            .filter((row) => row.parentId === parent.id)
            .map((row) => ({
              id: row.id,
              text: row.text,
              metrics: row.metrics,
              skills: row.skills.map((id) => skillName.get(id) ?? id),
            })),
        }));
    return {
      name: contact.name,
      handle: card?.handle ?? null,
      is_public: card?.isPublic ?? false,
      headline: card?.headline ?? "",
      summary: card?.summary ?? "",
      traits: (card?.traits ?? []).map((trait) => ({
        name: trait.name,
        detail: trait.detail,
        evidence: trait.evidence_ids
          .map(evidenceRef)
          .filter((ref) => ref !== null),
      })),
      generated_by: card?.generatedBy ?? null,
      generated_at: card?.generatedAt?.toISOString() ?? null,
      contact: {
        location: contact.location,
        linkedin: contact.linkedin,
        github: contact.github,
        personal_site: contact.personal_site,
        ...(viewer.public ? {} : { email: contact.email }),
      },
      stats: {
        sources: facts.sources.length,
        evidence: facts.evidence.filter(visible).length,
        skills: facts.skillRows.length,
        achievements: facts.achievements.length,
        ...(viewer.public ? {} : { pending: counts.pending }),
      },
      skills: facts.skillRows,
      experiences: parentView("experience"),
      projects: parentView("project"),
      education: facts.education,
      certifications: facts.certifications,
      soft_skills: facts.softSkills.map((row) => ({
        name: row.name,
        detail: row.detail,
      })),
      links: facts.sources
        .map((source) => ({
          kind: source.kind,
          url: sourceUrl(source.kind as SourceKind, source.handle),
        }))
        .filter((link) => link.url),
      recent_evidence: facts.evidence
        .filter(visible)
        .slice(0, PROFILE_RECENT_EVIDENCE)
        .map((row) => ({
          id: row.id,
          title: row.title,
          url: row.url,
          source: row.sourceKind,
          kind: row.kind,
          occurred_at: row.occurredAt,
        })),
    };
  }

  async get(userId: string, account: { display_name: string; email: string }) {
    return this.view(userId, account, { public: false });
  }

  private async insightsInput(
    userId: string,
    name: string,
  ): Promise<InsightsInput> {
    const facts = await this.facts(userId);
    return {
      name,
      experiences: facts.parents
        .filter((row) => row.kind === "experience")
        .map((row) => ({
          name: row.name,
          title: row.title,
          date_range: row.dateRange,
        })),
      projects: facts.parents
        .filter((row) => row.kind === "project")
        .map((row) => ({ name: row.name })),
      skills: facts.skillRows.slice(0, INSIGHTS_MAX_SKILLS),
      achievements: facts.achievements
        .slice(0, INSIGHTS_MAX_ACHIEVEMENTS)
        .map((row) => row.text),
      softSkills: facts.softSkills.map((row) => ({
        name: row.name,
        detail: row.detail,
      })),
      // Traits cite public work only, so a public page can show what backs them.
      evidence: facts.evidence
        .filter((row) => !PRIVATE_EVIDENCE_SOURCES.has(row.sourceKind))
        .slice(0, INSIGHTS_MAX_EVIDENCE)
        .map((row) => ({
          id: row.id,
          source: row.sourceKind,
          title: row.title,
          body: row.body,
        })),
    };
  }
}

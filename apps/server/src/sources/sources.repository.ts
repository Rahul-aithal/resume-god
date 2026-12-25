import { Inject, Injectable } from "@nestjs/common";
import { and, count, desc, eq, inArray, sql } from "drizzle-orm";
import { randomUUID } from "node:crypto";

import type { AppDb } from "../db/client";
import { APP_DB } from "../db/database.module";
import {
  profileEvidence,
  profileSources,
  profileSuggestions,
} from "../db/schema";
import type { EvidenceDraft } from "./connectors/types";
import type {
  SourceKind,
  SourceStatus,
  SuggestionStatus,
  SuggestionType,
} from "./constants/sources.constants";

export type SourceRow = typeof profileSources.$inferSelect;
export type EvidenceRow = typeof profileEvidence.$inferSelect;
export type SuggestionRow = typeof profileSuggestions.$inferSelect;

@Injectable()
export class SourcesRepository {
  // Bun does not emit design:paramtypes for symbol tokens; explicit is required.
  constructor(@Inject(APP_DB) private readonly db: AppDb) {}

  // ---- sources ----

  async listSources(userId: string): Promise<SourceRow[]> {
    return this.db
      .select()
      .from(profileSources)
      .where(eq(profileSources.userId, userId))
      .orderBy(profileSources.createdAt);
  }

  async getSource(userId: string, id: number): Promise<SourceRow | undefined> {
    const [row] = await this.db
      .select()
      .from(profileSources)
      .where(and(eq(profileSources.userId, userId), eq(profileSources.id, id)));
    return row;
  }

  async findSource(
    userId: string,
    kind: SourceKind,
    handle: string,
  ): Promise<SourceRow | undefined> {
    const [row] = await this.db
      .select()
      .from(profileSources)
      .where(
        and(
          eq(profileSources.userId, userId),
          eq(profileSources.kind, kind),
          eq(profileSources.handle, handle),
        ),
      );
    return row;
  }

  async insertSource(
    userId: string,
    kind: SourceKind,
    handle: string,
  ): Promise<SourceRow> {
    const [row] = await this.db
      .insert(profileSources)
      .values({ userId, kind, handle })
      .returning();
    return row;
  }

  async setStatus(
    id: number,
    status: SourceStatus,
    detail: {
      error?: string | null;
      warning?: string | null;
      synced?: boolean;
    } = {},
  ): Promise<void> {
    await this.db
      .update(profileSources)
      .set({
        status,
        error: detail.error ?? null,
        warning: detail.warning ?? null,
        ...(detail.synced ? { lastSyncedAt: new Date() } : {}),
      })
      .where(eq(profileSources.id, id));
  }

  /** Pending suggestions go with the source; decided ones stay as history. */
  async deleteSource(userId: string, id: number): Promise<void> {
    await this.db.transaction(async (tx) => {
      await tx
        .delete(profileSuggestions)
        .where(
          and(
            eq(profileSuggestions.userId, userId),
            eq(profileSuggestions.sourceId, id),
            eq(profileSuggestions.status, "pending"),
          ),
        );
      await tx
        .delete(profileSources)
        .where(
          and(eq(profileSources.userId, userId), eq(profileSources.id, id)),
        );
    });
  }

  async evidenceCounts(userId: string): Promise<Map<number, number>> {
    const rows = await this.db
      .select({ sourceId: profileEvidence.sourceId, total: count() })
      .from(profileEvidence)
      .where(eq(profileEvidence.userId, userId))
      .groupBy(profileEvidence.sourceId);
    return new Map(rows.map((row) => [row.sourceId, row.total]));
  }

  async pendingCounts(userId: string): Promise<Map<number, number>> {
    const rows = await this.db
      .select({ sourceId: profileSuggestions.sourceId, total: count() })
      .from(profileSuggestions)
      .where(
        and(
          eq(profileSuggestions.userId, userId),
          eq(profileSuggestions.status, "pending"),
        ),
      )
      .groupBy(profileSuggestions.sourceId);
    return new Map(
      rows
        .filter((row) => row.sourceId != null)
        .map((row) => [row.sourceId!, row.total]),
    );
  }

  // ---- evidence ----

  /**
   * Insert or update by (source, external id). Returns each item's row id,
   * and which items are new or have new text (those go to the LLM).
   */
  async upsertEvidence(
    userId: string,
    sourceId: number,
    drafts: EvidenceDraft[],
  ): Promise<{ ids: Map<string, string>; changed: Set<string> }> {
    const ids = new Map<string, string>();
    const changed = new Set<string>();
    if (drafts.length === 0) return { ids, changed };
    const existing = await this.db
      .select({
        id: profileEvidence.id,
        externalId: profileEvidence.externalId,
        body: profileEvidence.body,
      })
      .from(profileEvidence)
      .where(
        and(
          eq(profileEvidence.sourceId, sourceId),
          inArray(
            profileEvidence.externalId,
            drafts.map((draft) => draft.externalId),
          ),
        ),
      );
    const known = new Map(existing.map((row) => [row.externalId, row]));
    for (const draft of drafts) {
      const current = known.get(draft.externalId);
      if (current) {
        ids.set(draft.externalId, current.id);
        if (current.body !== draft.body) changed.add(current.id);
        await this.db
          .update(profileEvidence)
          .set({
            kind: draft.kind,
            title: draft.title,
            url: draft.url,
            body: draft.body,
            occurredAt: draft.occurredAt,
            data: draft.data,
            updatedAt: new Date(),
          })
          .where(eq(profileEvidence.id, current.id));
        continue;
      }
      const id = randomUUID();
      ids.set(draft.externalId, id);
      changed.add(id);
      await this.db.insert(profileEvidence).values({
        id,
        userId,
        sourceId,
        externalId: draft.externalId,
        kind: draft.kind,
        title: draft.title,
        url: draft.url,
        body: draft.body,
        occurredAt: draft.occurredAt,
        data: draft.data,
      });
    }
    return { ids, changed };
  }

  async evidenceByIds(userId: string, ids: string[]): Promise<EvidenceRow[]> {
    if (ids.length === 0) return [];
    return this.db
      .select()
      .from(profileEvidence)
      .where(
        and(
          eq(profileEvidence.userId, userId),
          inArray(profileEvidence.id, ids),
        ),
      );
  }

  async listEvidence(
    userId: string,
  ): Promise<Array<EvidenceRow & { sourceKind: string }>> {
    const rows = await this.db
      .select({ evidence: profileEvidence, sourceKind: profileSources.kind })
      .from(profileEvidence)
      .innerJoin(
        profileSources,
        eq(profileSources.id, profileEvidence.sourceId),
      )
      .where(eq(profileEvidence.userId, userId))
      .orderBy(
        desc(profileEvidence.occurredAt),
        desc(profileEvidence.createdAt),
      );
    return rows.map((row) => ({ ...row.evidence, sourceKind: row.sourceKind }));
  }

  // ---- suggestions ----

  async listSuggestions(
    userId: string,
    status?: SuggestionStatus,
  ): Promise<SuggestionRow[]> {
    return this.db
      .select()
      .from(profileSuggestions)
      .where(
        status
          ? and(
              eq(profileSuggestions.userId, userId),
              eq(profileSuggestions.status, status),
            )
          : eq(profileSuggestions.userId, userId),
      )
      .orderBy(profileSuggestions.createdAt, profileSuggestions.key);
  }

  async getSuggestion(
    userId: string,
    id: string,
  ): Promise<SuggestionRow | undefined> {
    const [row] = await this.db
      .select()
      .from(profileSuggestions)
      .where(
        and(
          eq(profileSuggestions.userId, userId),
          eq(profileSuggestions.id, id),
        ),
      );
    return row;
  }

  async suggestionByKey(
    userId: string,
    key: string,
  ): Promise<SuggestionRow | undefined> {
    const [row] = await this.db
      .select()
      .from(profileSuggestions)
      .where(
        and(
          eq(profileSuggestions.userId, userId),
          eq(profileSuggestions.key, key),
        ),
      );
    return row;
  }

  async suggestionsByKeys(
    userId: string,
    keys: string[],
  ): Promise<SuggestionRow[]> {
    if (keys.length === 0) return [];
    return this.db
      .select()
      .from(profileSuggestions)
      .where(
        and(
          eq(profileSuggestions.userId, userId),
          inArray(profileSuggestions.key, keys),
        ),
      );
  }

  async insertSuggestion(row: {
    userId: string;
    sourceId: number | null;
    type: SuggestionType;
    key: string;
    payload: Record<string, unknown>;
    evidenceIds: string[];
    origin: string;
  }): Promise<void> {
    await this.db
      .insert(profileSuggestions)
      .values({ id: randomUUID(), ...row })
      .onConflictDoNothing();
  }

  async setSuggestionEvidence(
    id: string,
    evidenceIds: string[],
  ): Promise<void> {
    await this.db
      .update(profileSuggestions)
      .set({ evidenceIds })
      .where(eq(profileSuggestions.id, id));
  }

  async decide(
    id: string,
    status: Exclude<SuggestionStatus, "pending">,
    detail: { nodeId?: string; payload?: Record<string, unknown> } = {},
  ): Promise<void> {
    await this.db
      .update(profileSuggestions)
      .set({
        status,
        decidedAt: new Date(),
        nodeId: detail.nodeId ?? null,
        ...(detail.payload ? { payload: detail.payload } : {}),
      })
      .where(eq(profileSuggestions.id, id));
  }

  async statusCounts(
    userId: string,
  ): Promise<Record<SuggestionStatus, number>> {
    const rows = await this.db
      .select({ status: profileSuggestions.status, total: count() })
      .from(profileSuggestions)
      .where(eq(profileSuggestions.userId, userId))
      .groupBy(profileSuggestions.status);
    const counts = { pending: 0, accepted: 0, rejected: 0 };
    for (const row of rows) counts[row.status as SuggestionStatus] = row.total;
    return counts;
  }

  /** Accepted suggestions and their evidence: provenance for graph nodes. */
  async acceptedWithEvidence(userId: string): Promise<SuggestionRow[]> {
    return this.db
      .select()
      .from(profileSuggestions)
      .where(
        and(
          eq(profileSuggestions.userId, userId),
          eq(profileSuggestions.status, "accepted"),
          sql`jsonb_array_length(${profileSuggestions.evidenceIds}) > 0`,
        ),
      );
  }
}

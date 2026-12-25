import { afterAll, beforeAll, describe, expect, it } from "bun:test";

import {
  USER_A,
  USER_B,
  firstMessage,
  get,
  json,
  makeApp,
  resetDb,
  send,
} from "./helpers";

let base: string;
let baseB: string;
let closers: Array<() => Promise<void>> = [];
let idle: () => Promise<void>;
let setLlm: (
  answer: ((prompt: string) => Record<string, unknown>) | null,
) => void;

const GITHUB: Record<string, unknown> = {
  "/users/dev": {
    login: "dev",
    name: "Dev",
    bio: null,
    blog: "",
    location: "Berlin",
    html_url: "https://github.com/dev",
    public_repos: 1,
    followers: 3,
    created_at: "2019-01-01T00:00:00Z",
  },
  "/users/dev/repos?per_page=100&type=owner&sort=pushed": [
    {
      name: "fastq",
      full_name: "dev/fastq",
      html_url: "https://github.com/dev/fastq",
      description: "A fast job queue for Postgres",
      fork: false,
      archived: false,
      stargazers_count: 42,
      forks_count: 1,
      language: "Go",
      topics: [],
      homepage: null,
      created_at: "2023-01-01T00:00:00Z",
      pushed_at: "2024-01-01T00:00:00Z",
    },
  ],
  "/repos/dev/fastq/languages": { Go: 100 },
};

async function stubFetch(url: string) {
  if (url.startsWith("https://api.github.com")) {
    const path = url.slice("https://api.github.com".length);
    if (path.endsWith("/readme")) return new Response("", { status: 404 });
    const body = GITHUB[path];
    return body === undefined
      ? new Response("", { status: 404 })
      : Response.json(body);
  }
  return new Response("", { status: 404 });
}

beforeAll(async () => {
  await resetDb();
  const a = await makeApp(USER_A);
  const b = await makeApp(USER_B);
  base = a.base;
  baseB = b.base;
  closers = [a.close, b.close];

  const { SourcesService } = await import("../src/sources/sources.service");
  const { LlmProviderChainService } =
    await import("../src/llm/provider-chain.service");
  for (const app of [a.app, b.app]) {
    app.get(SourcesService).fetcher = stubFetch;
  }
  // One fake LLM, switched per test; null means no provider is configured.
  let answer: ((prompt: string) => Record<string, unknown>) | null = null;
  setLlm = (next) => {
    answer = next;
  };
  const chain = a.app.get(LlmProviderChainService);
  const original = chain.resolveList.bind(chain);
  chain.resolveList = (choice, ...rest) =>
    answer
      ? {
          providers: [
            {
              name: "fake",
              completeJson: async (prompt: string) => answer!(prompt),
            },
          ],
          requested: String(choice),
        }
      : { ...original("deterministic", ...rest), requested: String(choice) };

  const service = a.app.get(SourcesService);
  idle = () => service.idle();
});

afterAll(async () => {
  for (const close of closers) await close();
});

async function suggestions(status = "pending", at = base) {
  return (
    await json(await get(`${at}/api/sources/suggestions?status=${status}`))
  ).suggestions as Array<Record<string, any>>;
}

describe("sources", () => {
  let githubId: number;

  it("adds a GitHub account and syncs it in the background", async () => {
    const created = await send(`${base}/api/sources`, "POST", {
      kind: "github",
      handle: "https://github.com/Dev",
    });
    expect(created.status).toBe(201);
    const body = await json(created);
    githubId = body.id;
    expect(body.handle).toBe("dev");
    expect(body.url).toBe("https://github.com/dev");
    await idle();

    const { sources } = await json(await get(`${base}/api/sources`));
    expect(sources).toHaveLength(1);
    expect(sources[0]).toMatchObject({
      status: "ok",
      evidence_count: 2,
      fetchable: true,
    });
    // No AI provider and no prose long enough: no warning needed beyond that.
    expect(sources[0].pending_count).toBeGreaterThan(0);
  });

  it("refuses the same account twice and bad input", async () => {
    const again = await send(`${base}/api/sources`, "POST", {
      kind: "github",
      handle: "dev",
    });
    expect(again.status).toBe(409);
    const bad = await send(`${base}/api/sources`, "POST", {
      kind: "github",
      handle: "two words",
    });
    expect(bad.status).toBe(400);
    const linkedin = await send(`${base}/api/sources`, "POST", {
      kind: "linkedin",
      handle: "x",
    });
    expect(linkedin.status).toBe(400);
    expect(firstMessage(await json(linkedin))).toContain("data export");
  });

  it("lists suggestions with their evidence", async () => {
    const pending = await suggestions();
    const types = pending.map((row) => row.type);
    expect(types).toEqual(
      expect.arrayContaining(["project", "skill", "achievement", "contact"]),
    );
    // Parents and skills come first, so they can be accepted before achievements.
    expect(types.indexOf("project")).toBeLessThan(types.indexOf("achievement"));
    const achievement = pending.find((row) => row.type === "achievement")!;
    expect(achievement.payload.text).toBe(
      "Built fastq: A fast job queue for Postgres",
    );
    expect(achievement.payload.metrics).toEqual(["42 GitHub stars"]);
    expect(achievement.evidence[0]).toMatchObject({
      title: "dev/fastq",
      url: "https://github.com/dev/fastq",
    });
    expect(achievement.source).toMatchObject({ kind: "github", handle: "dev" });
  });

  it("accepting an achievement brings its project and skills into the graph", async () => {
    const achievement = (await suggestions()).find(
      (row) => row.type === "achievement",
    )!;
    const accepted = await send(
      `${base}/api/sources/suggestions/${achievement.id}/accept`,
      "POST",
      { edit: { text: "Built fastq, a job queue for Postgres" } },
    );
    expect(accepted.status).toBe(200);
    const result = await json(accepted);
    expect(result.status).toBe("accepted");

    const node = await json(
      await get(`${base}/api/graph/achievements/${result.node_id}`),
    );
    expect(node.text).toBe("Built fastq, a job queue for Postgres");
    expect(node.metrics).toEqual(["42 GitHub stars"]);
    expect(node.parent_id).toBe("project_fastq");
    expect(node.skills).toEqual(["skill_go"]);

    const left = (await suggestions()).map((row) => row.type);
    expect(left).not.toContain("project");
    expect(left).not.toContain("skill");

    const again = await send(
      `${base}/api/sources/suggestions/${achievement.id}/accept`,
      "POST",
      {},
    );
    expect(again.status).toBe(409);
  });

  it("rejects, and a re-sync doesn't bring decided suggestions back", async () => {
    const contact = (await suggestions()).find(
      (row) => row.payload.field === "location",
    )!;
    const rejected = await send(
      `${base}/api/sources/suggestions/${contact.id}/reject`,
      "POST",
    );
    expect(rejected.status).toBe(200);

    expect(
      (await send(`${base}/api/sources/${githubId}/sync`, "POST")).status,
    ).toBe(202);
    await idle();
    const keys = (await suggestions()).map(
      (row) => row.payload.field ?? row.type,
    );
    expect(keys).not.toContain("location");
    expect(keys).not.toContain("achievement");
    const counts = (await json(await get(`${base}/api/sources/suggestions`)))
      .counts;
    expect(counts.rejected).toBe(1);
  });

  it("accepts and rejects in bulk", async () => {
    const pending = await suggestions();
    const response = await send(
      `${base}/api/sources/suggestions/decide`,
      "POST",
      {
        ids: pending.map((row) => row.id),
        decision: "accept",
      },
    );
    expect(response.status).toBe(200);
    const { results } = await json(response);
    expect(
      results.every((row: { status: string }) => row.status === "accepted"),
    ).toBe(true);
    const contact = await json(await get(`${base}/api/graph/contact`));
    expect(contact.github).toBe("https://github.com/dev");
  });

  it("keeps each user's sources apart", async () => {
    expect((await json(await get(`${baseB}/api/sources`))).sources).toEqual([]);
    expect(
      (await send(`${baseB}/api/sources/${githubId}/sync`, "POST")).status,
    ).toBe(404);
    expect(await suggestions("pending", baseB)).toEqual([]);
  });
});

describe("linkedin", () => {
  it("imports the export's CSVs", async () => {
    const response = await send(`${base}/api/sources/linkedin`, "POST", {
      files: [
        {
          name: "Positions.csv",
          text: 'Company Name,Title,Description,Location,Started On,Finished On\nAcme,Engineer,"Cut build times by 30% with Bazel",,Jan 2022,\n',
        },
        { name: "Skills.csv", text: "Name\nBazel\nGo\n" },
      ],
    });
    expect(response.status).toBe(201);
    await idle();
    const pending = await suggestions();
    const names = pending.map((row) => row.payload.name ?? row.payload.text);
    expect(names).toContain("Acme");
    expect(names).toContain("Bazel");
    expect(names).toContain("Cut build times by 30% with Bazel");
    // Go is already in the graph from GitHub, so it isn't suggested again.
    expect(names).not.toContain("Go");
  });

  it("rejects files it doesn't read", async () => {
    const response = await send(`${base}/api/sources/linkedin`, "POST", {
      files: [{ name: "messages.csv", text: "private" }],
    });
    expect(response.status).toBe(400);
  });
});

describe("pasted posts with an AI provider", () => {
  it("keeps only what the posts support", async () => {
    setLlm((prompt) => {
      const id = prompt.match(/\[([0-9a-f-]{36})\]/)![1];
      return {
        skills: [
          { name: "Rust", evidence: [id] },
          { name: "Haskell", evidence: [id] },
        ],
        achievements: [],
        soft_skills: [
          {
            name: "Builds in public",
            detail: "Posts progress on a Rust rewrite",
            evidence: [id],
          },
        ],
      };
    });
    const source = await json(
      await send(`${base}/api/sources`, "POST", { kind: "x", handle: "@Dev" }),
    );
    expect(source.handle).toBe("dev");
    const pasted = await send(
      `${base}/api/sources/${source.id}/paste`,
      "POST",
      {
        items: [
          {
            text: "Day 30 of rewriting our queue in Rust. Throughput is up and the code is smaller.",
          },
        ],
      },
    );
    expect(pasted.status).toBe(202);
    await idle();
    const pending = await suggestions();
    const fromX = pending.filter((row) => row.source?.kind === "x");
    expect(fromX.map((row) => row.payload.name).sort()).toEqual([
      "Builds in public",
      "Rust",
    ]);
    expect(fromX.every((row) => row.origin === "fake")).toBe(true);
    setLlm(null);
  });

  it("warns when no provider can read prose", async () => {
    const source = await json(
      await send(`${base}/api/sources`, "POST", {
        kind: "note",
        handle: "Talk notes",
      }),
    );
    await send(`${base}/api/sources/${source.id}/paste`, "POST", {
      items: [
        {
          text: "Gave a talk on database migrations at a local meetup for platform engineers.",
        },
      ],
    });
    await idle();
    const listed = (await json(await get(`${base}/api/sources`))).sources.find(
      (row: { id: number }) => row.id === source.id,
    );
    expect(listed.status).toBe("ok");
    expect(listed.warning).toContain("No AI provider");
  });

  it("removing a source drops its pending suggestions", async () => {
    const { sources } = await json(await get(`${base}/api/sources`));
    const x = sources.find((row: { kind: string }) => row.kind === "x");
    expect((await send(`${base}/api/sources/${x.id}`, "DELETE")).status).toBe(
      200,
    );
    const pending = await suggestions();
    expect(pending.some((row) => row.source?.kind === "x")).toBe(false);
  });
});

describe("profile", () => {
  it("shows skills with the evidence behind them", async () => {
    const profile = await json(await get(`${base}/api/profile`));
    expect(profile.name).toBe("User A");
    expect(profile.stats.sources).toBeGreaterThanOrEqual(2);
    const go = profile.skills.find(
      (row: { name: string }) => row.name === "Go",
    );
    expect(go).toMatchObject({ achievements: 1, sources: ["github"] });
    expect(go.evidence_count).toBeGreaterThan(0);
    expect(profile.projects[0].achievements[0].skills).toEqual(["Go"]);
    expect(profile.contact.email).toBe("a@example.com");
  });

  it("generates a headline and summary without an AI provider", async () => {
    const response = await send(`${base}/api/profile/insights`, "POST");
    expect(response.status).toBe(200);
    const profile = await json(response);
    expect(profile.generated_by).toBe("deterministic");
    expect(profile.headline).toContain("Go");
    expect(profile.summary).toContain("fastq");
  });

  it("uses grounded AI insights when a provider answers", async () => {
    setLlm(() => ({
      headline: "Go engineer building developer tools",
      summary: "Builds fastq, a job queue with 42 GitHub stars.",
      traits: [],
    }));
    const profile = await json(
      await send(`${base}/api/profile/insights`, "POST"),
    );
    expect(profile.generated_by).toBe("fake");
    expect(profile.summary).toContain("42 GitHub stars");

    setLlm(() => ({
      headline: "Go engineer",
      summary: "Leads a team of 40.",
      traits: [],
    }));
    const fallback = await json(
      await send(`${base}/api/profile/insights`, "POST"),
    );
    expect(fallback.generated_by).toBe("deterministic");
    expect(fallback.warnings[0]).toContain("doesn't have");
    setLlm(null);
  });

  it("publishes at a handle, without private details", async () => {
    expect((await get(`${base}/api/public/profiles/dev-a`)).status).toBe(404);
    const noHandle = await send(`${base}/api/profile/card`, "PUT", {
      is_public: true,
    });
    expect(noHandle.status).toBe(400);

    const saved = await send(`${base}/api/profile/card`, "PUT", {
      handle: "dev-a",
      is_public: true,
      headline: "Builds queues",
    });
    expect(saved.status).toBe(200);
    expect((await json(saved)).handle).toBe("dev-a");

    const visitor = await json(await get(`${baseB}/api/public/profiles/dev-a`));
    expect(visitor.headline).toBe("Builds queues");
    expect(visitor.contact.email).toBeUndefined();
    expect(visitor.stats.pending).toBeUndefined();
    // LinkedIn and note items stay private.
    expect(
      visitor.recent_evidence.some((row: { source: string }) =>
        ["linkedin", "note"].includes(row.source),
      ),
    ).toBe(false);

    const taken = await send(`${baseB}/api/profile/card`, "PUT", {
      handle: "dev-a",
    });
    expect(taken.status).toBe(409);
    const reserved = await send(`${baseB}/api/profile/card`, "PUT", {
      handle: "admin",
    });
    expect(reserved.status).toBe(400);

    await send(`${base}/api/profile/card`, "PUT", { is_public: false });
    expect((await get(`${baseB}/api/public/profiles/dev-a`)).status).toBe(404);
  });
});

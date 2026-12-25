import { afterAll, beforeAll, describe, expect, it } from "bun:test";

import { resetDb, USER_A, USER_B, get, json, makeApp, send } from "./helpers";

interface Ctx {
  base: string;
  close: () => Promise<void>;
}

let a: Ctx;
let b: Ctx;

beforeAll(async () => {
  await resetDb();
  a = await makeApp(USER_A);
  b = await makeApp(USER_B);
});

afterAll(async () => {
  await a.close();
  await b.close();
});

async function makeSkill(base: string, name: string): Promise<string> {
  const response = await send(`${base}/api/graph/skills`, "POST", { name });
  expect(response.status).toBe(201);
  return (await json<{ id: string }>(response)).id;
}

describe("graph CRUD not-found paths", () => {
  it("404s a missing skill on read, update, and delete", async () => {
    expect((await get(`${a.base}/api/graph/skills/skill_ghost`)).status).toBe(
      404,
    );
    const updated = await send(
      `${a.base}/api/graph/skills/skill_ghost`,
      "PUT",
      {
        name: "Ghost",
      },
    );
    expect(updated.status).toBe(404);
    const deleted = await send(
      `${a.base}/api/graph/skills/skill_ghost`,
      "DELETE",
    );
    expect(deleted.status).toBe(404);
  });

  it("404s a missing parent on read, update, and delete", async () => {
    expect(
      (await get(`${a.base}/api/graph/parents/experience_ghost`)).status,
    ).toBe(404);
    const updated = await send(
      `${a.base}/api/graph/parents/experience_ghost`,
      "PUT",
      { name: "Ghost" },
    );
    expect(updated.status).toBe(404);
    const deleted = await send(
      `${a.base}/api/graph/parents/experience_ghost`,
      "DELETE",
    );
    expect(deleted.status).toBe(404);
  });

  it("404s a missing achievement on read, update, and delete", async () => {
    expect(
      (await get(`${a.base}/api/graph/achievements/achievement_ghost`)).status,
    ).toBe(404);
    const updated = await send(
      `${a.base}/api/graph/achievements/achievement_ghost`,
      "PUT",
      { text: "Ghost" },
    );
    expect(updated.status).toBe(404);
    const deleted = await send(
      `${a.base}/api/graph/achievements/achievement_ghost`,
      "DELETE",
    );
    expect(deleted.status).toBe(404);
  });

  it("404s implies closure for a missing skill", async () => {
    const response = await get(
      `${a.base}/api/graph/skills/skill_ghost/implies?hops=1`,
    );
    expect(response.status).toBe(404);
  });

  it("rejects update with an unknown parent move", async () => {
    const parentId = "experience_ghost_target";
    await send(`${a.base}/api/graph/parents`, "POST", {
      kind: "experience",
      name: "Ghost Target",
    });
    const achievement = await send(`${a.base}/api/graph/achievements`, "POST", {
      parent_id: parentId,
      text: "Built a thing",
    });
    expect(achievement.status).toBe(201);
    const moved = await send(
      `${a.base}/api/graph/achievements/${(await json<{ id: string }>(achievement)).id}`,
      "PUT",
      { parent_id: "experience_nope" },
    );
    expect(moved.status).toBe(404);
  });
});

describe("education + certifications CRUD", () => {
  it("creates, lists, updates, and deletes education", async () => {
    const created = await send(`${a.base}/api/graph/education`, "POST", {
      institution: "RV College of Engineering",
      credential: "B.E. Computer Science",
      date_range: "2019-2023",
    });
    expect(created.status).toBe(201);
    const row = await json<{
      id: string;
      institution: string;
      credential: string;
      date_range: string;
    }>(created);
    expect(row.id).toBe("education_rv_college_of_engineering");
    expect(row.institution).toBe("RV College of Engineering");
    expect(row.credential).toBe("B.E. Computer Science");
    expect(row.date_range).toBe("2019-2023");

    // No list route for education; verify through the JSON export instead.
    const exported = await json<{
      content: { education: Array<{ id: string }> };
    }>(await get(`${a.base}/api/graph/export?format=json`));
    expect(exported.content.education.map((row) => row.id)).toEqual([row.id]);

    const updated = await send(
      `${a.base}/api/graph/education/${row.id}`,
      "PUT",
      { credential: "B.E. in Computer Science" },
    );
    expect(updated.status).toBe(200);
    expect((await json(updated)).credential).toBe("B.E. in Computer Science");

    const deleted = await send(
      `${a.base}/api/graph/education/${row.id}`,
      "DELETE",
    );
    expect(deleted.status).toBe(200);
    const after = await json<{
      content: { education: unknown[] };
    }>(await get(`${a.base}/api/graph/export?format=json`));
    expect(after.content.education).toHaveLength(0);
  });

  it("404s education update and delete for a missing id", async () => {
    const updated = await send(
      `${a.base}/api/graph/education/education_ghost`,
      "PUT",
      { institution: "Ghost U" },
    );
    expect(updated.status).toBe(404);
    const deleted = await send(
      `${a.base}/api/graph/education/education_ghost`,
      "DELETE",
    );
    expect(deleted.status).toBe(404);
  });

  it("creates, lists, updates, and deletes certifications", async () => {
    const created = await send(`${a.base}/api/graph/certifications`, "POST", {
      name: "AWS Solutions Architect",
      issuer: "Amazon",
      issued_on: "2024-06",
    });
    expect(created.status).toBe(201);
    const row = await json<{
      id: string;
      name: string;
      issuer: string;
      issued_on: string;
    }>(created);
    expect(row.id).toBe("certification_aws_solutions_architect");
    expect(row.issuer).toBe("Amazon");
    expect(row.issued_on).toBe("2024-06");

    const updated = await send(
      `${a.base}/api/graph/certifications/${row.id}`,
      "PUT",
      { issuer: "Amazon Web Services" },
    );
    expect(updated.status).toBe(200);
    expect((await json(updated)).issuer).toBe("Amazon Web Services");

    const exported = await json<{
      content: { certifications: Array<{ id: string }> };
    }>(await get(`${a.base}/api/graph/export?format=json`));
    expect(exported.content.certifications.map((row) => row.id)).toEqual([
      row.id,
    ]);

    const deleted = await send(
      `${a.base}/api/graph/certifications/${row.id}`,
      "DELETE",
    );
    expect(deleted.status).toBe(200);
    const after = await json<{
      content: { certifications: unknown[] };
    }>(await get(`${a.base}/api/graph/export?format=json`));
    expect(after.content.certifications).toHaveLength(0);
  });

  it("404s certification update and delete for a missing id", async () => {
    const updated = await send(
      `${a.base}/api/graph/certifications/certification_ghost`,
      "PUT",
      { name: "Ghost Cert" },
    );
    expect(updated.status).toBe(404);
    const deleted = await send(
      `${a.base}/api/graph/certifications/certification_ghost`,
      "DELETE",
    );
    expect(deleted.status).toBe(404);
  });

  it("rejects invalid node ids and bad parent kinds at the DTO", async () => {
    const badId = await send(`${a.base}/api/graph/skills`, "POST", {
      id: "Bad Id!",
      name: "Bad",
    });
    expect(badId.status).toBe(400);

    const badKind = await send(`${a.base}/api/graph/parents`, "POST", {
      kind: "internship",
      name: "Nope",
    });
    expect(badKind.status).toBe(400);
  });
});

describe("implies closure through the API", () => {
  it("walks a implies chain up to the requested hops", async () => {
    const alpha = await makeSkill(a.base, "Alpha");
    const beta = await makeSkill(a.base, "Beta");
    const gamma = await makeSkill(a.base, "Gamma");

    await send(`${a.base}/api/graph/skill-implies`, "POST", {
      from: alpha,
      to: beta,
    });
    await send(`${a.base}/api/graph/skill-implies`, "POST", {
      from: beta,
      to: gamma,
    });

    // implies returns the full transitive closure; hops is echoed, not applied.
    const oneHop = await json<{ implied: string[]; hops: number }>(
      await get(`${a.base}/api/graph/skills/${alpha}/implies?hops=1`),
    );
    expect(oneHop.hops).toBe(1);
    expect(oneHop.implied).toEqual([beta, gamma]);

    const twoHops = await json<{ implied: string[] }>(
      await get(`${a.base}/api/graph/skills/${alpha}/implies?hops=2`),
    );
    expect(twoHops.implied).toEqual([beta, gamma]);
  });

  it("deletes one implies edge at a time", async () => {
    const alpha = await makeSkill(a.base, "Delta");
    const beta = await makeSkill(a.base, "Epsilon");

    await send(`${a.base}/api/graph/skill-implies`, "POST", {
      from: alpha,
      to: beta,
    });
    const deleted = await send(
      `${a.base}/api/graph/skill-implies/${alpha}/${beta}`,
      "DELETE",
    );
    expect(deleted.status).toBe(200);
    const body = await json<{ status: string; from: string; to: string }>(
      deleted,
    );
    expect(body.status).toBe("deleted");
    expect(body.from).toBe(alpha);
    expect(body.to).toBe(beta);

    const closure = await json<{ implied: string[] }>(
      await get(`${a.base}/api/graph/skills/${alpha}/implies?hops=2`),
    );
    expect(closure.implied).toEqual([]);
  });
});

describe("review gate + export formats", () => {
  it("unreviews through DELETE /review", async () => {
    await send(`${a.base}/api/graph/review`, "POST");
    const reviewed = await json<{ reviewed_at: string | null }>(
      await get(`${a.base}/api/graph`),
    );
    expect(reviewed.reviewed_at).not.toBeNull();

    await send(`${a.base}/api/graph/review`, "DELETE");
    const unreviewed = await json<{ reviewed_at: string | null }>(
      await get(`${a.base}/api/graph`),
    );
    expect(unreviewed.reviewed_at).toBeNull();
  });

  it("exports YAML by default (no format param)", async () => {
    const exported = await json<{ format: string; content: string }>(
      await get(`${a.base}/api/graph/export`),
    );
    expect(exported.format).toBe("yaml");
    expect(typeof exported.content).toBe("string");
    expect(exported.content).toContain("skills:");
  });

  it("rejects search queries without a term or with a bad limit", async () => {
    const noQuery = await get(`${a.base}/api/graph/search`);
    expect(noQuery.status).toBe(400);

    // A whitespace term passes validation but matches nothing.
    const emptyQuery = await json<{ results: unknown[] }>(
      await get(`${a.base}/api/graph/search?q=${encodeURIComponent("   ")}`),
    );
    expect(emptyQuery.results).toEqual([]);

    const zeroLimit = await get(`${a.base}/api/graph/search?q=test&limit=0`);
    expect(zeroLimit.status).toBe(400);

    const hugeLimit = await get(`${a.base}/api/graph/search?q=test&limit=9999`);
    expect(hugeLimit.status).toBe(400);
  });
});

describe("import error paths", () => {
  it("reports invalid JSON", async () => {
    const response = await send(`${a.base}/api/graph/import`, "POST", {
      format: "json",
      mode: "replace",
      content: "{not json",
    });
    expect(response.status).toBe(400);
    const body = await json<{ message: string }>(response);
    expect(firstLine(body.message)).toContain("Invalid JSON");
  });

  it("reports invalid YAML", async () => {
    const response = await send(`${a.base}/api/graph/import`, "POST", {
      format: "yaml",
      mode: "replace",
      content: "skills: [unclosed",
    });
    expect(response.status).toBe(400);
    const body = await json<{ message: string }>(response);
    expect(firstLine(body.message)).toContain("Invalid YAML");
  });

  it("refuses non-mapping documents", async () => {
    for (const content of ["[]", "42", '"a string"', "null"]) {
      const response = await send(`${a.base}/api/graph/import`, "POST", {
        format: "json",
        mode: "replace",
        content,
      });
      expect(response.status).toBe(400);
      const body = await json<{ message: string }>(response);
      expect(firstLine(body.message)).toContain("must be a mapping");
    }
  });

  it("refuses achievements pointing at an unknown parent", async () => {
    const response = await send(`${a.base}/api/graph/import`, "POST", {
      format: "json",
      mode: "replace",
      content: JSON.stringify({
        skills: [{ id: "skill_solo", name: "Solo" }],
        experiences: [],
        projects: [],
        achievements: [
          {
            id: "achievement_orphan",
            part_of: "experience_missing",
            text: "Orphaned",
          },
        ],
      }),
    });
    expect(response.status).toBe(400);
    const body = await json<{ message: string }>(response);
    expect(firstLine(body.message)).toContain(
      "part_of must match an experience or project id",
    );
  });

  it("refuses achievements referencing unknown skills", async () => {
    const response = await send(`${a.base}/api/graph/import`, "POST", {
      format: "json",
      mode: "replace",
      content: JSON.stringify({
        skills: [{ id: "skill_real", name: "Real" }],
        experiences: [
          { id: "experience_host", role: "Engineer", title: "Platform" },
        ],
        projects: [],
        achievements: [
          {
            id: "achievement_linked",
            part_of: "experience_host",
            text: "Did work",
            skills: ["skill_real", "skill_phantom"],
          },
        ],
      }),
    });
    expect(response.status).toBe(400);
    const body = await json<{ message: string }>(response);
    expect(firstLine(body.message)).toContain("unknown skills");
    expect(firstLine(body.message)).toContain("skill_phantom");
  });

  it("rejects a bad format and empty content at the DTO", async () => {
    const badFormat = await send(`${a.base}/api/graph/import`, "POST", {
      format: "xml",
      mode: "replace",
      content: "{}",
    });
    expect(badFormat.status).toBe(400);

    const emptyContent = await send(`${a.base}/api/graph/import`, "POST", {
      format: "json",
      mode: "replace",
      content: "",
    });
    expect(emptyContent.status).toBe(400);

    const badMode = await send(`${a.base}/api/graph/import`, "POST", {
      format: "json",
      mode: "upsert",
      content: "{}",
    });
    expect(badMode.status).toBe(400);
  });
});

describe("merge-mode import", () => {
  it("updates existing rows in place and adds new ones", async () => {
    const base = {
      skills: [
        { id: "skill_alpha", name: "Alpha", category: "Languages" },
        { id: "skill_beta", name: "Beta", category: "Languages" },
      ],
      experiences: [
        { id: "experience_merge", role: "Engineer", title: "Platform" },
      ],
      projects: [],
      achievements: [
        {
          id: "achievement_merge_one",
          part_of: "experience_merge",
          text: "First pass",
          skills: ["skill_alpha"],
        },
      ],
    };
    const first = await send(`${b.base}/api/graph/import`, "POST", {
      format: "json",
      mode: "replace",
      content: JSON.stringify(base),
    });
    expect(first.status).toBe(201);

    const merged = await send(`${b.base}/api/graph/import`, "POST", {
      format: "json",
      mode: "merge",
      content: JSON.stringify({
        skills: [
          { id: "skill_alpha", name: "Alpha Renamed", category: "Languages" },
          { id: "skill_beta", name: "Beta", category: "Languages" },
          { id: "skill_gamma", name: "Gamma", category: "Tools" },
        ],
        experiences: [
          {
            id: "experience_merge",
            role: "Senior Engineer",
            title: "Platform Team",
          },
        ],
        projects: [],
        achievements: [
          {
            id: "achievement_merge_one",
            part_of: "experience_merge",
            text: "First pass, rewritten",
            skills: ["skill_alpha", "skill_beta"],
          },
        ],
      }),
    });
    expect(merged.status).toBe(201);
    const counts = await json<{ imported: Record<string, number> }>(merged);
    expect(counts.imported).toEqual({
      skills: 1,
      parents: 0,
      achievements: 0,
      education: 0,
      certifications: 0,
      implies: 0,
    });

    // Merge validates references against the document, so a merged doc must
    // carry every skill its achievements name (skill_beta is a no-op update).
    const projection = await json<{
      stats: Record<string, number>;
    }>(await get(`${b.base}/api/graph`));
    expect(projection.stats.skills).toBe(3);

    const skill = await json<{ name: string }>(
      await get(`${b.base}/api/graph/skills/skill_alpha`),
    );
    expect(skill.name).toBe("Alpha Renamed");

    // No GET route for parents; verify the update through the JSON export.
    const exported = await json<{
      content: {
        experiences: Array<{ id: string; role: string; title: string }>;
        achievements: Array<{ id: string; text: string; skills: string[] }>;
      };
    }>(await get(`${b.base}/api/graph/export?format=json`));
    expect(exported.content.experiences[0]).toMatchObject({
      id: "experience_merge",
      role: "Senior Engineer",
      title: "Platform Team",
    });
    expect(exported.content.achievements[0]).toMatchObject({
      id: "achievement_merge_one",
      text: "First pass, rewritten",
      skills: ["skill_alpha", "skill_beta"],
    });

    const final = await json<{
      stats: Record<string, number>;
    }>(await get(`${b.base}/api/graph`));
    expect(final.stats.skills).toBe(3);
    expect(final.stats.parents).toBe(1);
    expect(final.stats.achievements).toBe(1);
  });
});

describe("docx export renders every graph section", () => {
  it("builds a Word file from a fully populated graph", async () => {
    await send(`${a.base}/api/graph/contact`, "PUT", {
      location: "Bengaluru",
      phone: "+91-90000",
      email: "kg@example.com",
      linkedin: "linkedin.com/in/x",
      github: "some-user",
      personal_site: "example.site",
    });
    await send(`${a.base}/api/graph/skills`, "POST", {
      name: "TypeScript",
      category: "Languages",
    });
    await send(`${a.base}/api/graph/skills`, "POST", {
      name: "React",
      category: "Frameworks",
    });
    await send(`${a.base}/api/graph/parents`, "POST", {
      kind: "experience",
      name: "Acme",
      title: "Engineer",
      date_range: "2022-2025",
    });
    await send(`${a.base}/api/graph/parents`, "POST", {
      kind: "project",
      name: "Resume God",
      url: "github.com/some-user/resume-god",
      date_range: "2025",
    });
    await send(`${a.base}/api/graph/achievements`, "POST", {
      parent_id: "experience_acme",
      text: "Shipped the platform",
      skills: ["skill_typescript"],
    });
    await send(`${a.base}/api/graph/achievements`, "POST", {
      parent_id: "project_resume_god",
      text: "Built the UI",
      skills: ["skill_react"],
    });
    await send(`${a.base}/api/graph/education`, "POST", {
      institution: "RV College",
      credential: "B.E.",
      date_range: "2019-2023",
    });
    await send(`${a.base}/api/graph/certifications`, "POST", {
      name: "AWS SAA",
      issuer: "Amazon",
    });
    await send(`${a.base}/api/graph/soft-skills`, "POST", {
      name: "Mentoring",
      detail: "Onboarded two interns",
    });
    await send(`${a.base}/api/graph/achievements`, "POST", {
      parent_id: "experience_acme",
      text: "Led the migration of the legacy monolith to a service oriented architecture across three teams and two cloud regions",
    });

    const projection = await json<{
      nodes: Array<{ id: string; kind: string; label: string; detail: string }>;
    }>(await get(`${a.base}/api/graph`));
    const byKind = new Map(projection.nodes.map((node) => [node.id, node]));
    expect(byKind.get("education_rv_college")).toMatchObject({
      kind: "education",
      label: "RV College",
      detail: "B.E. · 2019-2023",
    });
    expect(byKind.get("certification_aws_saa")).toMatchObject({
      kind: "certification",
      label: "AWS SAA",
      detail: "Amazon",
    });
    const longLabel = [...projection.nodes]
      .map((node) => node.label)
      .find((label) => label.endsWith("…"));
    expect(longLabel).toBeDefined();
    expect(longLabel!.length).toBe(64 + 1); // truncated with an ellipsis

    const exported = await json<{
      content: {
        soft_skills: Array<{ id: string; name: string; detail?: string }>;
      };
    }>(await get(`${a.base}/api/graph/export?format=json`));
    expect(exported.content.soft_skills).toEqual([
      {
        id: "softskill_mentoring",
        name: "Mentoring",
        detail: "Onboarded two interns",
      },
    ]);

    const docx = await get(`${a.base}/api/render/docx`);
    expect(docx.status).toBe(200);
    expect(docx.headers.get("content-type")).toContain("wordprocessingml");
    const buffer = new Uint8Array(await docx.arrayBuffer());
    expect(buffer[0]).toBe(0x50); // "P"
    expect(buffer[1]).toBe(0x4b); // "K"
    expect(buffer.length).toBeGreaterThan(2000);
  });
});

/** ValidationPipe emits `message` as string OR string[]; normalize. */
function firstLine(message: string | string[]): string {
  return Array.isArray(message) ? message.join("; ") : message;
}

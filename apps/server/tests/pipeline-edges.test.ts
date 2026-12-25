import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "bun:test";

import {
  parseJobDescription,
  responsibilities,
  seniority,
  type Profile,
} from "../src/pipeline/jd-parser";
import {
  buildTailoringPlan,
  expandSkills,
  refreshCoverage,
} from "../src/pipeline/tailor";
import { rewritePlan, validateRewrite } from "../src/pipeline/rewrite";
import {
  buildResumeData,
  defaultSummary,
  selectedSkillRows,
  validateResumeData,
} from "../src/pipeline/resume-data";

const FIXTURES = join(import.meta.dir, "fixtures");
const profile = JSON.parse(
  readFileSync(join(FIXTURES, "profile-skills.json"), "utf8"),
) as Profile;

describe("seniority extraction", () => {
  it("reports a range when junior and senior both appear", () => {
    expect(
      seniority(
        "We hire junior developers who pair with senior engineers.",
        "Software Developer",
      ),
    ).toBe("junior to senior");
  });

  it("reports entry-level to senior", () => {
    expect(
      seniority(
        "An entry-level role with mentoring from senior staff.",
        "Software Developer",
      ),
    ).toBe("entry-level to senior");
  });

  it("joins multiple independent levels with slashes", () => {
    expect(seniority("Principal or staff engineers apply.", "Engineer")).toBe(
      "principal / staff",
    );
  });

  it("says not specified when nothing matches", () => {
    expect(seniority("Come build things with us.", "Engineer")).toBe(
      "not specified",
    );
  });
});

describe("responsibilities extraction", () => {
  it("stops at other headings and skips subheadings", () => {
    const jd = [
      "About us",
      "We build things.",
      "",
      "Key Responsibilities",
      "- Design and implement scalable backend services for the platform",
      "",
      "Tech Stack",
      "Our stack is TypeScript and Postgres running on AWS",
      "go",
      "- Never captured because the section deactivated",
      "",
      "Requirements",
      "- This line must never be captured",
    ].join("\n");

    const rows = responsibilities(jd);
    expect(rows).toEqual([
      "- Design and implement scalable backend services for the platform"
        .replace(/^[-•* ]+/, "")
        .trim(),
      "Our stack is TypeScript and Postgres running on AWS",
    ]);
  });

  it("deduplicates repeated lines and caps the list", () => {
    const bullet = "- Own the end-to-end delivery of customer facing features";
    const repeated = Array.from({ length: 30 }, () => bullet).join("\n");
    const rows = responsibilities(`Key Responsibilities\n${repeated}`);
    expect(rows).toHaveLength(1);

    const many = Array.from(
      { length: 20 },
      (_, index) =>
        `- Responsibility number ${index + 1} with plenty of detail`,
    ).join("\n");
    expect(responsibilities(`Key Responsibilities\n${many}`)).toHaveLength(12);
  });
});

describe("unknown-skill reporting quirks", () => {
  it("keeps the plural REST form and drops the singular duplicate", async () => {
    const restProfile = {
      skills: [{ id: "skill_docker", name: "Docker", aliases: [] }],
      experiences: [],
      projects: [],
      achievements: [],
      education: [],
      certifications: [],
    };
    const parsed = await parseJobDescription(
      restProfile,
      "Role: Backend Developer\nWe expose RESTful APIs and a RESTful API gateway.",
    );
    const names = parsed.unknown_skills.map((skill) => skill.name);
    expect(names).toContain("RESTful APIs");
    expect(names).not.toContain("RESTful API");
  });
});

describe("expandSkills over co-occurrence adjacency", () => {
  const tiny = {
    skills: [
      { id: "skill_react", name: "React" },
      { id: "skill_js", name: "JavaScript" },
      { id: "skill_html", name: "HTML" },
    ],
    experiences: [],
    projects: [],
    achievements: [
      {
        id: "a1",
        part_of: "experience_x",
        text: "t",
        skills: ["skill_react", "skill_js"],
      },
      {
        id: "a2",
        part_of: "experience_x",
        text: "t",
        skills: ["skill_js", "skill_html"],
      },
    ],
    education: [],
    certifications: [],
  };

  it("returns direct co-occurring skills at one hop", () => {
    expect(expandSkills(tiny, "skill_react", 1)).toEqual(["skill_js"]);
  });

  it("reaches skills two achievements apart at two hops", () => {
    expect(expandSkills(tiny, "skill_react", 2)).toEqual([
      "skill_html",
      "skill_js",
    ]);
  });

  it("returns nothing for an unknown skill", () => {
    expect(expandSkills(tiny, "skill_ghost", 2)).toEqual([]);
  });
});

describe("buildTailoringPlan input guards", () => {
  it("rejects a padded target title", async () => {
    await expect(
      buildTailoringPlan(profile as never, "Engineer role", {
        targetTitle: "  SDE  ",
      }),
    ).rejects.toThrow(/non-empty and unpadded/);
  });

  it("rejects a missing parsed job description", async () => {
    await expect(
      buildTailoringPlan(profile as never, "Engineer role", {
        targetTitle: "SDE",
      }),
    ).rejects.toThrow(/parsedJobDescription is required/);
  });
});

describe("refreshCoverage inferred evidence", () => {
  const coverageProfile = {
    skills: [
      { id: "skill_react", name: "React" },
      { id: "skill_js", name: "JavaScript" },
    ],
    experiences: [],
    projects: [],
    achievements: [
      {
        id: "achievement_ui",
        part_of: "project_ui",
        text: "Built the UI",
        skills: ["skill_react"],
      },
    ],
    education: [],
    certifications: [],
  };

  function syntheticPlan() {
    return {
      selected_achievements: [
        { id: "achievement_ui", skills: ["skill_react"] },
      ],
      requirement_coverage: [
        {
          id: "skill_js",
          name: "JavaScript",
          priority: "must",
          kind: "profile_skill",
        },
        {
          id: "skill_sql",
          name: "SQL",
          priority: "nice",
          kind: "profile_skill",
        },
        {
          id: null,
          name: "Angular",
          priority: "reported",
          kind: "unknown_skill",
        },
      ],
      gap_report: {} as Record<string, unknown>,
    };
  }

  it("marks implied skills as covered with weaker evidence", () => {
    const plan = syntheticPlan() as never as Record<string, unknown>;
    refreshCoverage(plan, coverageProfile, [
      { from: "skill_react", to: "skill_js" },
    ]);
    const rows = plan.requirement_coverage as Array<{
      id: string | null;
      status: string;
      evidence_available: boolean;
    }>;
    const byId = new Map(rows.map((row) => [row.id, row]));
    expect(byId.get("skill_js")?.status).toBe("inferred_covered");
    expect(byId.get("skill_js")?.evidence_available).toBe(true);
    expect(byId.get("skill_sql")?.status).toBe(
      "profile_skill_without_evidence",
    );
    expect(byId.get(null)?.status).toBe("unknown_no_profile_match");

    const gapReport = plan.gap_report as {
      matched_but_unevidenced_skills: Array<{ id: string }>;
      inferred_covered_skills: Array<{ id: string }>;
      all_known_requirements_covered: boolean;
    };
    expect(gapReport.inferred_covered_skills.map((row) => row.id)).toEqual([
      "skill_js",
    ]);
    expect(
      gapReport.matched_but_unevidenced_skills.map((row) => row.id),
    ).toEqual(["skill_sql"]);
    expect(gapReport.all_known_requirements_covered).toBe(false);
  });

  it("reports full coverage when every known requirement is evidenced", () => {
    const plan = syntheticPlan() as never as Record<string, unknown>;
    refreshCoverage(plan, coverageProfile, [
      { from: "skill_react", to: "skill_js" },
      { from: "skill_react", to: "skill_sql" },
    ]);
    const gapReport = plan.gap_report as {
      matched_but_unevidenced_skills: unknown[];
      all_known_requirements_covered: boolean;
    };
    expect(gapReport.matched_but_unevidenced_skills).toEqual([]);
    expect(gapReport.all_known_requirements_covered).toBe(true);
  });
});

describe("validateRewrite edge cases", () => {
  const profileForRewrite = {
    skills: [{ id: "skill_ts", name: "TypeScript", aliases: ["TS"] }],
  };
  const check = (
    source: string,
    rewrite: string,
    achievement: {
      part_of?: string;
      metrics?: string[];
      skills?: string[];
    } = { part_of: "experience_x" },
  ) => validateRewrite(source, rewrite, achievement, profileForRewrite);

  it("rejects an empty or non-text rewrite", () => {
    expect(check("Built a CLI", "   ").issues).toEqual([
      "rewrite is empty or not text",
    ]);
  });

  it("flags leading or trailing padding", () => {
    const verdict = check("Built a CLI", " Built a CLI in TypeScript ");
    expect(verdict.issues).toContain("rewrite has leading or trailing padding");
  });

  it("flags keyword stuffing by length", () => {
    const source = "Built a CLI in TypeScript.";
    const stuffing = `${source} ${"extra words ".repeat(20)}`;
    const verdict = check(source, stuffing);
    expect(verdict.issues).toContain(
      "rewrite is too long and may contain keyword stuffing",
    );
  });

  it("flags a source with no parent relationship", () => {
    const verdict = check(
      "Built a CLI in TypeScript.",
      "Built a CLI in TypeScript",
      {},
    );
    expect(verdict.issues).toContain(
      "source achievement has no parent relationship",
    );
  });
});

describe("rewritePlan guards", () => {
  const emptyProfile = {
    achievements: [],
    skills: [],
    experiences: [],
    projects: [],
  };

  it("refuses a plan with no ranked achievements", async () => {
    await expect(
      rewritePlan(
        { target_title: "X", audit: {}, ranking: [], selected_parents: [] },
        emptyProfile,
        null,
      ),
    ).rejects.toThrow(/no ranked achievements/);
  });

  it("refuses a plan with failed audit checks", async () => {
    await expect(
      rewritePlan(
        {
          target_title: "X",
          audit: { some_check: false },
          ranking: [{ achievement_id: "a1" }],
          selected_parents: [],
        },
        emptyProfile,
        null,
      ),
    ).rejects.toThrow(/failed audit checks/);
  });
});

describe("resume-data builder", () => {
  const contact = {
    name: "Ada",
    location: "London",
    phone: "+44",
    email: "ada@example.com",
    linkedin: "linkedin.com/in/ada",
    github: "ada",
    personal_site: "",
  };

  const builderProfile = {
    experiences: [
      {
        id: "experience_acme",
        name: "Engineer",
        title: "Acme",
        date_range: "2022-2025",
      },
    ],
    projects: [
      {
        id: "project_ui",
        name: "UI Kit",
        title: "UI Kit",
        url: "github.com/ada/ui-kit",
        date_range: "2025",
      },
    ],
    achievements: [
      {
        id: "achievement_one",
        part_of: "experience_acme",
        text: "Shipped the platform",
        metrics: ["2M req/day"],
        skills: ["skill_ts"],
      },
      {
        id: "achievement_two",
        part_of: "project_ui",
        text: "Built the UI kit",
        skills: ["skill_react"],
      },
    ],
    education: [
      {
        id: "education_rv",
        institution: "RV College",
        credential: "B.E.",
        date_range: "2019-2023",
      },
    ],
    certifications: [
      { id: "cert_aws", name: "AWS SAA", issuer: "Amazon", issued_on: "2024" },
    ],
    skills: [
      { id: "skill_ts", name: "TypeScript", category: "Languages" },
      { id: "skill_react", name: "React", category: "Frameworks" },
    ],
    soft_skills: [{ name: "Mentoring", detail: "Two interns" }],
  };

  const plan = {
    target_title: "Frontend Engineer",
    matched_skills: [{ id: "skill_ts" }],
    selected_achievements: [
      { id: "achievement_one", skills: ["skill_ts"] },
      { id: "achievement_two", skills: ["skill_react"] },
    ],
    selected_parents: [
      {
        kind: "experience",
        id: "experience_acme",
        achievement_ids: ["achievement_one"],
      },
      {
        kind: "project",
        id: "project_ui",
        achievement_ids: ["achievement_two"],
      },
    ],
  };

  it("maps projects with tech stack, role, and url", () => {
    const data = buildResumeData(plan, builderProfile, contact, {
      techStackByParent: { project_ui: "React, TypeScript" },
    });
    const project = data.sections.find(
      (section) => section.kind === "project",
    ) as Record<string, string>;
    expect(project).toMatchObject({
      name: "UI Kit",
      role: "",
      url: "github.com/ada/ui-kit",
      tech_stack: "React, TypeScript",
      dates: "2025",
    });
    const experience = data.sections.find(
      (section) => section.kind === "experience",
    ) as Record<string, string>;
    expect(experience).toMatchObject({
      role: "Engineer",
      organization: "Acme",
      dates: "2022-2025",
    });
    expect(data.soft_skills).toEqual([
      { name: "Mentoring", detail: "Two interns" },
    ]);
    expect(data.certifications[0]).toMatchObject({
      name: "AWS SAA",
      issuer: "Amazon",
      date: "2024",
    });
    expect(data.education[0]).toMatchObject({
      degree: "B.E.",
      institution: "RV College",
      dates: "2019-2023",
    });
  });

  it("builds a default summary naming experiences, projects, and skills", () => {
    const summary = defaultSummary(plan, builderProfile);
    expect(summary).toContain("Frontend Engineer");
    expect(summary).toContain("hands-on experience as Engineer at Acme");
    expect(summary).toContain("projects including UI Kit");
    expect(summary).toContain("Core skills:");
  });

  it("drops unknown achievement ids and reports them", () => {
    const data = buildResumeData(plan, builderProfile, contact);
    data.sections[0].achievement_ids = [
      ...(data.sections[0].achievement_ids as string[]),
      "achievement_ghost",
    ];
    data.sections[0].bullets = [
      ...(data.sections[0].bullets as string[]),
      "A ghost bullet",
    ];
    const result = validateResumeData(data, builderProfile, () => ({
      passed: true,
      issues: [],
    }));
    expect(result.dropped_bullets).toEqual(["achievement_ghost"]);
    expect(result.issues.join()).toContain(
      "dropped unknown achievement id: achievement_ghost",
    );
    expect(result.data.sections[0].bullets as string[]).not.toContain(
      "A ghost bullet",
    );
  });

  it("falls back to the grounded original when a rewrite fails", () => {
    const data = buildResumeData(plan, builderProfile, contact);
    data.sections[0].bullets = ["Totally invented claim with 99 users"];
    // Only the experience bullet fails; the project bullet stays valid.
    const result = validateResumeData(data, builderProfile, (sourceText) =>
      sourceText.includes("Shipped the platform")
        ? { passed: false, issues: ["new numeric claims introduced: 99"] }
        : { passed: true, issues: [] },
    );
    expect(result.fallback_bullets).toEqual(["achievement_one"]);
    expect(result.issues.join()).toContain(
      "bullet fell back to reviewed original achievement_one",
    );
    expect((result.data.sections[0].bullets as string[]).join(" ")).toContain(
      "Shipped the platform",
    );
    expect((result.data.sections[0].bullets as string[]).join(" ")).toContain(
      "2M req/day",
    );
  });

  it("reports unsupported versions and empty fonts", () => {
    const data = buildResumeData(plan, builderProfile, contact);
    data.version = 999;
    data.font = "  ";
    const result = validateResumeData(data, builderProfile, () => ({
      passed: true,
      issues: [],
    }));
    expect(result.issues).toContain("unsupported resume-data version: 999");
    expect(result.issues).toContain("font must be a non-empty string");
  });
});

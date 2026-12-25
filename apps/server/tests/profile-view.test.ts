import { describe, expect, it } from "bun:test";

import { buildProfileView } from "../src/graph/profile-view";
import type { GraphRepository } from "../src/graph/graph.repository";

function fakeRepo(rows: {
  skills?: Array<{
    id: string;
    name: string;
    category: string;
    aliases: string[];
  }>;
  parents?: Array<{
    id: string;
    kind: string;
    name: string;
    title: string;
    url: string;
    dateRange: string;
  }>;
  achievements?: Array<{
    id: string;
    parentId: string;
    text: string;
    skills: string[];
    metrics: string[];
    dateRange: string;
  }>;
  education?: Array<{
    id: string;
    institution: string;
    credential: string;
    dateRange: string;
  }>;
  certifications?: Array<{
    id: string;
    name: string;
    issuer: string;
    issuedOn: string;
  }>;
  softSkills?: Array<{ id: string; name: string; detail: string }>;
}): GraphRepository {
  return {
    listSkills: async () => rows.skills ?? [],
    listParents: async () => rows.parents ?? [],
    listAchievements: async () => rows.achievements ?? [],
    listEducation: async () => rows.education ?? [],
    listCertifications: async () => rows.certifications ?? [],
    listSoftSkills: async () => rows.softSkills ?? [],
  } as unknown as GraphRepository;
}

describe("buildProfileView", () => {
  it("maps every row kind and drops empty optional fields", async () => {
    const view = await buildProfileView(
      "user-1",
      fakeRepo({
        skills: [
          {
            id: "skill_ts",
            name: "TypeScript",
            category: "Languages",
            aliases: ["TS"],
          },
        ],
        parents: [
          {
            id: "experience_acme",
            kind: "experience",
            name: "Engineer",
            title: "Acme",
            url: "",
            dateRange: "2022-2025",
          },
          {
            id: "project_ui",
            kind: "project",
            name: "UI Kit",
            title: "",
            url: "github.com/x/ui",
            dateRange: "",
          },
        ],
        achievements: [
          {
            id: "achievement_one",
            parentId: "experience_acme",
            text: "Shipped it",
            skills: ["skill_ts"],
            metrics: [],
            dateRange: "",
          },
        ],
        education: [
          {
            id: "education_rv",
            institution: "RV",
            credential: "B.E.",
            dateRange: "2019-2023",
          },
        ],
        certifications: [
          {
            id: "cert_aws",
            name: "AWS SAA",
            issuer: "Amazon",
            issuedOn: "2024",
          },
        ],
        softSkills: [{ id: "ss", name: "Mentoring", detail: "" }],
      }),
      true,
    );

    expect(view.reviewed).toBe(true);
    expect(view.skills).toEqual([
      {
        id: "skill_ts",
        name: "TypeScript",
        category: "Languages",
        aliases: ["TS"],
      },
    ]);
    // Empty url/date_range become undefined, never empty strings.
    expect(view.experiences[0]).toEqual({
      id: "experience_acme",
      name: "Engineer",
      title: "Acme",
      url: undefined,
      date_range: "2022-2025",
    });
    expect(view.projects[0]).toEqual({
      id: "project_ui",
      name: "UI Kit",
      url: "github.com/x/ui",
      date_range: undefined,
    });
    expect(view.achievements[0]).toEqual({
      id: "achievement_one",
      part_of: "experience_acme",
      text: "Shipped it",
      skills: ["skill_ts"],
      metrics: [],
      date_range: undefined,
    });
    expect(view.education[0]).toMatchObject({ credential: "B.E." });
    expect(view.certifications[0]).toMatchObject({ issued_on: "2024" });
    expect(view.soft_skills).toEqual([{ name: "Mentoring", detail: "" }]);
    expect(view.contact).toEqual({});
  });

  it("returns an empty view for a user with no rows", async () => {
    const view = await buildProfileView("user-2", fakeRepo({}), false);
    expect(view.reviewed).toBe(false);
    expect(view.skills).toEqual([]);
    expect(view.experiences).toEqual([]);
    expect(view.projects).toEqual([]);
    expect(view.achievements).toEqual([]);
    expect(view.education).toEqual([]);
    expect(view.certifications).toEqual([]);
    expect(view.soft_skills).toEqual([]);
  });
});

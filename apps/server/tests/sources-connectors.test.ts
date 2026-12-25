import { describe, expect, it } from "bun:test";

import { parseCsv, csvRecords } from "../src/sources/connectors/csv";
import { discoverFeed, parseFeed } from "../src/sources/connectors/feed";
import { fetchGithub } from "../src/sources/connectors/github";
import { normalizeHandle } from "../src/sources/connectors/index";
import { importLinkedIn } from "../src/sources/connectors/linkedin";
import {
  assertPublicUrl,
  isPrivateAddress,
} from "../src/sources/connectors/safe-fetch";
import {
  descriptionLines,
  mentions,
  numbersGrounded,
} from "../src/sources/connectors/text";
import { groundExtraction } from "../src/sources/extract";
import { deterministicInsights, groundInsights } from "../src/profile/insights";

describe("csv", () => {
  it("handles quotes, doubled quotes, and newlines in fields", () => {
    expect(parseCsv('a,b\n"x, y","say ""hi""\nthere"\n')).toEqual([
      ["a", "b"],
      ["x, y", 'say "hi"\nthere'],
    ]);
  });

  it("finds the header below LinkedIn's notes", () => {
    const text = 'Notes:\n"Some text"\n\nName\nGo\nRust\n';
    expect(csvRecords(text, ["Name"]).map((row) => row.Name)).toEqual([
      "Go",
      "Rust",
    ]);
  });
});

describe("linkedin import", () => {
  const files = {
    "Positions.csv":
      "Company Name,Title,Description,Location,Started On,Finished On\n" +
      'Acme,Backend Engineer,"Cut API latency by 40% using Go and Redis\n• Led migration of 12 services to Kubernetes",Remote,Jan 2022,\n',
    "Skills.csv": "Name\nGo\nRedis\nKubernetes\n",
    "Education.csv":
      "School Name,Start Date,End Date,Notes,Degree Name,Activities\nState University,2016,2020,,BSc Computer Science,\n",
    "Certifications.csv":
      "Name,Url,Authority,Started On,Finished On,License Number\nCKA,,CNCF,Mar 2023,,\n",
  };

  it("turns positions, skills, education, and certifications into suggestions", () => {
    const result = importLinkedIn(files);
    const types = result.suggestions.map((row) => row.type);
    expect(types.filter((type) => type === "skill")).toHaveLength(3);
    expect(types).toContain("experience");
    expect(types).toContain("education");
    expect(types).toContain("certification");

    const experience = result.suggestions.find(
      (row) => row.type === "experience",
    )!;
    expect(experience.payload).toMatchObject({
      name: "Acme",
      title: "Backend Engineer",
      date_range: "Jan 2022 – Present",
    });

    const achievements = result.suggestions.filter(
      (row) => row.type === "achievement",
    );
    expect(achievements).toHaveLength(2);
    expect(achievements[0].payload).toMatchObject({
      text: "Cut API latency by 40% using Go and Redis",
      metrics: ["40%"],
      skills: ["Go", "Redis"],
      parent_key: experience.key,
    });
    expect(achievements[1].payload).toMatchObject({
      text: "Led migration of 12 services to Kubernetes",
      skills: ["Kubernetes"],
    });
  });

  it("warns when nothing useful was found", () => {
    expect(importLinkedIn({ "Skills.csv": "Other\n" }).warnings).toHaveLength(
      1,
    );
  });
});

describe("text helpers", () => {
  it("matches whole words only", () => {
    expect(mentions("Built with Go and Redis", "go")).toBe(true);
    expect(mentions("Built with Google", "go")).toBe(false);
    expect(mentions("Wrote C++ services", "C++")).toBe(true);
  });

  it("grounds numbers against evidence, ignoring separators", () => {
    expect(numbersGrounded("Served 1,200 users", "used by 1200 users")).toBe(
      true,
    );
    expect(numbersGrounded("Served 5000 users", "used by 1200 users")).toBe(
      false,
    );
    expect(numbersGrounded("Built a CLI", "anything")).toBe(true);
  });

  it("splits descriptions into bullet lines", () => {
    expect(
      descriptionLines(
        "• Shipped the billing service end to end\n- short\n* Mentored four new engineers on the team",
      ),
    ).toEqual([
      "Shipped the billing service end to end",
      "Mentored four new engineers on the team",
    ]);
  });
});

describe("feeds", () => {
  it("reads RSS items", () => {
    const feed =
      parseFeed(`<?xml version="1.0"?><rss><channel><title>Blog</title>
      <item><title>Scaling Postgres</title><link>https://b.dev/pg</link>
      <pubDate>Tue, 05 Mar 2024 10:00:00 GMT</pubDate>
      <description><![CDATA[<p>How we sharded <b>Postgres</b>.</p>]]></description></item>
    </channel></rss>`);
    expect(feed.title).toBe("Blog");
    expect(feed.items[0]).toEqual({
      title: "Scaling Postgres",
      url: "https://b.dev/pg",
      body: "How we sharded Postgres .",
      date: "2024-03-05",
    });
  });

  it("reads Atom entries with link hrefs", () => {
    const feed = parseFeed(`<feed><title>T</title><entry><title>Talk</title>
      <link rel="alternate" href="https://youtube.com/watch?v=1"/>
      <published>2024-01-02T00:00:00Z</published>
      <media:description>Live debugging Rust</media:description></entry></feed>`);
    expect(feed.items[0].url).toBe("https://youtube.com/watch?v=1");
    expect(feed.items[0].body).toBe("Live debugging Rust");
  });

  it("discovers a feed link on a page", () => {
    const url = discoverFeed(
      '<link rel="alternate" type="application/rss+xml" href="/feed.xml">',
      new URL("https://me.dev/about"),
    );
    expect(url?.href).toBe("https://me.dev/feed.xml");
  });
});

describe("safe fetch", () => {
  it("knows private addresses", () => {
    for (const address of [
      "127.0.0.1",
      "10.1.2.3",
      "172.20.0.1",
      "192.168.1.1",
      "169.254.169.254",
      "::1",
      "fd00::1",
      "::ffff:127.0.0.1",
    ]) {
      expect(isPrivateAddress(address)).toBe(true);
    }
    for (const address of ["8.8.8.8", "140.82.112.3", "2606:4700::1111"]) {
      expect(isPrivateAddress(address)).toBe(false);
    }
  });

  it("refuses localhost, private IPs, odd ports, and other schemes", async () => {
    for (const url of [
      "http://localhost/",
      "http://127.0.0.1/",
      "http://169.254.169.254/latest/meta-data",
      "https://example.com:8443/",
      "file:///etc/passwd",
      "http://user:pw@example.com/",
    ]) {
      await expect(assertPublicUrl(new URL(url))).rejects.toThrow();
    }
  });
});

describe("handles", () => {
  it("accepts names, @names, and profile links", () => {
    expect(normalizeHandle("github", "https://github.com/OctoCat")).toBe(
      "octocat",
    );
    expect(normalizeHandle("github", "@octocat")).toBe("octocat");
    expect(
      normalizeHandle(
        "stackoverflow",
        "https://stackoverflow.com/users/22656/jon-skeet",
      ),
    ).toBe("22656");
    expect(normalizeHandle("website", "me.dev/blog")).toBe(
      "https://me.dev/blog",
    );
  });

  it("rejects what can't be a handle", () => {
    expect(() => normalizeHandle("github", "not a name")).toThrow();
    expect(() => normalizeHandle("youtube", "https://vimeo.com/x")).toThrow();
    expect(() => normalizeHandle("website", "localhost")).toThrow();
  });
});

describe("github connector", () => {
  it("builds projects, skills, and grounded achievements from repos", async () => {
    const responses: Record<string, unknown> = {
      "/users/dev": {
        login: "dev",
        name: "Dev",
        bio: "Builds tools",
        blog: "dev.io",
        location: "Berlin",
        html_url: "https://github.com/dev",
        public_repos: 2,
        followers: 30,
        created_at: "2015-01-01T00:00:00Z",
      },
      "/users/dev/repos?per_page=100&type=owner&sort=pushed": [
        {
          name: "fastq",
          full_name: "dev/fastq",
          html_url: "https://github.com/dev/fastq",
          description: "A fast job queue for Postgres.",
          fork: false,
          archived: false,
          stargazers_count: 120,
          forks_count: 2,
          language: "Go",
          topics: ["postgresql", "hacktoberfest"],
          homepage: null,
          created_at: "2021-03-01T00:00:00Z",
          pushed_at: "2024-05-01T00:00:00Z",
        },
        {
          name: "forked",
          full_name: "dev/forked",
          html_url: "",
          description: "",
          fork: true,
          archived: false,
          stargazers_count: 0,
          forks_count: 0,
          language: null,
          created_at: "2021-01-01T00:00:00Z",
          pushed_at: "2021-01-01T00:00:00Z",
        },
      ],
      "/repos/dev/fastq/languages": { Go: 9000, Shell: 100 },
    };
    const fetcher = async (url: string) => {
      const path = url.replace("https://api.github.com", "");
      if (path.endsWith("/readme"))
        return new Response("# fastq\nUsed in production.");
      const body = responses[path];
      return body === undefined
        ? new Response("not found", { status: 404 })
        : Response.json(body);
    };
    const result = await fetchGithub("dev", { fetch: fetcher });

    expect(result.evidence.map((row) => row.externalId)).toEqual([
      "user:dev",
      "repo:dev/fastq",
    ]);
    expect(result.evidence[1].body).toContain("README:");
    const keys = result.suggestions.map((row) => row.key);
    expect(keys).toContain("project:fastq:");
    expect(keys).toContain("skill:go");
    expect(keys).toContain("skill:postgresql");
    expect(keys).not.toContain("skill:hacktoberfest");
    expect(keys).toContain("contact:personal_site");
    const achievement = result.suggestions.find(
      (row) => row.type === "achievement",
    )!;
    expect(achievement.payload).toMatchObject({
      text: "Built fastq: A fast job queue for Postgres",
      metrics: ["120 GitHub stars"],
      skills: ["Go", "Shell", "PostgreSQL"],
      date_range: "2021 – 2024",
    });
  });

  it("explains a missing account", async () => {
    const fetcher = async () => new Response("", { status: 404 });
    await expect(fetchGithub("ghost", { fetch: fetcher })).rejects.toThrow(
      "GitHub has no account by that name.",
    );
  });
});

describe("extraction grounding", () => {
  const evidence = [
    {
      id: "e1",
      source: "post",
      title: "Sharding Postgres",
      body: "We cut query time from 900ms to 120ms with Citus.",
    },
  ];
  const parents = [
    {
      key: "project:shard:",
      payload: {
        kind: "project" as const,
        name: "shard",
        title: "",
        url: "",
        date_range: "",
      },
    },
  ];

  it("keeps supported facts and drops invented ones", () => {
    const { suggestions, dropped } = groundExtraction(
      {
        skills: [
          { name: "Citus", evidence: ["e1"] },
          { name: "Kafka", evidence: ["e1"] },
          { name: "Postgres", evidence: ["nope"] },
        ],
        achievements: [
          {
            parent: "project:shard:",
            text: "Cut query time from 900ms to 120ms with Citus",
            metrics: ["120ms"],
            skills: ["Citus", "Kafka"],
            evidence: ["e1"],
          },
          {
            parent: "project:shard:",
            text: "Cut costs by 50%",
            metrics: [],
            skills: [],
            evidence: ["e1"],
          },
          {
            parent: "missing",
            text: "Built it",
            metrics: [],
            skills: [],
            evidence: ["e1"],
          },
        ],
        soft_skills: [
          {
            name: "Clear writer",
            detail: "Explains a database change in a public post",
            evidence: ["e1"],
          },
          { name: "Fast", detail: "", evidence: ["e1"] },
        ],
      },
      evidence,
      parents,
    );
    // Kafka in the achievement is filtered from its skills, not counted.
    expect(dropped).toBe(5);
    const keys = suggestions.map((row) => row.key);
    expect(keys.filter((key) => key === "skill:citus").length).toBeGreaterThan(
      0,
    );
    expect(keys).not.toContain("skill:kafka");
    expect(keys).not.toContain("skill:postgres");
    const achievement = suggestions.find((row) => row.type === "achievement")!;
    expect(achievement.payload).toMatchObject({
      skills: ["Citus"],
      parent_name: "shard",
    });
    expect(suggestions.filter((row) => row.type === "soft_skill")).toHaveLength(
      1,
    );
  });
});

describe("insights", () => {
  const input = {
    name: "Dev",
    experiences: [
      { name: "Acme", title: "Backend Engineer", date_range: "2022 – Present" },
    ],
    projects: [{ name: "fastq" }],
    skills: [{ name: "Go", achievements: 3, evidence_count: 2 }],
    achievements: ["Cut latency by 40%"],
    softSkills: [],
    evidence: [
      { id: "e1", source: "github", title: "dev/fastq", body: "Stars: 120" },
    ],
  };

  it("rejects an answer with invented numbers", () => {
    expect(
      groundInsights(
        {
          headline: "Backend engineer",
          summary: "Cut latency by 70%.",
          traits: [],
        },
        input,
      ),
    ).toBeNull();
  });

  it("keeps traits that cite real evidence", () => {
    const result = groundInsights(
      {
        headline: "Backend engineer focused on Go",
        summary: "Cut latency by 40% at Acme.",
        traits: [
          {
            name: "Open source builder",
            detail: "fastq has 120 stars",
            evidence: ["e1"],
          },
          { name: "Leader", detail: "Led teams", evidence: [] },
        ],
      },
      input,
    );
    expect(result?.traits.map((trait) => trait.name)).toEqual([
      "Open source builder",
    ]);
  });

  it("falls back to the graph's own words", () => {
    expect(deterministicInsights(input)).toMatchObject({
      headline: "Backend Engineer · Go",
      summary:
        "Backend Engineer at Acme. Most of the recorded work uses Go. Projects include fastq.",
    });
  });
});

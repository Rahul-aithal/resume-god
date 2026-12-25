import { describe, expect, it } from "bun:test";

import {
  expand,
  impliedClosure,
  searchDocs,
  type SearchDoc,
} from "../src/graph/graph-search";

describe("searchDocs", () => {
  const docs: SearchDoc[] = [
    { id: "a", document: "built an API platform serving requests" },
    { id: "b", document: "designed the resume UI with react" },
    { id: "c", document: "automated deploys with github actions" },
  ];

  it("ranks the matching document first with a positive similarity", () => {
    const results = searchDocs("api platform", docs, 3);
    expect(results[0].id).toBe("a");
    expect(results[0].similarity).toBeGreaterThan(0);
  });

  it("returns nothing when no document shares terms", () => {
    expect(searchDocs("kubernetes helm charts", docs, 3)).toEqual([]);
  });

  it("never returns more than the limit", () => {
    const many: SearchDoc[] = Array.from({ length: 10 }, (_, index) => ({
      id: `doc-${index}`,
      document: `shared common terms everywhere doc ${index}`,
    }));
    expect(searchDocs("shared common terms", many, 3)).toHaveLength(3);
    expect(searchDocs("shared common terms", many, 0)).toEqual([]);
  });

  it("rounds similarity for stable snapshots", () => {
    const results = searchDocs("api", docs, 1);
    const decimals = String(results[0].similarity).split(".")[1] ?? "";
    expect(decimals.length).toBeLessThanOrEqual(8);
  });
});

describe("expand (BFS co-occurrence walk)", () => {
  // skill_react — skill_js — skill_html, plus a cycle skill_js — skill_ts — skill_react
  const adjacency = new Map<string, Set<string>>([
    ["skill_react", new Set(["skill_js", "skill_ts"])],
    ["skill_js", new Set(["skill_react", "skill_html"])],
    ["skill_html", new Set(["skill_js"])],
    ["skill_ts", new Set(["skill_js", "skill_react"])],
  ]);

  it("returns direct neighbors at one hop, sorted", () => {
    expect(expand("skill_react", adjacency, 1)).toEqual([
      "skill_js",
      "skill_ts",
    ]);
  });

  it("covers the whole connected component by two hops without repeats", () => {
    expect(expand("skill_react", adjacency, 2)).toEqual([
      "skill_html",
      "skill_js",
      "skill_ts",
    ]);
  });

  it("returns nothing for an unknown start", () => {
    expect(expand("skill_ghost", adjacency, 2)).toEqual([]);
  });

  it("tolerates missing adjacency entries", () => {
    expect(expand("skill_lonely", new Map(), 2)).toEqual([]);
  });
});

describe("impliedClosure (transitive implications)", () => {
  it("walks chains transitively", () => {
    const edges = [
      { from: "a", to: "b" },
      { from: "b", to: "c" },
    ];
    expect(impliedClosure("a", edges)).toEqual(["b", "c"]);
    expect(impliedClosure("b", edges)).toEqual(["c"]);
  });

  it("survives cycles without looping forever", () => {
    const edges = [
      { from: "a", to: "b" },
      { from: "b", to: "a" },
    ];
    expect(impliedClosure("a", edges)).toEqual(["b"]);
  });

  it("returns nothing for a skill with no outgoing edges", () => {
    expect(impliedClosure("solo", [{ from: "x", to: "y" }])).toEqual([]);
  });
});

import { describe, expect, it } from "vitest";

import {
  API_PREFIX,
  ROLE_STATUSES,
  type JobSummary,
  type RoleStatus,
} from "./index";

describe("api-client", () => {
  it("uses the /api prefix for all backend routes", () => {
    expect(API_PREFIX).toBe("/api");
  });

  it("accepts a well-shaped JobSummary", () => {
    const job: JobSummary = {
      id: "job-1",
      company: "Acme",
      targetTitle: "Backend Engineer",
      status: "draft",
      createdAt: "2026-01-01T00:00:00Z",
    };
    expect(job.company).toBe("Acme");
  });

  describe("ROLE_STATUSES", () => {
    it("lists every tracker status in pipeline order", () => {
      expect([...ROLE_STATUSES]).toEqual([
        "wishlist",
        "applied",
        "oa",
        "interview",
        "offer",
        "rejected",
      ]);
    });

    it("has no duplicates or blank entries", () => {
      expect(new Set(ROLE_STATUSES).size).toBe(ROLE_STATUSES.length);
      for (const status of ROLE_STATUSES) {
        expect(status).not.toBe("");
      }
    });

    it("is a closed union: valid statuses typecheck, typos do not", () => {
      const status: RoleStatus = "offer";
      expect(status).toBe("offer");

      // @ts-expect-error "hired" is not a tracker status
      const invalid: RoleStatus = "hired";
      expect(invalid).toBe("hired");
    });
  });
});

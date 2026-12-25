// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";

const STORAGE_KEY = "resume-god:plan";

const plan = { target_title: "Engineer" } as never;

beforeEach(() => {
  vi.resetModules();
  window.localStorage.clear();
});

describe("session plan storage", () => {
  it("round-trips a plan through localStorage", async () => {
    const session = await import("./session");
    session.setSessionPlan(
      plan,
      { jd_parse: { requested: "auto", used: "deterministic" } },
      {
        resumeData: { font: "Calibri" } as never,
        jobId: "job-1",
      },
    );
    expect(window.localStorage.getItem(STORAGE_KEY)).toContain("job-1");
    expect(session.getSessionPlan()?.jobId).toBe("job-1");
    expect(session.getSessionPlan()?.providers?.jd_parse?.used).toBe(
      "deterministic",
    );

    session.clearSessionPlan();
    expect(session.getSessionPlan()).toBeNull();
    expect(window.localStorage.getItem(STORAGE_KEY)).toBeNull();
  });

  it("ignores stored payloads without a plan", async () => {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ savedAt: "x" }));
    const session = await import("./session");
    expect(session.getSessionPlan()).toBeNull();
  });

  it("survives corrupted storage on load", async () => {
    window.localStorage.setItem(STORAGE_KEY, "{not json");
    const session = await import("./session");
    expect(session.getSessionPlan()).toBeNull();
    // And a fresh set still works afterwards.
    session.setSessionPlan(plan);
    expect(session.getSessionPlan()?.plan).toEqual(plan);
  });

  it("keeps working when localStorage writes fail", async () => {
    const session = await import("./session");
    vi.spyOn(window.localStorage, "setItem").mockImplementation(() => {
      throw new Error("QuotaExceededError");
    });
    session.setSessionPlan(plan);
    expect(session.getSessionPlan()?.plan).toEqual(plan);
  });

  it("tolerates storage failures while clearing", async () => {
    const session = await import("./session");
    session.setSessionPlan(plan);
    vi.spyOn(window.localStorage, "removeItem").mockImplementation(() => {
      throw new Error("SecurityError");
    });
    expect(() => session.clearSessionPlan()).not.toThrow();
    expect(session.getSessionPlan()).toBeNull();
  });
});

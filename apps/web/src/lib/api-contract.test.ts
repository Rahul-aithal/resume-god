// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";

import * as api from "./api";

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
  vi.restoreAllMocks();
});

/** Each wrapper must hit its route with the right method and body. */
describe("api endpoint contract", () => {
  const cases: Array<{
    name: string;
    call: () => Promise<unknown>;
    path: string;
    method?: string;
    body?: unknown;
  }> = [
    {
      name: "fetchProviders",
      call: () => api.fetchProviders(),
      path: "/api/providers",
    },
    {
      name: "fetchMe",
      call: () => api.fetchMe(),
      path: "/api/auth/me",
    },
    {
      name: "fetchAuthProviders",
      call: () => api.fetchAuthProviders(),
      path: "/api/auth/providers",
    },
    {
      name: "fetchAccounts",
      call: () => api.fetchAccounts(),
      path: "/api/auth/accounts",
    },
    {
      name: "switchAccount",
      call: () => api.switchAccount("u1"),
      path: "/api/auth/accounts/switch",
      method: "POST",
      body: { user_id: "u1" },
    },
    {
      name: "createTailorJob",
      call: () => api.createTailorJob({ jd_text: "JD" }),
      path: "/api/tailor/jobs",
      method: "POST",
      body: { jd_text: "JD" },
    },
    {
      name: "retryTailorJob without edits",
      call: () => api.retryTailorJob("job-1"),
      path: "/api/tailor/jobs/job-1/retry",
      method: "POST",
      body: { request: undefined },
    },
    {
      name: "retryTailorJob with edits",
      call: () => api.retryTailorJob("job-1", { jd_text: "new" }),
      path: "/api/tailor/jobs/job-1/retry",
      method: "POST",
      body: { request: { jd_text: "new" } },
    },
    {
      name: "fetchTailorJobs",
      call: () => api.fetchTailorJobs(),
      path: "/api/tailor/jobs",
    },
    {
      name: "fetchTailorJob",
      call: () => api.fetchTailorJob("job-1"),
      path: "/api/tailor/jobs/job-1",
    },
    {
      name: "postReview",
      call: () =>
        api.postReview(
          { plan: true } as never,
          { a: "b" },
          "sum",
          "Calibri",
          "job-1",
        ),
      path: "/api/review",
      method: "POST",
      body: {
        plan: { plan: true },
        edits: { rewritten_text: { a: "b" }, summary: "sum" },
        font: "Calibri",
        job_id: "job-1",
      },
    },
    {
      name: "fetchCompanies",
      call: () => api.fetchCompanies(),
      path: "/api/companies",
    },
    {
      name: "fetchCompany",
      call: () => api.fetchCompany(3),
      path: "/api/companies/3",
    },
    {
      name: "createCompany",
      call: () => api.createCompany({ name: "Acme" }),
      path: "/api/companies",
      method: "POST",
      body: { name: "Acme" },
    },
    {
      name: "fetchRoles without filters",
      call: () => api.fetchRoles(),
      path: "/api/roles",
    },
    {
      name: "fetchRoles with filters",
      call: () => api.fetchRoles({ companyId: 3, status: "wishlist" }),
      path: "/api/roles?company_id=3&status=wishlist",
    },
    {
      name: "createRole",
      call: () => api.createRole({ company_id: 3, target_title: "X" }),
      path: "/api/roles",
      method: "POST",
      body: { company_id: 3, target_title: "X" },
    },
    {
      name: "patchRole",
      call: () => api.patchRole(7, { status: "offer" }),
      path: "/api/roles/7",
      method: "PATCH",
      body: { status: "offer" },
    },
    {
      name: "fetchRoleHistory",
      call: () => api.fetchRoleHistory(7),
      path: "/api/roles/7/history",
    },
    {
      name: "fetchSettings",
      call: () => api.fetchSettings(),
      path: "/api/settings",
    },
    {
      name: "updateSettings",
      call: () => api.updateSettings({ default_font: "Calibri" }),
      path: "/api/settings",
      method: "PUT",
      body: { default_font: "Calibri" },
    },
    {
      name: "fetchApiKeys",
      call: () => api.fetchApiKeys(),
      path: "/api/settings/api-keys",
    },
    {
      name: "saveApiKey",
      call: () => api.saveApiKey("openai", "sk-x"),
      path: "/api/settings/api-keys/openai",
      method: "PUT",
      body: { api_key: "sk-x" },
    },
    {
      name: "deleteApiKey",
      call: () => api.deleteApiKey("openai"),
      path: "/api/settings/api-keys/openai",
      method: "DELETE",
    },
    {
      name: "fetchGraph",
      call: () => api.fetchGraph(),
      path: "/api/graph",
    },
    {
      name: "createGraphSkill",
      call: () => api.createGraphSkill({ name: "React" }),
      path: "/api/graph/skills",
      method: "POST",
      body: { name: "React" },
    },
    {
      name: "fetchGraphSkill",
      call: () => api.fetchGraphSkill("skill_react"),
      path: "/api/graph/skills/skill_react",
    },
    {
      name: "fetchGraphAchievement",
      call: () => api.fetchGraphAchievement("a1"),
      path: "/api/graph/achievements/a1",
    },
    {
      name: "updateGraphSkill",
      call: () =>
        api.updateGraphSkill("skill_react", { aliases: ["React.js"] }),
      path: "/api/graph/skills/skill_react",
      method: "PUT",
      body: { aliases: ["React.js"] },
    },
    {
      name: "deleteGraphSkill",
      call: () => api.deleteGraphSkill("skill_react"),
      path: "/api/graph/skills/skill_react",
      method: "DELETE",
    },
    {
      name: "createGraphParent",
      call: () => api.createGraphParent({ kind: "project", name: "UI" }),
      path: "/api/graph/parents",
      method: "POST",
      body: { kind: "project", name: "UI" },
    },
    {
      name: "updateGraphParent",
      call: () => api.updateGraphParent("p1", { name: "UI 2" }),
      path: "/api/graph/parents/p1",
      method: "PUT",
      body: { name: "UI 2" },
    },
    {
      name: "deleteGraphParent",
      call: () => api.deleteGraphParent("p1"),
      path: "/api/graph/parents/p1",
      method: "DELETE",
    },
    {
      name: "createGraphAchievement",
      call: () => api.createGraphAchievement({ parent_id: "p1", text: "Did" }),
      path: "/api/graph/achievements",
      method: "POST",
      body: { parent_id: "p1", text: "Did" },
    },
    {
      name: "updateGraphAchievement",
      call: () => api.updateGraphAchievement("a1", { text: "Did 2" }),
      path: "/api/graph/achievements/a1",
      method: "PUT",
      body: { text: "Did 2" },
    },
    {
      name: "deleteGraphAchievement",
      call: () => api.deleteGraphAchievement("a1"),
      path: "/api/graph/achievements/a1",
      method: "DELETE",
    },
    {
      name: "reviewGraph",
      call: () => api.reviewGraph(),
      path: "/api/graph/review",
      method: "POST",
    },
    {
      name: "unreviewGraph",
      call: () => api.unreviewGraph(),
      path: "/api/graph/review",
      method: "DELETE",
    },
    {
      name: "importGraph",
      call: () =>
        api.importGraph({ format: "yaml", content: "x", mode: "merge" }),
      path: "/api/graph/import",
      method: "POST",
      body: { format: "yaml", content: "x", mode: "merge" },
    },
    {
      name: "exportGraph",
      call: () => api.exportGraph("json"),
      path: "/api/graph/export?format=json",
    },
  ];

  for (const testCase of cases) {
    it(`${testCase.name} hits ${testCase.method ?? "GET"} ${testCase.path}`, async () => {
      const fetchMock = vi
        .fn()
        .mockResolvedValue(new Response("{}", { status: 200 }));
      globalThis.fetch = fetchMock as unknown as typeof fetch;

      await testCase.call();
      const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
      expect(url).toBe(testCase.path);
      expect(init.method ?? "GET").toBe(testCase.method ?? "GET");
      if (testCase.body !== undefined) {
        expect(JSON.parse(String(init.body))).toEqual(testCase.body);
      }
    });
  }

  it("postRender returns the pdf blob", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(new Response("pdf", { status: 200 }));
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const blob = await api.postRender({ version: 1 } as never);
    expect(blob).toBeInstanceOf(Blob);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("/api/render");
    expect(init.method).toBe("POST");
    expect(JSON.parse(String(init.body))).toEqual({
      resume_data: { version: 1 },
    });
  });
});

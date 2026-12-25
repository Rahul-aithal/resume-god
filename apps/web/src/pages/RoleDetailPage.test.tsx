// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import * as api from "../lib/api";
import RoleDetailPage from "./RoleDetailPage";

vi.mock("../lib/api", async (importOriginal) => {
  const original = await importOriginal<typeof api>();
  return {
    ...original,
    fetchRoleHistory: vi.fn(),
    fetchTailorJobs: vi.fn(),
    fetchTailorJob: vi.fn(),
  };
});

afterEach(cleanup);

const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
});

function renderAt(path: string) {
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/roles/:id" element={<RoleDetailPage />} />
          <Route path="/review" element={<div>Review page</div>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const role = {
  id: 7,
  company_id: 3,
  company_name: "Goodspace",
  target_title: "Frontend Engineer",
  status: "interview",
  job_url: "https://jobs.example/7",
  salary: "20 LPA",
  location: "Noida",
  notes: "Frontend focus",
  created_at: "2026-01-01T10:00:00Z",
};

beforeEach(() => {
  queryClient.clear();
  vi.mocked(api.fetchTailorJobs).mockResolvedValue({
    jobs: [
      {
        id: "job-1",
        status: "succeeded",
        stage: null,
        target_title: "Frontend Engineer",
        company: "Goodspace",
        role_id: 7,
        error: null,
        warning: null,
        created_at: "2026-01-02T09:00:00Z",
        started_at: null,
        finished_at: null,
      },
      {
        id: "job-2",
        status: "succeeded",
        stage: null,
        target_title: "Other role",
        company: "Other",
        role_id: 99,
        error: null,
        warning: null,
        created_at: "2026-01-02T09:00:00Z",
        started_at: null,
        finished_at: null,
      },
    ],
  });
});

describe("RoleDetailPage", () => {
  it("rejects a non-numeric role id", () => {
    vi.mocked(api.fetchRoleHistory).mockResolvedValue({} as never);
    renderAt("/roles/not-a-number");
    expect(screen.getByText("Invalid role id.")).toBeDefined();
  });

  it("shows skeletons while the history loads", () => {
    vi.mocked(api.fetchRoleHistory).mockReturnValue(new Promise(() => {}));
    renderAt("/roles/7");
    expect(document.querySelector('[aria-busy="true"]')).not.toBeNull();
    expect(screen.queryByText("Frontend Engineer")).toBeNull();
  });

  it("shows a friendly alert when the role is missing", async () => {
    vi.mocked(api.fetchRoleHistory).mockRejectedValue(new Error("404"));
    renderAt("/roles/7");
    expect(await screen.findByText(/Role not found:/)).toBeDefined();
  });

  it("renders the role card, history, and this role's resumes", async () => {
    vi.mocked(api.fetchRoleHistory).mockResolvedValue({
      role,
      history: [
        {
          id: 1,
          role_id: 7,
          status: "wishlist",
          job_url: "",
          salary: "",
          location: "",
          applied_on: "",
          notes: "",
          created_at: "2026-01-01T10:00:00Z",
        },
        {
          id: 2,
          role_id: 7,
          status: "interview",
          job_url: "",
          salary: "",
          location: "",
          applied_on: "",
          notes: "",
          created_at: "2026-01-03T10:00:00Z",
        },
      ],
    });
    renderAt("/roles/7");

    // The title appears in both the breadcrumb and the heading.
    expect((await screen.findAllByText("Frontend Engineer")).length).toBe(2);
    expect(screen.getByText(/Frontend focus/)).toBeDefined();
    expect(screen.getByText("Noida · 20 LPA")).toBeDefined();
    expect(screen.getByText("Frontend focus")).toBeDefined();
    expect(screen.getByText("Job posting ↗")).toBeDefined();

    const historySection = screen.getByText("Application history");
    expect(historySection).toBeDefined();
    expect(screen.getAllByText("wishlist").length).toBeGreaterThan(0);
    expect(screen.getAllByText("interview").length).toBeGreaterThan(0);

    // Only job-1 belongs to role 7; job-2 (role 99) is filtered out.
    expect(screen.getByText("Resumes for this role")).toBeDefined();
    expect(screen.getAllByRole("button", { name: "Review" })).toHaveLength(1);

    // Opening a resume stores the plan and navigates to Review.
    vi.mocked(api.fetchTailorJob).mockResolvedValue({
      id: "job-1",
      result: {
        plan: { target_title: "x" } as never,
        resume_data: {} as never,
        validation: { dropped_bullets: [], fallback_bullets: [], issues: [] },
        providers: {},
      },
    } as never);
    fireEvent.click(screen.getAllByRole("button", { name: "Review" })[0]);
    await waitFor(() => {
      expect(api.fetchTailorJob).toHaveBeenCalledWith("job-1");
    });
  });

  it("hides the resumes section when the role has none", async () => {
    vi.mocked(api.fetchRoleHistory).mockResolvedValue({
      role,
      history: [],
    });
    vi.mocked(api.fetchTailorJobs).mockResolvedValue({ jobs: [] });
    renderAt("/roles/7");

    expect(await screen.findByText("No history recorded.")).toBeDefined();
    expect(screen.queryByText("Resumes for this role")).toBeNull();
  });
});

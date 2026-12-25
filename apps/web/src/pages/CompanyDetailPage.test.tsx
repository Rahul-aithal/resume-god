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
import CompanyDetailPage from "./CompanyDetailPage";

// Base UI's Select is a custom dropdown; a native select keeps this test
// focused on the form's behavior.
vi.mock("../components/SelectField", async (importOriginal) => {
  const original =
    await importOriginal<typeof import("../components/SelectField")>();
  return {
    ...original,
    SelectField: ({
      value,
      onValueChange,
      options,
      "aria-label": ariaLabel,
    }: {
      value: string;
      onValueChange: (value: string) => void;
      options: readonly { value: string; label: string }[];
      "aria-label"?: string;
    }) => (
      <select
        aria-label={ariaLabel}
        value={value}
        onChange={(event) => onValueChange(event.target.value)}
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    ),
  };
});

vi.mock("../lib/api", async (importOriginal) => {
  const original = await importOriginal<typeof api>();
  return {
    ...original,
    fetchCompany: vi.fn(),
    createRole: vi.fn(),
    fetchTailorJobs: vi.fn(),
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
          <Route path="/companies/:id" element={<CompanyDetailPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const company = {
  id: 3,
  name: "Goodspace",
  website: "https://goodspace.example",
  location: "Noida",
  about: "AI hiring products",
  notes: "",
  role_count: 1,
  by_status: { interview: 1, wishlist: 2 },
  roles: [
    {
      id: 7,
      company_id: 3,
      target_title: "Frontend Engineer",
      status: "interview",
      job_url: "https://jobs.example/7",
      salary: "",
      location: "",
      notes: "",
      created_at: "2026-01-01T10:00:00Z",
    },
  ],
  created_at: null,
  updated_at: null,
};

beforeEach(() => {
  queryClient.clear();
  vi.mocked(api.fetchTailorJobs).mockResolvedValue({ jobs: [] });
});

describe("CompanyDetailPage", () => {
  it("rejects a non-numeric company id", () => {
    vi.mocked(api.fetchCompany).mockResolvedValue({} as never);
    renderAt("/companies/not-a-number");
    expect(screen.getByText("Invalid company id.")).toBeDefined();
  });

  it("shows a friendly alert when the company is missing", async () => {
    vi.mocked(api.fetchCompany).mockRejectedValue(new Error("404"));
    renderAt("/companies/3");
    expect(await screen.findByText(/Company not found:/)).toBeDefined();
  });

  it("shows skeletons while the company loads", () => {
    vi.mocked(api.fetchCompany).mockReturnValue(new Promise(() => {}));
    renderAt("/companies/3");
    expect(document.querySelector('[aria-busy="true"]')).not.toBeNull();
  });

  it("renders the company card, status counts, and roles table", async () => {
    vi.mocked(api.fetchCompany).mockResolvedValue(company);
    renderAt("/companies/3");

    expect((await screen.findAllByText("Goodspace")).length).toBe(2);
    expect(screen.getByText("https://goodspace.example")).toBeDefined();
    expect(screen.getByText(/Noida/)).toBeDefined();
    expect(screen.getByText("AI hiring products")).toBeDefined();
    expect(
      screen.getByText("1 role applied — by status: interview 1, wishlist 2"),
    ).toBeDefined();
    expect(screen.getByText("Frontend Engineer")).toBeDefined();
    expect(screen.getByText("posting")).toBeDefined();
    expect(screen.getByText("2026-01-01")).toBeDefined();
  });

  it("shows an empty state when the company has no roles", async () => {
    vi.mocked(api.fetchCompany).mockResolvedValue({
      ...company,
      roles: [],
      role_count: 0,
      by_status: {},
    });
    renderAt("/companies/3");
    expect(await screen.findByText("No roles yet.")).toBeDefined();
  });

  it("adds a role through the manual form", async () => {
    vi.mocked(api.fetchCompany).mockResolvedValue(company);
    vi.mocked(api.createRole).mockResolvedValue({} as never);
    renderAt("/companies/3");

    fireEvent.click(
      await screen.findByRole("button", { name: "+ Add role manually" }),
    );
    expect(screen.getByRole("heading", { name: "Add role" })).toBeDefined();

    fireEvent.change(screen.getByPlaceholderText("Target title"), {
      target: { value: "Backend Engineer" },
    });
    fireEvent.change(
      screen.getByPlaceholderText("Job posting URL (optional)"),
      { target: { value: "https://jobs.example/9" } },
    );
    fireEvent.click(screen.getByRole("button", { name: "Add role" }));

    await waitFor(() => {
      expect(api.createRole).toHaveBeenCalledWith({
        company_id: 3,
        target_title: "Backend Engineer",
        status: "wishlist",
        job_url: "https://jobs.example/9",
      });
    });
    // onDone closes the form.
    await waitFor(() => {
      expect(screen.queryByRole("heading", { name: "Add role" })).toBeNull();
    });
  });

  it("shows an error and keeps the form open when creation fails", async () => {
    vi.mocked(api.fetchCompany).mockResolvedValue(company);
    vi.mocked(api.createRole).mockRejectedValue(new Error("duplicate"));
    renderAt("/companies/3");

    fireEvent.click(
      await screen.findByRole("button", { name: "+ Add role manually" }),
    );
    fireEvent.change(screen.getByPlaceholderText("Target title"), {
      target: { value: "Backend Engineer" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Add role" }));

    expect(await screen.findByText("Error: duplicate")).toBeDefined();
    expect(screen.getByRole("heading", { name: "Add role" })).toBeDefined();
  });

  it("refuses to submit the role form without a title", async () => {
    vi.mocked(api.fetchCompany).mockResolvedValue(company);
    renderAt("/companies/3");

    fireEvent.click(
      await screen.findByRole("button", { name: "+ Add role manually" }),
    );
    const submit = screen.getByRole("button", { name: "Add role" });
    expect(submit.hasAttribute("disabled")).toBe(true);
  });
});

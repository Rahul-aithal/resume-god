// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ProfileSource, Suggestion } from "@resume-god/api-client";
import * as api from "../lib/api";
import SourcesPage from "./SourcesPage";

vi.mock("../lib/api", async (importOriginal) => {
  const original = await importOriginal<typeof api>();
  return {
    ...original,
    fetchSources: vi.fn(),
    fetchSuggestions: vi.fn(),
    createSource: vi.fn(),
    acceptSuggestion: vi.fn(),
    rejectSuggestion: vi.fn(),
    decideSuggestions: vi.fn(),
    importLinkedIn: vi.fn(),
  };
});

const source = (patch: Partial<ProfileSource>): ProfileSource => ({
  id: 1,
  kind: "github",
  handle: "dev",
  url: "https://github.com/dev",
  status: "ok",
  error: null,
  warning: null,
  last_synced_at: null,
  evidence_count: 3,
  pending_count: 2,
  fetchable: true,
  ...patch,
});

const suggestion = (patch: Partial<Suggestion>): Suggestion => ({
  id: "s1",
  type: "skill",
  status: "pending",
  origin: "connector",
  payload: { name: "Go", category: "" },
  node_id: null,
  source: { id: 1, kind: "github", handle: "dev" },
  evidence: [
    { id: "e1", title: "dev/fastq", url: "https://github.com/dev/fastq" },
  ],
  created_at: "2026-12-01T00:00:00.000Z",
  ...patch,
});

function renderPage() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <SourcesPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("SourcesPage", () => {
  afterEach(cleanup);

  beforeEach(() => {
    vi.mocked(api.fetchSources).mockReset();
    vi.mocked(api.fetchSuggestions).mockReset();
    vi.mocked(api.acceptSuggestion).mockReset();
    vi.mocked(api.createSource).mockReset();
  });

  it("opens on the suggestions, grouped, with their evidence", async () => {
    vi.mocked(api.fetchSources).mockResolvedValue({ sources: [source({})] });
    vi.mocked(api.fetchSuggestions).mockResolvedValue({
      counts: { pending: 2, accepted: 0, rejected: 0 },
      suggestions: [
        suggestion({}),
        suggestion({
          id: "s2",
          type: "achievement",
          payload: {
            text: "Built fastq: a job queue",
            parent_name: "fastq",
            metrics: ["42 GitHub stars"],
            skills: ["Go"],
          },
        }),
      ],
    });
    renderPage();

    const skills = await screen.findByRole("region", { name: "Skills" });
    expect(within(skills).getByText("Go")).toBeTruthy();
    const achievements = screen.getByRole("region", { name: "Achievements" });
    expect(
      within(achievements).getByText("Built fastq: a job queue"),
    ).toBeTruthy();
    expect(
      within(achievements).getByText(/Numbers: 42 GitHub stars/),
    ).toBeTruthy();
    expect(
      within(achievements).getByRole("link", { name: /dev\/fastq/ }),
    ).toBeTruthy();
  });

  it("accepts a suggestion", async () => {
    vi.mocked(api.fetchSources).mockResolvedValue({ sources: [source({})] });
    vi.mocked(api.fetchSuggestions).mockResolvedValue({
      counts: { pending: 1, accepted: 0, rejected: 0 },
      suggestions: [suggestion({})],
    });
    vi.mocked(api.acceptSuggestion).mockResolvedValue({
      id: "s1",
      status: "accepted",
      node_id: "skill_go",
    });
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Accept Go" }));
    await waitFor(() => expect(api.acceptSuggestion).toHaveBeenCalled());
    expect(vi.mocked(api.acceptSuggestion).mock.calls[0][0]).toBe("s1");
  });

  it("lists sources and connects a new one", async () => {
    vi.mocked(api.fetchSources).mockResolvedValue({
      sources: [
        source({}),
        source({
          id: 2,
          kind: "website",
          handle: "https://me.dev/",
          url: "https://me.dev/",
          status: "error",
          error: "me.dev answered 500.",
          pending_count: 0,
        }),
      ],
    });
    vi.mocked(api.fetchSuggestions).mockResolvedValue({
      counts: { pending: 0, accepted: 0, rejected: 0 },
      suggestions: [],
    });
    vi.mocked(api.createSource).mockResolvedValue(source({ id: 3 }));
    renderPage();

    // Nothing to review, so it opens on the sources.
    expect(await screen.findByText("me.dev answered 500.")).toBeTruthy();
    expect(screen.getByText("2 to review")).toBeTruthy();

    fireEvent.change(screen.getByPlaceholderText(/octocat/), {
      target: { value: "octocat" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Connect" }));
    await waitFor(() => expect(api.createSource).toHaveBeenCalled());
    expect(vi.mocked(api.createSource).mock.calls[0][0]).toEqual({
      kind: "github",
      handle: "octocat",
    });
  });
});

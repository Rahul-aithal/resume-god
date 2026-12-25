// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { GraphProjection } from "@resume-god/api-client";

import * as api from "../lib/api";
import GraphAddForm from "./GraphAddForm";

// Base UI's Select is a custom dropdown; a native select keeps this test
// focused on the form's behavior.
vi.mock("./SelectField", async (importOriginal) => {
  const original = await importOriginal<typeof import("./SelectField")>();
  return {
    ...original,
    SelectField: ({
      value,
      onValueChange,
      options,
      "aria-label": ariaLabel,
      placeholder,
    }: {
      value: string;
      onValueChange: (value: string) => void;
      options: readonly { value: string; label: string }[];
      "aria-label"?: string;
      placeholder?: string;
    }) => (
      <select
        aria-label={ariaLabel ?? "kind"}
        value={value}
        onChange={(event) => onValueChange(event.target.value)}
      >
        {placeholder && <option value="">{placeholder}</option>}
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
    createGraphSkill: vi.fn(),
    createGraphParent: vi.fn(),
    createGraphAchievement: vi.fn(),
  };
});

afterEach(cleanup);

const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
});

const projection: GraphProjection = {
  reviewed_at: null,
  nodes: [
    { id: "skill_react", kind: "skill", label: "React", detail: "" },
    { id: "experience_acme", kind: "experience", label: "Acme", detail: "" },
  ],
  edges: [],
  stats: {
    skills: 1,
    parents: 1,
    achievements: 0,
    education: 0,
    certifications: 0,
    edges: 0,
  },
} as unknown as GraphProjection;

function renderForm() {
  return render(
    <QueryClientProvider client={queryClient}>
      <GraphAddForm projection={projection} />
    </QueryClientProvider>,
  );
}

function changeKind(kind: string) {
  fireEvent.change(screen.getAllByRole("combobox")[0], {
    target: { value: kind },
  });
}

beforeEach(() => {
  queryClient.clear();
  vi.mocked(api.createGraphSkill).mockReset();
  vi.mocked(api.createGraphParent).mockReset();
  vi.mocked(api.createGraphAchievement).mockReset();
});

describe("GraphAddForm", () => {
  it("adds a skill with a trimmed category and parsed aliases", async () => {
    vi.mocked(api.createGraphSkill).mockResolvedValue({
      id: "skill_react",
      name: "React",
    } as never);
    renderForm();

    fireEvent.change(screen.getByPlaceholderText("e.g. TypeScript"), {
      target: { value: "React" },
    });
    fireEvent.change(screen.getByPlaceholderText("e.g. Languages"), {
      target: { value: "  Frameworks  " },
    });
    fireEvent.change(screen.getByPlaceholderText("TS, Javascript"), {
      target: { value: " React.js , , ReactJS " },
    });
    fireEvent.click(screen.getByRole("button", { name: "Add skill" }));

    await waitFor(() => {
      expect(api.createGraphSkill).toHaveBeenCalledWith({
        name: "React",
        category: "Frameworks",
        aliases: ["React.js", "ReactJS"],
      });
    });
    expect(await screen.findByText("Skill added: React")).toBeDefined();
    // Fields reset after success.
    expect(
      (screen.getByPlaceholderText("e.g. TypeScript") as HTMLInputElement)
        .value,
    ).toBe("");
  });

  it("adds a project with optional fields trimmed to undefined", async () => {
    vi.mocked(api.createGraphParent).mockResolvedValue({
      id: "project_ui",
      name: "UI Kit",
    } as never);
    renderForm();

    changeKind("project");
    fireEvent.change(screen.getByPlaceholderText("e.g. XParth, resume-god"), {
      target: { value: "UI Kit" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Add project" }));

    await waitFor(() => {
      expect(api.createGraphParent).toHaveBeenCalledWith({
        kind: "project",
        name: "UI Kit",
        title: undefined,
        url: undefined,
        date_range: undefined,
      });
    });
    expect(await screen.findByText("Project added: UI Kit")).toBeDefined();
  });

  it("resolves achievement skills by label and rejects unknown ones", async () => {
    renderForm();

    changeKind("achievement");
    fireEvent.change(screen.getAllByRole("combobox")[1], {
      target: { value: "experience_acme" },
    });
    fireEvent.change(screen.getByPlaceholderText(/Cut p95 latency/), {
      target: { value: "Shipped the design system" },
    });
    fireEvent.change(screen.getByPlaceholderText("TypeScript, React"), {
      target: { value: "React, GhostSkill, react" },
    });

    fireEvent.click(screen.getByRole("button", { name: "Add achievement" }));
    expect(await screen.findByRole("alert")).toBeDefined();
    expect(screen.getByRole("alert").textContent).toContain(
      'Unknown skill: "GhostSkill"',
    );
    expect(api.createGraphAchievement).not.toHaveBeenCalled();

    fireEvent.change(screen.getByPlaceholderText("TypeScript, React"), {
      target: { value: "React, skill_react" },
    });
    vi.mocked(api.createGraphAchievement).mockResolvedValue({
      id: "achievement_1",
    } as never);
    fireEvent.click(screen.getByRole("button", { name: "Add achievement" }));

    await waitFor(() => {
      // Both the label and the id resolve to the same skill, deduplicated.
      expect(api.createGraphAchievement).toHaveBeenCalledWith({
        parent_id: "experience_acme",
        text: "Shipped the design system",
        skills: ["skill_react"],
        metrics: [],
      });
    });
    expect(
      await screen.findByText(
        "Achievement added: Shipped the design system → Acme",
      ),
    ).toBeDefined();
  });

  it("refuses an achievement without a parent", async () => {
    renderForm();
    changeKind("achievement");
    fireEvent.change(screen.getByPlaceholderText(/Cut p95 latency/), {
      target: { value: "Some work" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Add achievement" }));

    expect(await screen.findByRole("alert")).toBeDefined();
    expect(screen.getByRole("alert").textContent).toContain(
      "Pick where it belongs",
    );
  });

  it("shows API errors and keeps them out of the success state", async () => {
    vi.mocked(api.createGraphSkill).mockRejectedValue(
      new Error("name is required"),
    );
    renderForm();
    fireEvent.click(screen.getByRole("button", { name: "Add skill" }));
    // Empty name is blocked client-side.
    expect(api.createGraphSkill).not.toHaveBeenCalled();

    fireEvent.change(screen.getByPlaceholderText("e.g. TypeScript"), {
      target: { value: "React" },
    });
    vi.mocked(api.createGraphSkill).mockRejectedValue(
      new Error("duplicate skill"),
    );
    fireEvent.click(screen.getByRole("button", { name: "Add skill" }));
    expect(await screen.findByText("duplicate skill")).toBeDefined();
  });
});

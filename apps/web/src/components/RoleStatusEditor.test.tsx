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

import * as api from "../lib/api";
import RoleStatusEditor from "./RoleStatusEditor";

// Base UI's Select is a custom dropdown; a native select keeps this test
// focused on the editor's mutation behavior.
vi.mock("./SelectField", async (importOriginal) => {
  const original = await importOriginal<typeof import("./SelectField")>();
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

vi.mock("../lib/api", () => ({ patchRole: vi.fn() }));

afterEach(cleanup);

const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
});

function renderEditor() {
  return render(
    <QueryClientProvider client={queryClient}>
      <RoleStatusEditor roleId={7} status="wishlist" />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  queryClient.clear();
  vi.mocked(api.patchRole).mockReset();
});

describe("RoleStatusEditor", () => {
  it("patches the role when the status changes", async () => {
    vi.mocked(api.patchRole).mockResolvedValue({} as never);
    renderEditor();

    fireEvent.change(screen.getByRole("combobox"), {
      target: { value: "interview" },
    });

    await waitFor(() => {
      expect(api.patchRole).toHaveBeenCalledWith(7, { status: "interview" });
    });
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("shows an error when the patch fails", async () => {
    vi.mocked(api.patchRole).mockRejectedValue(new Error("boom"));
    renderEditor();

    fireEvent.change(screen.getByRole("combobox"), {
      target: { value: "offer" },
    });

    await waitFor(() => {
      expect(screen.getByText("Error: boom")).toBeDefined();
    });
  });
});

// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";

import { currentTheme, toggleTheme } from "./theme";

beforeEach(() => {
  document.documentElement.classList.remove("dark");
  window.localStorage.removeItem("rg-theme");
  vi.restoreAllMocks();
});

describe("theme", () => {
  it("toggles light to dark and persists the choice", () => {
    expect(currentTheme()).toBe("light");
    const next = toggleTheme();
    expect(next).toBe("dark");
    expect(currentTheme()).toBe("dark");
    expect(window.localStorage.getItem("rg-theme")).toBe("dark");
    expect(toggleTheme()).toBe("light");
    expect(window.localStorage.getItem("rg-theme")).toBe("light");
  });

  it("still switches for the current visit when storage is disabled", () => {
    vi.spyOn(window.localStorage, "setItem").mockImplementation(() => {
      throw new Error("SecurityError");
    });
    expect(toggleTheme()).toBe("dark");
    expect(currentTheme()).toBe("dark");
  });
});

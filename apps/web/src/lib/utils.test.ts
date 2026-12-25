import { describe, expect, it } from "vitest";

import { cn } from "./utils";

describe("cn", () => {
  it("joins truthy class names and resolves conflicts", () => {
    expect(cn("a", false && "b", "c")).toBe("a c");
    expect(cn("px-2", "px-4")).toBe("px-4");
  });
});

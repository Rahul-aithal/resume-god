import "reflect-metadata";

import { plainToInstance } from "class-transformer";
import { describe, expect, it } from "bun:test";

import { EnvironmentVariables } from "../src/config/environment";
import { validate } from "../src/config/validate";

describe("validate (bootstrap env contract)", () => {
  it("applies defaults to an empty environment", () => {
    const env = validate({});
    expect(env.NODE_ENV).toBe("development");
    expect(env.PORT).toBe(3000);
    expect(env.DATABASE_URL).toContain("localhost:5432");
    expect(env.AUTH_TRUSTED_ORIGINS).toEqual([]);
    expect(env.RESUME_GOD_LLM_ORDER).toEqual([]);
    expect(env.GLM_MODEL).toBe("glm-4.6");
    expect(env.OPENAI_MODEL).toBe("gpt-4.1");
    expect(env.PIPELINE_UPSTREAM).toBe("http://localhost:8000");
  });

  it("splits and trims list variables", () => {
    const env = validate({
      AUTH_TRUSTED_ORIGINS: " http://a.com , http://b.com , , ",
      RESUME_GOD_LLM_ORDER: " GLM , OpenAI ",
      OUTPUTS_DIR: "  /data/outputs  ",
    });
    expect(env.AUTH_TRUSTED_ORIGINS).toEqual(["http://a.com", "http://b.com"]);
    expect(env.RESUME_GOD_LLM_ORDER).toEqual(["glm", "openai"]);
    expect(env.OUTPUTS_DIR).toBe("/data/outputs");
  });

  it("coerces a string port into a number", () => {
    expect(validate({ PORT: "8080" }).PORT).toBe(8080);
  });

  it("rejects invalid environments with every violation", () => {
    expect(() => validate({ PORT: "70000" })).toThrow();
    expect(() => validate({ PORT: "not-a-port" })).toThrow();
    expect(() => validate({ NODE_ENV: "staging" })).toThrow();
    expect(() => validate({} as Record<string, unknown>)).not.toThrow();
  });
});

describe("transform fallbacks", () => {
  it("turns non-string list values into empty arrays", () => {
    // Transform functions only ever see their own property; a non-string
    // value (e.g. an array smuggled through a config source) yields [].
    const env = plainToInstance(EnvironmentVariables, {
      AUTH_TRUSTED_ORIGINS: ["http://x.com"],
      RESUME_GOD_LLM_ORDER: ["glm"],
    });
    expect(env.AUTH_TRUSTED_ORIGINS).toEqual([]);
    expect(env.RESUME_GOD_LLM_ORDER).toEqual([]);
  });

  it("passes non-string scalars through trim untouched", () => {
    const env = plainToInstance(EnvironmentVariables, {
      OUTPUTS_DIR: 42,
    } as unknown as Partial<EnvironmentVariables>);
    expect(env.OUTPUTS_DIR as unknown).toBe(42);
  });
});

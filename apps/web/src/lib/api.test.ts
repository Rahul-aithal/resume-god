// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  ApiError,
  fetchDashboard,
  graphSearch,
  logout,
  postRenderDocx,
} from "./api";

const originalFetch = globalThis.fetch;

function okResponse(body: unknown) {
  return new Response(JSON.stringify(body), { status: 200 });
}

function errorResponse(status: number, body: unknown, statusText = "Error") {
  return new Response(JSON.stringify(body), { status, statusText });
}

beforeEach(() => {
  vi.restoreAllMocks();
});

afterEach(() => {
  globalThis.fetch = originalFetch;
});

describe("request wrapper", () => {
  it("prefixes every path with /api and parses the body", async () => {
    const fetchMock = vi.fn().mockResolvedValue(okResponse({ roles: [] }));
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const data = await fetchDashboard();
    expect(data).toEqual({ roles: [] });
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("/api/dashboard");
    expect(init.headers).toMatchObject({
      "Content-Type": "application/json",
    });
  });

  it("throws ApiError with the server's message string", async () => {
    globalThis.fetch = vi
      .fn()
      .mockResolvedValue(
        errorResponse(400, { message: "name is required" }),
      ) as unknown as typeof fetch;

    const error = (await fetchDashboard().catch((err) => err)) as ApiError;
    expect(error).toBeInstanceOf(ApiError);
    expect(error.status).toBe(400);
    expect(error.message).toBe("name is required");
  });

  it("joins class-validator message arrays", async () => {
    globalThis.fetch = vi.fn().mockResolvedValue(
      errorResponse(400, {
        message: [
          { msg: "title must be a string" },
          { msg: "company_id must be a number" },
        ],
      }),
    ) as unknown as typeof fetch;

    const error = (await fetchDashboard().catch((err) => err)) as ApiError;
    expect(error.message).toBe(
      "title must be a string; company_id must be a number",
    );
  });

  it("accepts plain strings inside message arrays and the legacy detail field", async () => {
    globalThis.fetch = vi
      .fn()
      .mockResolvedValue(
        errorResponse(409, { message: ["duplicate", { other: 1 }] }),
      ) as unknown as typeof fetch;
    const arrayError = (await fetchDashboard().catch((err) => err)) as ApiError;
    expect(arrayError.message).toBe('duplicate; {"other":1}');

    globalThis.fetch = vi
      .fn()
      .mockResolvedValue(
        errorResponse(409, { detail: "conflict" }),
      ) as unknown as typeof fetch;
    const detailError = (await fetchDashboard().catch(
      (err) => err,
    )) as ApiError;
    expect(detailError.message).toBe("conflict");
  });

  it("falls back to statusText when the error body is not JSON", async () => {
    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response("<html>bad gateway</html>", {
        status: 502,
        statusText: "Bad Gateway",
      }),
    ) as unknown as typeof fetch;

    const error = (await fetchDashboard().catch((err) => err)) as ApiError;
    expect(error.status).toBe(502);
    expect(error.message).toBe("Bad Gateway");
  });

  it("announces 401s on app routes but not on auth routes", async () => {
    const events: string[] = [];
    window.addEventListener("resume-god:unauthorized", () => {
      events.push("unauthorized");
    });

    globalThis.fetch = vi
      .fn()
      .mockResolvedValue(
        errorResponse(401, { message: "expired" }),
      ) as unknown as typeof fetch;
    await fetchDashboard().catch(() => undefined);
    expect(events).toEqual(["unauthorized"]);

    globalThis.fetch = vi
      .fn()
      .mockResolvedValue(
        errorResponse(401, { message: "expired" }),
      ) as unknown as typeof fetch;
    await logout();
    expect(events).toEqual(["unauthorized"]);
    // logout posts without expecting a parseable body.
    const [url, init] = (globalThis.fetch as ReturnType<typeof vi.fn>).mock
      .calls[0] as [string, RequestInit];
    expect(url).toBe("/api/auth/logout");
    expect(init.method).toBe("POST");
  });
});

describe("graphSearch", () => {
  it("encodes the query and limit", async () => {
    const fetchMock = vi.fn().mockResolvedValue(okResponse({ results: [] }));
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    await graphSearch("react developer", 8);
    const [url] = fetchMock.mock.calls[0] as [string];
    expect(url).toBe(
      `/api/graph/search?${new URLSearchParams({
        q: "react developer",
        limit: "8",
      }).toString()}`,
    );
  });
});

describe("postRenderDocx", () => {
  it("returns the blob on success", async () => {
    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response("binary", {
        status: 200,
        headers: { "content-type": "application/vnd.wordprocessingml" },
      }),
    ) as unknown as typeof fetch;

    const blob = await postRenderDocx({ version: 1 } as never);
    expect(blob).toBeInstanceOf(Blob);
    const [url, init] = (globalThis.fetch as ReturnType<typeof vi.fn>).mock
      .calls[0] as [string, RequestInit];
    expect(url).toBe("/api/render/docx");
    expect(init.method).toBe("POST");
    expect(JSON.parse(String(init.body))).toEqual({
      resume_data: { version: 1 },
    });
  });

  it("throws ApiError with statusText when rendering fails", async () => {
    globalThis.fetch = vi
      .fn()
      .mockResolvedValue(
        new Response("{}", { status: 422, statusText: "Unprocessable" }),
      ) as unknown as typeof fetch;

    const error = (await postRenderDocx({} as never).catch(
      (err) => err,
    )) as ApiError;
    expect(error).toBeInstanceOf(ApiError);
    expect(error.status).toBe(422);
    expect(error.message).toBe("Unprocessable");
  });
});

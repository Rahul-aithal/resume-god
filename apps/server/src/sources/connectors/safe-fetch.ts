import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

import {
  FETCH_MAX_BYTES,
  FETCH_MAX_REDIRECTS,
  FETCH_TIMEOUT_MS,
  FETCH_USER_AGENT,
} from "../constants/sources.constants";

export class UnsafeUrlError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UnsafeUrlError";
  }
}

function ipv4Private(address: string): boolean {
  const [a, b] = address.split(".").map(Number);
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 198 && (b === 18 || b === 19)) ||
    a >= 224
  );
}

/** Loopback, private, link-local, and other addresses that aren't the internet. */
export function isPrivateAddress(address: string): boolean {
  const version = isIP(address);
  if (version === 4) return ipv4Private(address);
  if (version !== 6) return true;
  const lower = address.toLowerCase();
  const mapped = lower.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (mapped) return ipv4Private(mapped[1]);
  return (
    lower === "::" ||
    lower === "::1" ||
    lower.startsWith("fc") ||
    lower.startsWith("fd") ||
    /^fe[89ab]/.test(lower) ||
    lower.startsWith("ff")
  );
}

/** Throws unless the URL is http(s) on a default port and resolves publicly. */
export async function assertPublicUrl(url: URL): Promise<void> {
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    throw new UnsafeUrlError(`Only http and https links work: ${url.href}`);
  }
  if (url.username || url.password) {
    throw new UnsafeUrlError("Links with a username or password don't work.");
  }
  if (url.port && url.port !== "80" && url.port !== "443") {
    throw new UnsafeUrlError(`Links on port ${url.port} don't work.`);
  }
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (host === "localhost" || host.endsWith(".localhost")) {
    throw new UnsafeUrlError("Links to this server's own network don't work.");
  }
  const addresses = isIP(host)
    ? [host]
    : (await lookup(host, { all: true }).catch(() => [])).map(
        (entry) => entry.address,
      );
  if (addresses.length === 0) {
    throw new UnsafeUrlError(`Couldn't find ${host}.`);
  }
  if (addresses.some(isPrivateAddress)) {
    throw new UnsafeUrlError("Links to private networks don't work.");
  }
}

/**
 * fetch for user-supplied URLs: public addresses only (checked again on every
 * redirect), a timeout, and a size cap on the body.
 */
export async function safeFetch(
  input: string,
  init: RequestInit = {},
): Promise<Response> {
  let url = new URL(input);
  for (let hop = 0; hop <= FETCH_MAX_REDIRECTS; hop += 1) {
    await assertPublicUrl(url);
    const response = await fetch(url, {
      ...init,
      redirect: "manual",
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      headers: { "user-agent": FETCH_USER_AGENT, ...(init.headers ?? {}) },
    });
    const location = response.headers.get("location");
    if (response.status >= 300 && response.status < 400 && location) {
      url = new URL(location, url);
      continue;
    }
    return capped(response);
  }
  throw new UnsafeUrlError(`Too many redirects from ${input}.`);
}

/** The same response, its body cut off after FETCH_MAX_BYTES. */
async function capped(response: Response): Promise<Response> {
  if (!response.body) return response;
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > FETCH_MAX_BYTES) {
      await reader.cancel();
      throw new UnsafeUrlError("That page is too large to read.");
    }
    chunks.push(value);
  }
  return new Response(Buffer.concat(chunks), {
    status: response.status,
    statusText: response.statusText,
    headers: response.headers,
  });
}

/** JSON from a fetch, or an error naming the service and status. */
export async function fetchJson<T>(
  fetcher: (url: string, init?: RequestInit) => Promise<Response>,
  url: string,
  service: string,
  init?: RequestInit,
): Promise<T> {
  const response = await fetcher(url, init);
  if (response.status === 404) {
    throw new Error(`${service} has no account by that name.`);
  }
  if (response.status === 403 || response.status === 429) {
    throw new Error(`${service} is rate limiting requests. Try again later.`);
  }
  if (!response.ok) {
    throw new Error(`${service} answered ${response.status}.`);
  }
  return (await response.json()) as T;
}

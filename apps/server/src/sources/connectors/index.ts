import { BadRequestException } from "@nestjs/common";

import {
  LINKEDIN_EXPORT_HANDLE,
  type SourceKind,
} from "../constants/sources.constants";
import { fetchHuggingFace, fetchStackOverflow } from "./community";
import { fetchWebsite, fetchYoutube } from "./feed";
import { fetchGithub } from "./github";
import type { ConnectorContext, ConnectorResult } from "./types";

const USERNAME = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,62}$/;

function bad(message: string): never {
  throw new BadRequestException(message);
}

/** A username typed bare, with an @, or as a profile link on `host`. */
function username(input: string, host: RegExp, label: string): string {
  let value = input.trim().replace(/^@/, "");
  const link = value.match(
    /^(?:https?:\/\/)?([^/]+)\/(?:u\/|users\/)?@?([^/?#]+)/,
  );
  if (link && host.test(link[1])) value = link[2];
  if (!USERNAME.test(value)) bad(`That doesn't look like a ${label} username.`);
  return value;
}

function httpUrl(input: string, label: string): string {
  const value = /^https?:\/\//i.test(input.trim())
    ? input.trim()
    : `https://${input.trim()}`;
  try {
    const url = new URL(value);
    if (!url.hostname.includes(".")) throw new Error();
    return url.href;
  } catch {
    return bad(`That doesn't look like a ${label} link.`);
  }
}

/** The stored form of what the user typed, so the same account isn't added twice. */
export function normalizeHandle(kind: SourceKind, input: string): string {
  switch (kind) {
    case "github":
      return username(input, /(^|\.)github\.com$/i, "GitHub").toLowerCase();
    case "huggingface":
      return username(input, /(^|\.)huggingface\.co$/i, "Hugging Face");
    case "x":
      return username(input, /(^|\.)(x|twitter)\.com$/i, "X").toLowerCase();
    case "stackoverflow": {
      const id = input.trim().match(/(?:users\/)?(\d{1,10})(?:\/|$)/)?.[1];
      if (!id) bad("Use your Stack Overflow profile link or numeric user id.");
      return id;
    }
    case "website":
      return httpUrl(input, "website");
    case "youtube": {
      const url = httpUrl(input, "YouTube");
      if (!/(^|\.)youtube\.com$/i.test(new URL(url).hostname)) {
        bad("Use a youtube.com channel link, such as youtube.com/@name.");
      }
      return url;
    }
    case "linkedin":
      return LINKEDIN_EXPORT_HANDLE;
    case "note": {
      const label = input.trim();
      if (!label) bad("Give the note a name.");
      return label;
    }
  }
}

/** A link to the account itself, for display. */
export function sourceUrl(kind: SourceKind, handle: string): string {
  switch (kind) {
    case "github":
      return `https://github.com/${handle}`;
    case "huggingface":
      return `https://huggingface.co/${handle}`;
    case "x":
      return `https://x.com/${handle}`;
    case "stackoverflow":
      return `https://stackoverflow.com/users/${handle}`;
    case "website":
    case "youtube":
      return handle;
    case "linkedin":
    case "note":
      return "";
  }
}

/** Reads a source the server can fetch. Upload and paste kinds have no fetch. */
export function runConnector(
  kind: SourceKind,
  handle: string,
  context: ConnectorContext,
): Promise<ConnectorResult> | null {
  switch (kind) {
    case "github":
      return fetchGithub(handle, context);
    case "website":
      return fetchWebsite(handle, context);
    case "youtube":
      return fetchYoutube(handle, context);
    case "huggingface":
      return fetchHuggingFace(handle, context);
    case "stackoverflow":
      return fetchStackOverflow(handle, context);
    default:
      return null;
  }
}

import { FEED_MAX_ITEMS } from "../constants/sources.constants";
import { clip, decodeEntities, shortHash, stripHtml } from "./text";
import type { ConnectorContext, ConnectorResult, EvidenceDraft } from "./types";

interface FeedItem {
  title: string;
  url: string;
  body: string;
  date: string;
}

function tag(xml: string, name: string): string {
  const match = xml.match(
    new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, "i"),
  );
  return match ? stripHtml(decodeEntities(match[1])) : "";
}

function attribute(element: string, name: string): string {
  const match = element.match(
    new RegExp(`\\s${name}\\s*=\\s*["']([^"']*)["']`, "i"),
  );
  return match ? decodeEntities(match[1]) : "";
}

function isoDate(value: string): string {
  const time = Date.parse(value);
  return Number.isNaN(time) ? value : new Date(time).toISOString().slice(0, 10);
}

export function looksLikeFeed(text: string): boolean {
  return /<(rss|feed|rdf:RDF)[\s>]/i.test(text.slice(0, 2_000));
}

/** RSS 2.0, Atom, and YouTube's Atom (media:description) items. */
export function parseFeed(xml: string): { title: string; items: FeedItem[] } {
  const blocks = [
    ...xml.matchAll(/<(item|entry)(?:\s[^>]*)?>([\s\S]*?)<\/\1>/gi),
  ].map((match) => match[2]);
  const head = xml.split(/<(?:item|entry)[\s>]/i)[0];
  const items = blocks.slice(0, FEED_MAX_ITEMS).map((block) => {
    const link =
      tag(block, "link") ||
      attribute(
        block.match(/<link\b[^>]*rel=["']alternate["'][^>]*>/i)?.[0] ??
          block.match(/<link\b[^>]*>/i)?.[0] ??
          "",
        "href",
      );
    return {
      title: tag(block, "title") || "Untitled",
      url: link.trim(),
      body: clip(
        tag(block, "content:encoded") ||
          tag(block, "content") ||
          tag(block, "media:description") ||
          tag(block, "description") ||
          tag(block, "summary"),
      ),
      date: isoDate(
        tag(block, "pubDate") ||
          tag(block, "published") ||
          tag(block, "updated"),
      ),
    };
  });
  return { title: tag(head, "title"), items };
}

/** <link rel="alternate" type="application/rss+xml" href="..."> on a page. */
export function discoverFeed(html: string, base: URL): URL | null {
  for (const match of html.matchAll(/<link\b[^>]*>/gi)) {
    const element = match[0];
    if (!/rel=["'][^"']*alternate/i.test(element)) continue;
    if (!/type=["']application\/(rss|atom)\+xml["']/i.test(element)) continue;
    const href = attribute(element, "href");
    if (href) {
      try {
        return new URL(href, base);
      } catch {
        continue;
      }
    }
  }
  return null;
}

function feedEvidence(items: FeedItem[], kind: string): EvidenceDraft[] {
  return items.map((item) => ({
    externalId: `${kind}:${shortHash(item.url || item.title)}`,
    kind,
    title: item.title,
    url: item.url,
    body: item.body,
    occurredAt: item.date,
    data: {},
  }));
}

/**
 * A blog or personal site: its feed when it has one (posts become evidence),
 * and the page itself.
 */
export async function fetchWebsite(
  address: string,
  context: ConnectorContext,
): Promise<ConnectorResult> {
  const url = new URL(address);
  const response = await context.fetch(url.href);
  if (!response.ok) throw new Error(`${url.host} answered ${response.status}.`);
  const text = await response.text();
  const evidence: EvidenceDraft[] = [];
  const warnings: string[] = [];

  if (looksLikeFeed(text)) {
    evidence.push(...feedEvidence(parseFeed(text).items, "post"));
  } else {
    const title = stripHtml(
      text.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? "",
    );
    const description = attribute(
      text.match(/<meta\b[^>]*name=["']description["'][^>]*>/i)?.[0] ?? "",
      "content",
    );
    const body = stripHtml(
      text.match(/<body[^>]*>([\s\S]*)<\/body>/i)?.[1] ?? text,
    );
    evidence.push({
      externalId: `page:${shortHash(url.href)}`,
      kind: "page",
      title: title || url.host,
      url: url.href,
      body: clip([description, body].filter(Boolean).join("\n\n")),
      occurredAt: "",
      data: {},
    });
    const feedUrl = discoverFeed(text, url);
    if (feedUrl) {
      try {
        const feed = await context.fetch(feedUrl.href);
        if (feed.ok) {
          evidence.push(
            ...feedEvidence(parseFeed(await feed.text()).items, "post"),
          );
        }
      } catch (error) {
        warnings.push(`Couldn't read the feed: ${(error as Error).message}`);
      }
    }
  }

  return {
    evidence,
    // Posts are prose: skills and achievements come from the LLM, grounded.
    suggestions: [
      {
        type: "contact",
        key: "contact:personal_site",
        payload: { field: "personal_site", value: url.origin },
        evidence: evidence[0] ? [evidence[0].externalId] : [],
      },
    ],
    warnings,
  };
}

/** Channel id from a channel URL, or from the page of an @handle. */
async function youtubeChannelId(
  address: string,
  context: ConnectorContext,
): Promise<string> {
  const direct = address.match(/\/channel\/(UC[\w-]{22})/);
  if (direct) return direct[1];
  const response = await context.fetch(address);
  if (!response.ok) throw new Error(`YouTube answered ${response.status}.`);
  const html = await response.text();
  const found =
    html.match(
      /<link rel="canonical" href="https:\/\/www\.youtube\.com\/channel\/(UC[\w-]{22})"/,
    ) ?? html.match(/"(?:channelId|externalId)":"(UC[\w-]{22})"/);
  if (!found) throw new Error("Couldn't find a YouTube channel at that link.");
  return found[1];
}

export async function fetchYoutube(
  address: string,
  context: ConnectorContext,
): Promise<ConnectorResult> {
  const channelId = await youtubeChannelId(address, context);
  const response = await context.fetch(
    `https://www.youtube.com/feeds/videos.xml?channel_id=${channelId}`,
  );
  if (!response.ok) throw new Error(`YouTube answered ${response.status}.`);
  const feed = parseFeed(await response.text());
  return {
    evidence: feedEvidence(feed.items, "video"),
    suggestions: [],
    warnings: [],
  };
}

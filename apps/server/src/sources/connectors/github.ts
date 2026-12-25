import {
  GITHUB_API,
  GITHUB_LANGUAGES_PER_REPO,
  GITHUB_MAX_READMES,
  GITHUB_MAX_REPOS,
  GITHUB_MIN_METRIC,
} from "../constants/sources.constants";
import { fetchJson } from "./safe-fetch";
import {
  achievementSuggestion,
  clip,
  mergeSuggestions,
  parentSuggestion,
  skillFromSlug,
  skillSuggestion,
} from "./text";
import type {
  ConnectorContext,
  ConnectorResult,
  EvidenceDraft,
  ParentPayload,
  SuggestionDraft,
} from "./types";

interface GithubUser {
  login: string;
  name: string | null;
  bio: string | null;
  blog: string | null;
  location: string | null;
  html_url: string;
  public_repos: number;
  followers: number;
  created_at: string;
}

interface GithubRepo {
  name: string;
  full_name: string;
  html_url: string;
  description: string | null;
  fork: boolean;
  archived: boolean;
  stargazers_count: number;
  forks_count: number;
  language: string | null;
  topics?: string[];
  homepage: string | null;
  created_at: string;
  pushed_at: string;
}

const year = (iso: string) => (iso ? iso.slice(0, 4) : "");

/** Topics that are labels for the repo rather than skills. */
function topicSkill(topic: string): string | null {
  if (
    topic.length < 2 ||
    /^(hacktoberfest|awesome|.*-list|good-first-issue)$/.test(topic)
  ) {
    return null;
  }
  return skillFromSlug(topic);
}

export async function fetchGithub(
  username: string,
  context: ConnectorContext,
): Promise<ConnectorResult> {
  const headers: Record<string, string> = {
    accept: "application/vnd.github+json",
    "x-github-api-version": "2022-11-28",
  };
  if (context.githubToken)
    headers.authorization = `Bearer ${context.githubToken}`;
  const api = <T>(path: string) =>
    fetchJson<T>(context.fetch, `${GITHUB_API}${path}`, "GitHub", { headers });

  const user = await api<GithubUser>(`/users/${encodeURIComponent(username)}`);
  const repos = await api<GithubRepo[]>(
    `/users/${encodeURIComponent(username)}/repos?per_page=100&type=owner&sort=pushed`,
  );
  const own = repos
    .filter((repo) => !repo.fork && !repo.archived)
    .sort(
      (a, b) =>
        b.stargazers_count - a.stargazers_count ||
        b.pushed_at.localeCompare(a.pushed_at),
    )
    .slice(0, GITHUB_MAX_REPOS);

  const evidence: EvidenceDraft[] = [];
  const suggestions: SuggestionDraft[] = [];
  const warnings: string[] = [];

  evidence.push({
    externalId: `user:${user.login}`,
    kind: "profile",
    title: `${user.name ?? user.login} on GitHub`,
    url: user.html_url,
    body: [
      user.bio ?? "",
      `Public repositories: ${user.public_repos}`,
      `Followers: ${user.followers}`,
      `Joined: ${year(user.created_at)}`,
    ]
      .filter(Boolean)
      .join("\n"),
    occurredAt: user.created_at.slice(0, 10),
    data: { followers: user.followers, public_repos: user.public_repos },
  });
  suggestions.push({
    type: "contact",
    key: "contact:github",
    payload: { field: "github", value: user.html_url },
    evidence: [`user:${user.login}`],
  });
  if (user.location) {
    suggestions.push({
      type: "contact",
      key: "contact:location",
      payload: { field: "location", value: user.location },
      evidence: [`user:${user.login}`],
    });
  }
  if (user.blog) {
    const site = /^https?:\/\//.test(user.blog)
      ? user.blog
      : `https://${user.blog}`;
    suggestions.push({
      type: "contact",
      key: "contact:personal_site",
      payload: { field: "personal_site", value: site },
      evidence: [`user:${user.login}`],
    });
  }

  for (const [index, repo] of own.entries()) {
    const externalId = `repo:${repo.full_name}`;
    let languages: string[] = repo.language ? [repo.language] : [];
    try {
      const bytes = await api<Record<string, number>>(
        `/repos/${repo.full_name}/languages`,
      );
      const ranked = Object.entries(bytes)
        .sort((a, b) => b[1] - a[1])
        .slice(0, GITHUB_LANGUAGES_PER_REPO)
        .map(([name]) => name);
      if (ranked.length > 0) languages = ranked;
    } catch (error) {
      warnings.push(`Languages for ${repo.name}: ${(error as Error).message}`);
    }

    let readme = "";
    if (index < GITHUB_MAX_READMES) {
      const response = await context
        .fetch(`${GITHUB_API}/repos/${repo.full_name}/readme`, {
          headers: { ...headers, accept: "application/vnd.github.raw+json" },
        })
        .catch(() => null);
      if (response?.ok) readme = await response.text();
    }

    const topics = (repo.topics ?? [])
      .map(topicSkill)
      .filter((topic): topic is string => topic !== null);
    const skills = [...new Set([...languages, ...topics])];

    evidence.push({
      externalId,
      kind: "repository",
      title: repo.full_name,
      url: repo.html_url,
      body: clip(
        [
          repo.description ?? "",
          `Stars: ${repo.stargazers_count}`,
          `Forks: ${repo.forks_count}`,
          languages.length ? `Languages: ${languages.join(", ")}` : "",
          topics.length ? `Topics: ${topics.join(", ")}` : "",
          readme ? `README:\n${readme}` : "",
        ]
          .filter(Boolean)
          .join("\n"),
      ),
      occurredAt: repo.pushed_at.slice(0, 10),
      data: {
        stars: repo.stargazers_count,
        forks: repo.forks_count,
        languages,
        topics: repo.topics ?? [],
      },
    });

    const parent: ParentPayload = {
      kind: "project",
      name: repo.name,
      title: "",
      url: repo.homepage || repo.html_url,
      date_range: `${year(repo.created_at)} – ${year(repo.pushed_at)}`.replace(
        /^(\d{4}) – \1$/,
        "$1",
      ),
    };
    const project = parentSuggestion(parent, [
      externalId,
    ]) as SuggestionDraft & {
      payload: ParentPayload;
    };
    suggestions.push(project);
    for (const skill of skills) {
      suggestions.push(skillSuggestion(skill, [externalId]));
    }

    if (repo.description) {
      const metrics: string[] = [];
      if (repo.stargazers_count >= GITHUB_MIN_METRIC) {
        metrics.push(`${repo.stargazers_count} GitHub stars`);
      }
      if (repo.forks_count >= GITHUB_MIN_METRIC) {
        metrics.push(`${repo.forks_count} forks`);
      }
      suggestions.push(
        achievementSuggestion(
          project,
          {
            text: `Built ${repo.name}: ${repo.description.trim().replace(/\.$/, "")}`,
            metrics,
            skills,
          },
          [externalId],
        ),
      );
    }
  }

  return { evidence, suggestions: mergeSuggestions(suggestions), warnings };
}

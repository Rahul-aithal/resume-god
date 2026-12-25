import type {
  ApiKeyStatus,
  ApplicationHistoryEntry,
  AuthProvidersInfo,
  Company,
  DeviceAccount,
  CompanyDetail,
  CompanyInput,
  DashboardSummary,
  MeInfo,
  PlanJson,
  Profile,
  ProfileCardUpdate,
  ProfileSource,
  SourceKind,
  SuggestionDecision,
  SuggestionEdit,
  SuggestionStatus,
  SuggestionsResponse,
  GraphAchievement,
  GraphImportResult,
  GraphParent,
  GraphProjection,
  GraphReviewState,
  GraphSearchResponse,
  GraphSkill,
  ProvidersStatus,
  ReviewResponse,
  Role,
  RoleHistoryResponse,
  RoleInput,
  RolePatch,
  TailorJob,
  TailorJobDetail,
  TailorJobRequest,
  UserSettings,
} from "@resume-god/api-client";
import { API_PREFIX } from "@resume-god/api-client";

export class ApiError extends Error {
  status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${API_PREFIX}${path}`, {
    headers: { "Content-Type": "application/json" },
    ...init,
  });
  if (!response.ok) {
    if (response.status === 401 && !path.startsWith("/auth/")) {
      window.dispatchEvent(new CustomEvent("resume-god:unauthorized"));
    }
    const detail = await response
      .json()
      .then((body) => {
        // Error shape: message (string or string[]), or legacy detail.
        const value = body.message ?? body.detail;
        if (typeof value === "string") return value;
        if (Array.isArray(value)) {
          return value
            .map((item) =>
              typeof item.msg === "string"
                ? item.msg
                : typeof item === "string"
                  ? item
                  : JSON.stringify(item),
            )
            .join("; ");
        }
        return response.statusText;
      })
      .catch(() => response.statusText);
    throw new ApiError(response.status, detail);
  }
  return response.json() as Promise<T>;
}

export function fetchProviders(): Promise<ProvidersStatus> {
  return request<ProvidersStatus>("/providers");
}

export function fetchMe(): Promise<MeInfo> {
  return request<MeInfo>("/auth/me");
}

export function fetchAuthProviders(): Promise<AuthProvidersInfo> {
  return request<AuthProvidersInfo>("/auth/providers");
}

export async function logout(): Promise<void> {
  await fetch(`${API_PREFIX}/auth/logout`, { method: "POST" });
}

export function fetchAccounts(): Promise<{ accounts: DeviceAccount[] }> {
  return request<{ accounts: DeviceAccount[] }>("/auth/accounts");
}

export function switchAccount(userId: string): Promise<{ status: string }> {
  return request<{ status: string }>("/auth/accounts/switch", {
    method: "POST",
    body: JSON.stringify({ user_id: userId }),
  });
}

export function createTailorJob(input: TailorJobRequest): Promise<TailorJob> {
  return request<TailorJob>("/tailor/jobs", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

/** Without a request, the failed job runs again with the input it had. */
export function retryTailorJob(
  id: string,
  edited?: TailorJobRequest,
): Promise<TailorJob> {
  return request<TailorJob>(`/tailor/jobs/${id}/retry`, {
    method: "POST",
    body: JSON.stringify({ request: edited }),
  });
}

export function fetchTailorJobs(): Promise<{ jobs: TailorJob[] }> {
  return request<{ jobs: TailorJob[] }>("/tailor/jobs");
}

export function fetchTailorJob(id: string): Promise<TailorJobDetail> {
  return request<TailorJobDetail>(`/tailor/jobs/${id}`);
}

export function postReview(
  plan: PlanJson,
  rewrittenText: Record<string, string>,
  summary?: string,
  font?: string,
  jobId?: string,
): Promise<ReviewResponse> {
  return request<ReviewResponse>("/review", {
    method: "POST",
    body: JSON.stringify({
      plan,
      edits: { rewritten_text: rewrittenText, summary },
      font,
      job_id: jobId,
    }),
  });
}

export async function postRender(resumeData: PlanJson): Promise<Blob> {
  const response = await fetch(`${API_PREFIX}/render`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ resume_data: resumeData }),
  });
  if (!response.ok) {
    const detail = await response
      .json()
      .then((body) => body.message ?? body.detail ?? response.statusText)
      .catch(() => response.statusText);
    throw new ApiError(response.status, detail);
  }
  return response.blob();
}

export async function postRenderDocx(resumeData: PlanJson): Promise<Blob> {
  const response = await fetch(`${API_PREFIX}/render/docx`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ resume_data: resumeData }),
  });
  if (!response.ok) throw new ApiError(response.status, response.statusText);
  return response.blob();
}

export function fetchDashboard(): Promise<DashboardSummary> {
  return request<DashboardSummary>("/dashboard");
}

export function fetchCompanies(): Promise<{ companies: Company[] }> {
  return request<{ companies: Company[] }>("/companies");
}

export function fetchCompany(id: number): Promise<CompanyDetail> {
  return request<CompanyDetail>(`/companies/${id}`);
}

export function createCompany(body: CompanyInput): Promise<Company> {
  return request<Company>("/companies", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export function fetchRoles(options?: {
  companyId?: number;
  status?: string;
}): Promise<{ roles: Role[] }> {
  const params = new URLSearchParams();
  if (options?.companyId != null)
    params.set("company_id", String(options.companyId));
  if (options?.status) params.set("status", options.status);
  const query = params.toString();
  return request<{ roles: Role[] }>(`/roles${query ? `?${query}` : ""}`);
}

export function createRole(body: RoleInput): Promise<Role> {
  return request<Role>("/roles", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export function patchRole(id: number, body: RolePatch): Promise<Role> {
  return request<Role>(`/roles/${id}`, {
    method: "PATCH",
    body: JSON.stringify(body),
  });
}

export function fetchRoleHistory(id: number): Promise<RoleHistoryResponse> {
  return request<RoleHistoryResponse>(`/roles/${id}/history`);
}

export function fetchSettings(): Promise<UserSettings> {
  return request<UserSettings>("/settings");
}

export function updateSettings(
  body: Partial<UserSettings>,
): Promise<UserSettings> {
  return request<UserSettings>("/settings", {
    method: "PUT",
    body: JSON.stringify(body),
  });
}

export function fetchApiKeys(): Promise<{ keys: ApiKeyStatus[] }> {
  return request<{ keys: ApiKeyStatus[] }>("/settings/api-keys");
}

export function saveApiKey(
  provider: string,
  apiKey: string,
): Promise<{ keys: ApiKeyStatus[] }> {
  return request<{ keys: ApiKeyStatus[] }>(`/settings/api-keys/${provider}`, {
    method: "PUT",
    body: JSON.stringify({ api_key: apiKey }),
  });
}

export function deleteApiKey(
  provider: string,
): Promise<{ keys: ApiKeyStatus[] }> {
  return request<{ keys: ApiKeyStatus[] }>(`/settings/api-keys/${provider}`, {
    method: "DELETE",
  });
}

// ---- Knowledge graph ----

export function fetchGraph(): Promise<GraphProjection> {
  return request<GraphProjection>("/graph");
}

export function graphSearch(
  q: string,
  limit = 5,
): Promise<GraphSearchResponse> {
  const params = new URLSearchParams({ q, limit: String(limit) });
  return request<GraphSearchResponse>(`/graph/search?${params}`);
}

export function createGraphSkill(body: {
  name: string;
  category?: string;
  aliases?: string[];
}): Promise<GraphSkill> {
  return request<GraphSkill>("/graph/skills", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export function fetchGraphSkill(id: string): Promise<GraphSkill> {
  return request<GraphSkill>(`/graph/skills/${id}`);
}

export function fetchGraphAchievement(id: string): Promise<GraphAchievement> {
  return request<GraphAchievement>(`/graph/achievements/${id}`);
}

export function updateGraphSkill(
  id: string,
  body: { name?: string; category?: string; aliases?: string[] },
): Promise<GraphSkill> {
  return request<GraphSkill>(`/graph/skills/${id}`, {
    method: "PUT",
    body: JSON.stringify(body),
  });
}

export function deleteGraphSkill(id: string): Promise<{ status: string }> {
  return request<{ status: string }>(`/graph/skills/${id}`, {
    method: "DELETE",
  });
}

export function createGraphParent(body: {
  kind: "experience" | "project";
  name: string;
  title?: string;
  url?: string;
  date_range?: string;
}): Promise<GraphParent> {
  return request<GraphParent>("/graph/parents", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export function updateGraphParent(
  id: string,
  body: { name?: string; title?: string; url?: string; date_range?: string },
): Promise<GraphParent> {
  return request<GraphParent>(`/graph/parents/${id}`, {
    method: "PUT",
    body: JSON.stringify(body),
  });
}

export function deleteGraphParent(id: string): Promise<{ status: string }> {
  return request<{ status: string }>(`/graph/parents/${id}`, {
    method: "DELETE",
  });
}

export function createGraphAchievement(body: {
  parent_id: string;
  text: string;
  date_range?: string;
  skills?: string[];
  metrics?: string[];
}): Promise<GraphAchievement> {
  return request<GraphAchievement>("/graph/achievements", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export function updateGraphAchievement(
  id: string,
  body: {
    parent_id?: string;
    text?: string;
    date_range?: string;
    skills?: string[];
    metrics?: string[];
  },
): Promise<GraphAchievement> {
  return request<GraphAchievement>(`/graph/achievements/${id}`, {
    method: "PUT",
    body: JSON.stringify(body),
  });
}

export function deleteGraphAchievement(
  id: string,
): Promise<{ status: string }> {
  return request<{ status: string }>(`/graph/achievements/${id}`, {
    method: "DELETE",
  });
}

export function reviewGraph(): Promise<GraphReviewState> {
  return request<GraphReviewState>("/graph/review", { method: "POST" });
}

export function unreviewGraph(): Promise<GraphReviewState> {
  return request<GraphReviewState>("/graph/review", { method: "DELETE" });
}

export function importGraph(body: {
  format: "yaml" | "json";
  content: string;
  mode: "replace" | "merge";
}): Promise<GraphImportResult> {
  return request<GraphImportResult>("/graph/import", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export async function exportGraph(
  format: "yaml" | "json",
): Promise<{ format: string; content: unknown }> {
  return request<{ format: string; content: unknown }>(
    `/graph/export?format=${format}`,
  );
}

// ---- profile sources ----

export function fetchSources(): Promise<{ sources: ProfileSource[] }> {
  return request<{ sources: ProfileSource[] }>("/sources");
}

export function createSource(body: {
  kind: Exclude<SourceKind, "linkedin">;
  handle: string;
}): Promise<ProfileSource> {
  return request<ProfileSource>("/sources", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export function syncSource(id: number): Promise<ProfileSource> {
  return request<ProfileSource>(`/sources/${id}/sync`, { method: "POST" });
}

export function deleteSource(id: number): Promise<{ status: string }> {
  return request<{ status: string }>(`/sources/${id}`, { method: "DELETE" });
}

export function pasteIntoSource(
  id: number,
  items: Array<{ text: string; url?: string }>,
): Promise<ProfileSource> {
  return request<ProfileSource>(`/sources/${id}/paste`, {
    method: "POST",
    body: JSON.stringify({ items }),
  });
}

export function importLinkedIn(
  files: Array<{ name: string; text: string }>,
): Promise<ProfileSource> {
  return request<ProfileSource>("/sources/linkedin", {
    method: "POST",
    body: JSON.stringify({ files }),
  });
}

export function fetchSuggestions(
  status: SuggestionStatus = "pending",
): Promise<SuggestionsResponse> {
  return request<SuggestionsResponse>(`/sources/suggestions?status=${status}`);
}

export function acceptSuggestion(
  id: string,
  edit?: SuggestionEdit,
): Promise<SuggestionDecision> {
  return request<SuggestionDecision>(`/sources/suggestions/${id}/accept`, {
    method: "POST",
    body: JSON.stringify(edit ? { edit } : {}),
  });
}

export function rejectSuggestion(id: string): Promise<SuggestionDecision> {
  return request<SuggestionDecision>(`/sources/suggestions/${id}/reject`, {
    method: "POST",
  });
}

export function decideSuggestions(
  ids: string[],
  decision: "accept" | "reject",
): Promise<{ results: SuggestionDecision[] }> {
  return request<{ results: SuggestionDecision[] }>(
    "/sources/suggestions/decide",
    { method: "POST", body: JSON.stringify({ ids, decision }) },
  );
}

// ---- profile ----

export function fetchProfile(): Promise<Profile> {
  return request<Profile>("/profile");
}

export function updateProfileCard(body: ProfileCardUpdate): Promise<Profile> {
  return request<Profile>("/profile/card", {
    method: "PUT",
    body: JSON.stringify(body),
  });
}

export function generateInsights(): Promise<Profile> {
  return request<Profile>("/profile/insights", { method: "POST" });
}

export function fetchPublicProfile(handle: string): Promise<Profile> {
  return request<Profile>(`/public/profiles/${encodeURIComponent(handle)}`);
}

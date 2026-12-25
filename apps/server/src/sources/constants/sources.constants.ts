/** Every kind of source a user can connect. */
export const SOURCE_KINDS = [
  "github",
  "linkedin",
  "website",
  "youtube",
  "huggingface",
  "stackoverflow",
  "x",
  "note",
] as const;
export type SourceKind = (typeof SOURCE_KINDS)[number];

/** Kinds the server reads itself. The rest come from an upload or a paste. */
export const FETCHED_KINDS: readonly SourceKind[] = [
  "github",
  "website",
  "youtube",
  "huggingface",
  "stackoverflow",
];

/** LinkedIn has one source per user, filled from the data export. */
export const LINKEDIN_EXPORT_HANDLE = "export";

export const SOURCE_STATUSES = ["idle", "syncing", "ok", "error"] as const;
export type SourceStatus = (typeof SOURCE_STATUSES)[number];

export const SUGGESTION_TYPES = [
  "skill",
  "experience",
  "project",
  "achievement",
  "education",
  "certification",
  "soft_skill",
  "contact",
] as const;
export type SuggestionType = (typeof SUGGESTION_TYPES)[number];

export const SUGGESTION_STATUSES = ["pending", "accepted", "rejected"] as const;
export type SuggestionStatus = (typeof SUGGESTION_STATUSES)[number];

/** Contact fields a source may fill. Phone and email are never read from sources. */
export const CONTACT_FIELDS = [
  "location",
  "linkedin",
  "github",
  "personal_site",
] as const;
export type ContactField = (typeof CONTACT_FIELDS)[number];

export const HANDLE_MAX_LENGTH = 300;
export const PASTE_MAX_ITEMS = 50;
export const PASTE_ITEM_MAX_LENGTH = 4_000;
/** LinkedIn CSVs the server reads. Anything else in the export is ignored. */
export const LINKEDIN_FILES = [
  "Profile.csv",
  "Positions.csv",
  "Skills.csv",
  "Education.csv",
  "Certifications.csv",
  "Projects.csv",
] as const;
export const LINKEDIN_FILE_MAX_LENGTH = 500_000;
export const BULK_DECIDE_MAX = 200;

/** Standard spelling for skills that arrive as slugs (GitHub topics, tags). */
export const SKILL_SPELLINGS: Record<string, string> = {
  javascript: "JavaScript",
  typescript: "TypeScript",
  postgresql: "PostgreSQL",
  postgres: "PostgreSQL",
  mysql: "MySQL",
  mongodb: "MongoDB",
  graphql: "GraphQL",
  nodejs: "Node.js",
  "node.js": "Node.js",
  reactjs: "React",
  react: "React",
  nextjs: "Next.js",
  vuejs: "Vue.js",
  css: "CSS",
  html: "HTML",
  aws: "AWS",
  gcp: "GCP",
  api: "API",
  rest: "REST",
  "rest-api": "REST APIs",
  sql: "SQL",
  llm: "LLMs",
  llms: "LLMs",
  ai: "AI",
  ml: "ML",
  "machine-learning": "Machine Learning",
  "deep-learning": "Deep Learning",
  nlp: "NLP",
  pytorch: "PyTorch",
  tensorflow: "TensorFlow",
  "c++": "C++",
  "c#": "C#",
  golang: "Go",
  go: "Go",
  rust: "Rust",
  python: "Python",
  java: "Java",
  kotlin: "Kotlin",
  docker: "Docker",
  kubernetes: "Kubernetes",
  redis: "Redis",
  linux: "Linux",
  git: "Git",
  ios: "iOS",
  android: "Android",
  "github-actions": "GitHub Actions",
  "ci-cd": "CI/CD",
  devops: "DevOps",
  webassembly: "WebAssembly",
  opentelemetry: "OpenTelemetry",
  grpc: "gRPC",
  fastapi: "FastAPI",
  nestjs: "NestJS",
  tailwindcss: "Tailwind CSS",
  sqlite: "SQLite",
  "github-api": "GitHub API",
  wasm: "WebAssembly",
};

// ---- network ----

export const FETCH_TIMEOUT_MS = 10_000;
export const FETCH_MAX_REDIRECTS = 3;
export const FETCH_MAX_BYTES = 2_000_000;
export const FETCH_USER_AGENT = "resume-god-profile-sync";

// ---- connector limits ----

export const GITHUB_API = "https://api.github.com";
/** Repos read per sync, most starred and recently pushed first. */
export const GITHUB_MAX_REPOS = 15;
/** Repos whose README is read for the LLM. Each costs one request. */
export const GITHUB_MAX_READMES = 8;
export const GITHUB_LANGUAGES_PER_REPO = 3;
export const GITHUB_MIN_METRIC = 5;

export const HUGGINGFACE_API = "https://huggingface.co/api";
export const HUGGINGFACE_MAX_ITEMS = 10;
export const HUGGINGFACE_MIN_DOWNLOADS = 100;
/** Library tags that name a skill. Other tags (licenses, languages) don't. */
export const HUGGINGFACE_LIBRARY_SKILLS: Record<string, string> = {
  transformers: "Transformers",
  pytorch: "PyTorch",
  tensorflow: "TensorFlow",
  jax: "JAX",
  diffusers: "Diffusers",
  "sentence-transformers": "Sentence Transformers",
  gradio: "Gradio",
  streamlit: "Streamlit",
  peft: "PEFT",
  onnx: "ONNX",
  gguf: "GGUF",
  mlx: "MLX",
  keras: "Keras",
  "scikit-learn": "scikit-learn",
};

export const STACKEXCHANGE_API = "https://api.stackexchange.com/2.3";
export const STACKOVERFLOW_MAX_TAGS = 15;
/** Answer score a tag needs before it counts as a skill. */
export const STACKOVERFLOW_MIN_TAG_SCORE = 5;
export const STACKOVERFLOW_MAX_SKILLS = 10;

export const FEED_MAX_ITEMS = 20;
export const EVIDENCE_BODY_MAX_LENGTH = 3_000;

// ---- extraction ----

/** Evidence shorter than this has too little text for the LLM. */
export const EXTRACT_MIN_BODY_LENGTH = 40;
export const EXTRACT_MAX_ITEMS = 60;
export const EXTRACT_BATCH_SIZE = 12;
export const EXTRACT_ITEM_MAX_LENGTH = 1_500;
export const EXTRACT_MAX_SOFT_SKILLS = 5;
/** An achievement line from a description needs this much text to count. */
export const ACHIEVEMENT_MIN_LENGTH = 20;

/** Numbers as resumes write them: 40%, 1.2k, 300ms, $5M, 10x. */
export const NUMBER_PATTERN =
  /(?<![\w.])\$?\d+(?:[.,]\d+)*(?:\s?(?:%|ms|[smxkKMB]\b|\+))?/g;

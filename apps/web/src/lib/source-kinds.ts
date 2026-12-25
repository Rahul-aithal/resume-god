import type { SourceKind, SuggestionType } from "@resume-god/api-client";

interface KindInfo {
  label: string;
  /** What to type when connecting. */
  placeholder: string;
  hint: string;
}

/** Sources added by typing a handle (LinkedIn is added by upload). */
export const KIND_INFO: Record<Exclude<SourceKind, "linkedin">, KindInfo> = {
  github: {
    label: "GitHub",
    placeholder: "octocat or github.com/octocat",
    hint: "Reads your own public repos: languages, topics, stars, and READMEs.",
  },
  website: {
    label: "Website or blog",
    placeholder: "yourname.dev, or a Medium, dev.to, or Substack link",
    hint: "Reads the page, and its RSS or Atom feed when it has one.",
  },
  youtube: {
    label: "YouTube",
    placeholder: "youtube.com/@yourchannel",
    hint: "Reads your latest video titles and descriptions.",
  },
  huggingface: {
    label: "Hugging Face",
    placeholder: "your username",
    hint: "Reads your models, datasets, and Spaces.",
  },
  stackoverflow: {
    label: "Stack Overflow",
    placeholder: "stackoverflow.com/users/12345/you",
    hint: "Reads your reputation and top answer tags.",
  },
  x: {
    label: "X (Twitter)",
    placeholder: "@yourhandle",
    hint: "X charges for its API, so you paste posts in after connecting.",
  },
  note: {
    label: "Other (paste text)",
    placeholder: "A name, such as Talks or Recommendations",
    hint: "For anything else: talks, recommendations, coworker notes.",
  },
};

export const kindLabel = (kind: string): string =>
  kind === "linkedin"
    ? "LinkedIn"
    : (KIND_INFO[kind as Exclude<SourceKind, "linkedin">]?.label ?? kind);

/** Kinds filled by pasting text. */
export const PASTE_KINDS: readonly string[] = ["x", "note"];

export const TYPE_GROUPS: Array<{ type: SuggestionType; title: string }> = [
  { type: "experience", title: "Roles" },
  { type: "project", title: "Projects" },
  { type: "skill", title: "Skills" },
  { type: "achievement", title: "Achievements" },
  { type: "education", title: "Education" },
  { type: "certification", title: "Certifications" },
  { type: "soft_skill", title: "Working style" },
  { type: "contact", title: "Contact details" },
];

export const CONTACT_LABELS: Record<string, string> = {
  location: "Location",
  linkedin: "LinkedIn",
  github: "GitHub",
  personal_site: "Website",
};

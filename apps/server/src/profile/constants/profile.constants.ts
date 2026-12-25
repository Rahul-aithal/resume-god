/** Public profile address: /p/<handle>. */
export const PROFILE_HANDLE_PATTERN = /^[a-z0-9](?:[a-z0-9-]{1,28}[a-z0-9])$/;
export const PROFILE_HANDLE_MESSAGE =
  "handle must be 3–30 lowercase letters, digits, or dashes, not starting or ending with a dash";
/** Handles that would read as part of the app rather than a person. */
export const RESERVED_HANDLES = new Set([
  "admin",
  "api",
  "app",
  "help",
  "login",
  "logout",
  "me",
  "profile",
  "settings",
  "sources",
  "support",
]);

export const HEADLINE_MAX_LENGTH = 160;
export const SUMMARY_MAX_LENGTH = 1_200;
export const MAX_TRAITS = 4;

/** Sources whose raw items stay off the public page. */
export const PRIVATE_EVIDENCE_SOURCES = new Set(["linkedin", "note"]);
export const PROFILE_RECENT_EVIDENCE = 12;
export const PROFILE_HEADLINE_SKILLS = 3;

/** What the insights prompt gets, so it stays small. */
export const INSIGHTS_MAX_ACHIEVEMENTS = 25;
export const INSIGHTS_MAX_EVIDENCE = 30;
export const INSIGHTS_EVIDENCE_CHARS = 300;
export const INSIGHTS_MAX_SKILLS = 20;

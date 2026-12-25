import { csvRecords } from "./csv";
import {
  achievementSuggestion,
  clip,
  dateRange,
  descriptionLines,
  mentions,
  mergeSuggestions,
  norm,
  numbersIn,
  parentSuggestion,
  shortHash,
  skillSuggestion,
} from "./text";
import type {
  ConnectorResult,
  EvidenceDraft,
  ParentPayload,
  SuggestionDraft,
} from "./types";

/** Skills named in a line, from the ones the export already lists. */
function skillsIn(line: string, known: string[]): string[] {
  return known.filter((skill) => mentions(line, skill));
}

/**
 * LinkedIn's "Download your data" export, as CSV text by file name. Personal
 * data such as messages and connections never reaches the server: the browser
 * sends only the files named in LINKEDIN_FILES.
 */
export function importLinkedIn(files: Record<string, string>): ConnectorResult {
  const evidence: EvidenceDraft[] = [];
  const suggestions: SuggestionDraft[] = [];
  const warnings: string[] = [];

  const skills = files["Skills.csv"]
    ? csvRecords(files["Skills.csv"], ["Name"])
        .map((row) => row.Name)
        .filter(Boolean)
    : [];
  if (skills.length > 0) {
    evidence.push({
      externalId: "skills",
      kind: "skills",
      title: "Skills listed on LinkedIn",
      url: "",
      body: skills.join(", "),
      occurredAt: "",
      data: { count: skills.length },
    });
    for (const skill of skills) {
      suggestions.push(skillSuggestion(skill, ["skills"]));
    }
  }

  if (files["Profile.csv"]) {
    const [profile] = csvRecords(files["Profile.csv"], ["First Name"]);
    if (profile) {
      const body = [profile.Headline, profile.Summary]
        .filter(Boolean)
        .join("\n\n");
      if (body) {
        evidence.push({
          externalId: "profile",
          kind: "profile",
          title: "LinkedIn headline and about",
          url: "",
          body: clip(body),
          occurredAt: "",
          data: { headline: profile.Headline ?? "" },
        });
      }
      const location = profile["Geo Location"] || profile.Address || "";
      if (location) {
        suggestions.push({
          type: "contact",
          key: "contact:location",
          payload: { field: "location", value: location },
          evidence: body ? ["profile"] : [],
        });
      }
    }
  }

  const describe = (
    parent: SuggestionDraft & { payload: ParentPayload },
    description: string,
    externalId: string,
  ) => {
    for (const line of descriptionLines(description)) {
      suggestions.push(
        achievementSuggestion(
          parent,
          {
            text: line,
            metrics: numbersIn(line),
            skills: skillsIn(line, skills),
          },
          [externalId],
        ),
      );
    }
  };

  if (files["Positions.csv"]) {
    for (const row of csvRecords(files["Positions.csv"], [
      "Company Name",
      "Title",
    ])) {
      if (!row["Company Name"]) continue;
      const parent: ParentPayload = {
        kind: "experience",
        name: row["Company Name"],
        title: row.Title ?? "",
        url: "",
        date_range: dateRange(
          row["Started On"] ?? "",
          row["Finished On"] ?? "",
        ),
      };
      const externalId = `position:${shortHash(norm(`${parent.name}|${parent.title}|${parent.date_range}`))}`;
      evidence.push({
        externalId,
        kind: "position",
        title: `${parent.title} at ${parent.name}`.replace(/^ at /, ""),
        url: "",
        body: clip(
          [
            row.Description ?? "",
            row.Location ? `Location: ${row.Location}` : "",
          ]
            .filter(Boolean)
            .join("\n"),
        ),
        occurredAt: parent.date_range,
        data: { company: parent.name, title: parent.title },
      });
      const suggestion = parentSuggestion(parent, [
        externalId,
      ]) as SuggestionDraft & {
        payload: ParentPayload;
      };
      suggestions.push(suggestion);
      describe(suggestion, row.Description ?? "", externalId);
    }
  }

  if (files["Projects.csv"]) {
    for (const row of csvRecords(files["Projects.csv"], ["Title"])) {
      if (!row.Title) continue;
      const parent: ParentPayload = {
        kind: "project",
        name: row.Title,
        title: "",
        url: row.Url ?? "",
        date_range: dateRange(
          row["Started On"] ?? "",
          row["Finished On"] ?? "",
        ),
      };
      const externalId = `project:${shortHash(norm(parent.name))}`;
      evidence.push({
        externalId,
        kind: "project",
        title: parent.name,
        url: parent.url,
        body: clip(row.Description ?? ""),
        occurredAt: parent.date_range,
        data: {},
      });
      const suggestion = parentSuggestion(parent, [
        externalId,
      ]) as SuggestionDraft & {
        payload: ParentPayload;
      };
      suggestions.push(suggestion);
      describe(suggestion, row.Description ?? "", externalId);
    }
  }

  if (files["Education.csv"]) {
    for (const row of csvRecords(files["Education.csv"], ["School Name"])) {
      if (!row["School Name"]) continue;
      const externalId = `education:${shortHash(norm(`${row["School Name"]}|${row["Degree Name"] ?? ""}`))}`;
      const range = dateRange(row["Start Date"] ?? "", row["End Date"] ?? "");
      evidence.push({
        externalId,
        kind: "education",
        title: row["School Name"],
        url: "",
        body: [row["Degree Name"], row.Notes, row.Activities]
          .filter(Boolean)
          .join("\n"),
        occurredAt: range,
        data: {},
      });
      suggestions.push({
        type: "education",
        key: `education:${norm(row["School Name"])}:${norm(row["Degree Name"] ?? "")}`,
        payload: {
          institution: row["School Name"],
          credential: row["Degree Name"] ?? "",
          date_range: range,
        },
        evidence: [externalId],
      });
    }
  }

  if (files["Certifications.csv"]) {
    for (const row of csvRecords(files["Certifications.csv"], ["Name"])) {
      if (!row.Name) continue;
      const externalId = `certification:${shortHash(norm(row.Name))}`;
      evidence.push({
        externalId,
        kind: "certification",
        title: row.Name,
        url: row.Url ?? "",
        body: [row.Authority, row["Started On"]].filter(Boolean).join("\n"),
        occurredAt: row["Started On"] ?? "",
        data: {},
      });
      suggestions.push({
        type: "certification",
        key: `certification:${norm(row.Name)}`,
        payload: {
          name: row.Name,
          issuer: row.Authority ?? "",
          issued_on: row["Started On"] ?? "",
        },
        evidence: [externalId],
      });
    }
  }

  if (evidence.length === 0) {
    warnings.push(
      "No positions, skills, education, certifications, or projects were found in those files.",
    );
  }
  return { evidence, suggestions: mergeSuggestions(suggestions), warnings };
}

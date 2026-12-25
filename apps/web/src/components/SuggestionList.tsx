import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import type {
  Suggestion,
  SuggestionEdit,
  SuggestionType,
} from "@resume-god/api-client";
import {
  acceptSuggestion,
  decideSuggestions,
  rejectSuggestion,
} from "../lib/api";
import { CONTACT_LABELS, TYPE_GROUPS, kindLabel } from "../lib/source-kinds";
import { CheckIcon, ExternalIcon } from "./icons";
import { Alert, Button, Card, Field, Input, Textarea } from "./ui";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "./ui/dialog";

const str = (value: unknown) => (typeof value === "string" ? value : "");
const list = (value: unknown) =>
  Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string")
    : [];

/** The line a suggestion reads as, and the quieter detail under it. */
export function describe(suggestion: Suggestion): {
  primary: string;
  secondary: string;
} {
  const p = suggestion.payload;
  switch (suggestion.type) {
    case "experience":
      return {
        primary: [str(p.title), str(p.name)].filter(Boolean).join(" at "),
        secondary: str(p.date_range),
      };
    case "project":
      return {
        primary: str(p.name),
        secondary: [str(p.date_range), str(p.url)].filter(Boolean).join(" · "),
      };
    case "skill":
      return { primary: str(p.name), secondary: str(p.category) };
    case "achievement":
      return {
        primary: str(p.text),
        secondary: [
          `Under ${str(p.parent_name)}`,
          list(p.metrics).length
            ? `Numbers: ${list(p.metrics).join(", ")}`
            : "",
          list(p.skills).length ? `Skills: ${list(p.skills).join(", ")}` : "",
        ]
          .filter(Boolean)
          .join(" · "),
      };
    case "education":
      return {
        primary: [str(p.credential), str(p.institution)]
          .filter(Boolean)
          .join(", "),
        secondary: str(p.date_range),
      };
    case "certification":
      return {
        primary: str(p.name),
        secondary: [str(p.issuer), str(p.issued_on)]
          .filter(Boolean)
          .join(" · "),
      };
    case "soft_skill":
      return { primary: str(p.name), secondary: str(p.detail) };
    case "contact":
      return {
        primary: str(p.value),
        secondary: CONTACT_LABELS[str(p.field)] ?? str(p.field),
      };
  }
}

/** Graph colors for each group; traits and contact borrow the nearest one. */
const KIND_DOT: Record<SuggestionType, string> = {
  experience: "experience",
  project: "project",
  skill: "skill",
  achievement: "achievement",
  education: "education",
  certification: "certification",
  soft_skill: "skill",
  contact: "experience",
};

/** Fields the edit dialog offers for each type. */
const EDIT_FIELDS: Record<
  SuggestionType,
  Array<{
    key: keyof SuggestionEdit;
    label: string;
    long?: boolean;
    list?: boolean;
  }>
> = {
  experience: [
    { key: "name", label: "Company" },
    { key: "title", label: "Title" },
    { key: "date_range", label: "Dates" },
  ],
  project: [
    { key: "name", label: "Name" },
    { key: "url", label: "Link" },
    { key: "date_range", label: "Dates" },
  ],
  skill: [
    { key: "name", label: "Name" },
    { key: "category", label: "Category" },
  ],
  achievement: [
    { key: "text", label: "Achievement", long: true },
    { key: "metrics", label: "Numbers (comma-separated)", list: true },
    { key: "skills", label: "Skills (comma-separated)", list: true },
    { key: "date_range", label: "Dates" },
  ],
  education: [
    { key: "institution", label: "Institution" },
    { key: "credential", label: "Degree" },
    { key: "date_range", label: "Dates" },
  ],
  certification: [
    { key: "name", label: "Name" },
    { key: "issuer", label: "Issuer" },
    { key: "issued_on", label: "Issued" },
  ],
  soft_skill: [
    { key: "name", label: "Trait" },
    { key: "detail", label: "What shows it", long: true },
  ],
  contact: [{ key: "value", label: "Value" }],
};

function EditDialog({
  suggestion,
  onClose,
}: {
  suggestion: Suggestion;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const fields = EDIT_FIELDS[suggestion.type];
  const [draft, setDraft] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      fields.map(({ key, list: isList }) => [
        key,
        isList
          ? list(suggestion.payload[key]).join(", ")
          : str(suggestion.payload[key]),
      ]),
    ),
  );
  const accept = useMutation({
    mutationFn: () => {
      const edit: SuggestionEdit = {};
      for (const { key, list: isList } of fields) {
        const value = draft[key] ?? "";
        (edit as Record<string, unknown>)[key] = isList
          ? value
              .split(",")
              .map((item) => item.trim())
              .filter(Boolean)
          : value.trim();
      }
      return acceptSuggestion(suggestion.id, edit);
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["suggestions"] });
      void queryClient.invalidateQueries({ queryKey: ["sources"] });
      void queryClient.invalidateQueries({ queryKey: ["graph"] });
      onClose();
    },
  });
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Edit, then accept</DialogTitle>
          <DialogDescription>
            Your edits go into the graph. The source stays linked as evidence.
          </DialogDescription>
        </DialogHeader>
        <form
          className="space-y-3"
          onSubmit={(event) => {
            event.preventDefault();
            accept.mutate();
          }}
        >
          {fields.map(({ key, label, long }) => (
            <Field key={key} label={label}>
              {long ? (
                <Textarea
                  rows={3}
                  value={draft[key] ?? ""}
                  onChange={(event) =>
                    setDraft({ ...draft, [key]: event.target.value })
                  }
                />
              ) : (
                <Input
                  value={draft[key] ?? ""}
                  onChange={(event) =>
                    setDraft({ ...draft, [key]: event.target.value })
                  }
                />
              )}
            </Field>
          ))}
          {accept.isError && (
            <Alert role="alert">{String(accept.error.message)}</Alert>
          )}
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" loading={accept.isPending}>
              Accept
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function Evidence({ suggestion }: { suggestion: Suggestion }) {
  if (suggestion.evidence.length === 0 && !suggestion.source) return null;
  const source = suggestion.source
    ? `${kindLabel(suggestion.source.kind)}`
    : "A removed source";
  return (
    <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-ink-2/80">
      <span>
        {source}
        {suggestion.origin !== "connector" && ` · read by ${suggestion.origin}`}
      </span>
      {suggestion.evidence.slice(0, 3).map((item) =>
        item.url ? (
          <a
            key={item.id}
            href={item.url}
            target="_blank"
            rel="noreferrer"
            className="inline-flex max-w-64 items-center gap-1 truncate text-ink-2 hover:text-ink hover:underline"
          >
            <span className="truncate">{item.title}</span>
            <ExternalIcon className="size-3 shrink-0" />
          </a>
        ) : (
          <span key={item.id} className="max-w-64 truncate text-ink-2">
            {item.title}
          </span>
        ),
      )}
      {suggestion.evidence.length > 3 && (
        <span>+{suggestion.evidence.length - 3} more</span>
      )}
    </p>
  );
}

export default function SuggestionList({
  suggestions,
}: {
  suggestions: Suggestion[];
}) {
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState<Suggestion | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ["suggestions"] });
    void queryClient.invalidateQueries({ queryKey: ["sources"] });
    void queryClient.invalidateQueries({ queryKey: ["graph"] });
  };
  const decideOne = useMutation({
    mutationFn: ({ id, accept }: { id: string; accept: boolean }) =>
      accept ? acceptSuggestion(id) : rejectSuggestion(id),
    onSuccess: (_data, { id }) => {
      setErrors(({ [id]: _, ...rest }) => rest);
      refresh();
    },
    onError: (error, { id }) =>
      setErrors((current) => ({ ...current, [id]: error.message })),
  });
  const decideGroup = useMutation({
    mutationFn: ({ ids, accept }: { ids: string[]; accept: boolean }) =>
      decideSuggestions(ids, accept ? "accept" : "reject"),
    onSuccess: ({ results }) => {
      setErrors(
        Object.fromEntries(
          results.filter((row) => row.error).map((row) => [row.id, row.error!]),
        ),
      );
      refresh();
    },
  });
  const busy = (id: string) =>
    decideOne.isPending && decideOne.variables?.id === id;

  return (
    <div className="space-y-6">
      {TYPE_GROUPS.map(({ type, title }) => {
        const rows = suggestions.filter((row) => row.type === type);
        if (rows.length === 0) return null;
        const ids = rows.map((row) => row.id);
        const groupBusy =
          decideGroup.isPending &&
          decideGroup.variables?.ids.join() === ids.join();
        return (
          <section key={type} aria-label={title} className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="flex items-center gap-2 text-sm font-semibold">
                <span
                  aria-hidden
                  className="size-1.5 rounded-full"
                  style={{ background: `var(--kind-${KIND_DOT[type]})` }}
                />
                <span>{title}</span>
                <span className="tnum font-normal text-ink-2">
                  {rows.length}
                </span>
              </h2>
              <div className="flex gap-1">
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={decideGroup.isPending}
                  onClick={() => decideGroup.mutate({ ids, accept: false })}
                >
                  Reject all
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  loading={groupBusy && decideGroup.variables?.accept}
                  disabled={decideGroup.isPending}
                  onClick={() => decideGroup.mutate({ ids, accept: true })}
                >
                  Accept all {rows.length}
                </Button>
              </div>
            </div>
            <Card className="gap-0 divide-y divide-line p-0">
              {rows.map((row) => {
                const { primary, secondary } = describe(row);
                return (
                  <div
                    key={row.id}
                    className="flex flex-wrap items-start gap-x-4 gap-y-2 px-4 py-3"
                  >
                    <div className="min-w-0 flex-1 basis-72">
                      <p className="text-[13px] font-medium text-ink">
                        {primary}
                      </p>
                      {secondary && (
                        <p className="mt-0.5 text-xs text-ink-2">{secondary}</p>
                      )}
                      <Evidence suggestion={row} />
                      {errors[row.id] && (
                        <p role="alert" className="mt-1 text-xs text-danger">
                          {errors[row.id]}
                        </p>
                      )}
                    </div>
                    <div className="flex shrink-0 gap-1">
                      <Button
                        size="sm"
                        variant="ghost"
                        aria-label={`Reject ${primary}`}
                        disabled={busy(row.id)}
                        onClick={() =>
                          decideOne.mutate({ id: row.id, accept: false })
                        }
                      >
                        Reject
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        aria-label={`Edit ${primary}`}
                        onClick={() => setEditing(row)}
                      >
                        Edit
                      </Button>
                      <Button
                        size="sm"
                        variant="secondary"
                        aria-label={`Accept ${primary}`}
                        loading={busy(row.id) && decideOne.variables?.accept}
                        disabled={busy(row.id)}
                        onClick={() =>
                          decideOne.mutate({ id: row.id, accept: true })
                        }
                      >
                        {!busy(row.id) && <CheckIcon className="size-3.5" />}
                        Accept
                      </Button>
                    </div>
                  </div>
                );
              })}
            </Card>
          </section>
        );
      })}
      {decideGroup.isError && (
        <Alert role="alert">{decideGroup.error.message}</Alert>
      )}
      {editing && (
        <EditDialog suggestion={editing} onClose={() => setEditing(null)} />
      )}
    </div>
  );
}

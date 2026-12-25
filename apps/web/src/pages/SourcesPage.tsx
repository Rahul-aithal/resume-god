import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import type { ProfileSource, SourceKind } from "@resume-god/api-client";
import {
  ExternalIcon,
  RemoveIcon,
  SyncIcon,
  UploadIcon,
} from "../components/icons";
import { SelectField } from "../components/SelectField";
import SuggestionList from "../components/SuggestionList";
import {
  Alert,
  Button,
  Card,
  DotBadge,
  EmptyState,
  Field,
  Input,
  PageHeader,
  Skeleton,
  Textarea,
  buttonVariants,
} from "../components/ui";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "../components/ui/dialog";
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "../components/ui/tabs";
import {
  createSource,
  deleteSource,
  fetchSuggestions,
  importLinkedIn,
  pasteIntoSource,
  syncSource,
} from "../lib/api";
import { LINKEDIN_FILES, readLinkedInExport } from "../lib/linkedin-export";
import { KIND_INFO, PASTE_KINDS, kindLabel } from "../lib/source-kinds";
import { timeAgo, useSources } from "../lib/use-sources";

type TypedKind = Exclude<SourceKind, "linkedin">;

const KIND_OPTIONS = (Object.keys(KIND_INFO) as TypedKind[]).map((kind) => ({
  value: kind,
  label: KIND_INFO[kind].label,
}));

const STATUS_DOT: Record<
  ProfileSource["status"],
  { color: string; label: string }
> = {
  idle: { color: "st-wishlist", label: "Not synced" },
  syncing: { color: "review", label: "Syncing" },
  ok: { color: "ok", label: "Synced" },
  error: { color: "danger", label: "Failed" },
};

function Section({
  title,
  description,
  children,
}: {
  title: string;
  description: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="grid gap-x-8 gap-y-3 lg:grid-cols-[15rem_1fr]">
      <div>
        <h2 className="text-sm font-semibold">{title}</h2>
        <p className="mt-1 text-xs leading-relaxed text-ink-2">{description}</p>
      </div>
      <div className="min-w-0 space-y-3">{children}</div>
    </section>
  );
}

function ConnectForm() {
  const queryClient = useQueryClient();
  const [kind, setKind] = useState<TypedKind>("github");
  const [handle, setHandle] = useState("");
  const connect = useMutation({
    mutationFn: () => createSource({ kind, handle }),
    onSuccess: () => {
      setHandle("");
      void queryClient.invalidateQueries({ queryKey: ["sources"] });
    },
  });
  const info = KIND_INFO[kind];
  return (
    <Card className="gap-3 p-4">
      <form
        className="grid gap-3 sm:grid-cols-[12rem_1fr_auto] sm:items-end"
        onSubmit={(event) => {
          event.preventDefault();
          connect.mutate();
        }}
      >
        <Field label="Source">
          <SelectField
            aria-label="Source"
            value={kind}
            options={KIND_OPTIONS}
            onValueChange={(value) => {
              connect.reset();
              setKind(value as TypedKind);
            }}
          />
        </Field>
        <Field label={kind === "note" ? "Name" : "Account"}>
          <Input
            value={handle}
            placeholder={info.placeholder}
            onChange={(event) => setHandle(event.target.value)}
          />
        </Field>
        <Button
          type="submit"
          disabled={!handle.trim()}
          loading={connect.isPending}
        >
          Connect
        </Button>
      </form>
      <p className="text-xs text-ink-2">{info.hint}</p>
      {connect.isError && <Alert role="alert">{connect.error.message}</Alert>}
    </Card>
  );
}

function LinkedInUpload({ source }: { source?: ProfileSource }) {
  const queryClient = useQueryClient();
  const upload = useMutation({
    mutationFn: async (files: File[]) => {
      const read = await readLinkedInExport(files);
      if (read.length === 0) {
        throw new Error(
          `None of ${LINKEDIN_FILES.join(", ")} were in what you chose.`,
        );
      }
      return importLinkedIn(read);
    },
    onSuccess: () =>
      void queryClient.invalidateQueries({ queryKey: ["sources"] }),
  });
  return (
    <Card className="gap-3 p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[13px] font-medium">LinkedIn data export</p>
          <p className="mt-0.5 text-xs text-ink-2">
            {source?.last_synced_at
              ? `Last uploaded ${timeAgo(source.last_synced_at)}`
              : "LinkedIn doesn't let apps read your profile, so it comes from your export."}
          </p>
        </div>
        <label
          className={buttonVariants("secondary") + " cursor-pointer"}
          aria-disabled={upload.isPending}
        >
          <UploadIcon className="size-4" />
          {upload.isPending ? "Reading…" : "Upload .zip or CSVs"}
          <input
            type="file"
            accept=".zip,.csv"
            multiple
            className="sr-only"
            disabled={upload.isPending}
            onChange={(event) => {
              const files = [...(event.target.files ?? [])];
              event.target.value = "";
              if (files.length) upload.mutate(files);
            }}
          />
        </label>
      </div>
      <ol className="list-decimal space-y-0.5 pl-4 text-xs text-ink-2">
        <li>
          On LinkedIn, open{" "}
          <a
            className="text-ink underline-offset-2 hover:underline"
            href="https://www.linkedin.com/mypreferences/d/download-my-data"
            target="_blank"
            rel="noreferrer"
          >
            Settings → Data privacy → Get a copy of your data
          </a>
          .
        </li>
        <li>Request the archive. LinkedIn emails you when it's ready.</li>
        <li>Upload the .zip here as it is.</li>
      </ol>
      <p className="text-xs text-ink-2">
        Your browser opens the file and sends only {LINKEDIN_FILES.length}{" "}
        files: profile, positions, skills, education, certifications, and
        projects. Messages and connections stay on your computer.
      </p>
      {upload.isError && <Alert role="alert">{upload.error.message}</Alert>}
    </Card>
  );
}

function PasteDialog({
  source,
  onClose,
}: {
  source: ProfileSource;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const [text, setText] = useState("");
  const items = text
    .split(/\n\s*\n/)
    .map((block) => block.trim())
    .filter(Boolean)
    .map((block) => {
      const url = block.match(/https?:\/\/\S+/)?.[0];
      return url ? { text: block, url } : { text: block };
    });
  const paste = useMutation({
    mutationFn: () => pasteIntoSource(source.id, items),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["sources"] });
      onClose();
    },
  });
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Paste into {kindLabel(source.kind)}</DialogTitle>
          <DialogDescription>
            Leave a blank line between posts. A link in a post becomes its
            source. Your AI provider reads them for skills and achievements.
          </DialogDescription>
        </DialogHeader>
        <Textarea
          autoFocus
          rows={10}
          aria-label="Posts"
          value={text}
          placeholder={
            "Shipped the new search today: p95 went from 900ms to 120ms.\nhttps://x.com/you/status/1\n\nWrote up how we migrated to Postgres 16…"
          }
          onChange={(event) => setText(event.target.value)}
        />
        {paste.isError && <Alert role="alert">{paste.error.message}</Alert>}
        <div className="flex items-center justify-between gap-2">
          <span className="tnum text-xs text-ink-2">
            {items.length} {items.length === 1 ? "post" : "posts"}
          </span>
          <div className="flex gap-2">
            <Button variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button
              disabled={items.length === 0}
              loading={paste.isPending}
              onClick={() => paste.mutate()}
            >
              Add
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function SourceRow({
  source,
  onPaste,
}: {
  source: ProfileSource;
  onPaste: () => void;
}) {
  const queryClient = useQueryClient();
  const [confirming, setConfirming] = useState(false);
  const refresh = () =>
    void queryClient.invalidateQueries({ queryKey: ["sources"] });
  const sync = useMutation({
    mutationFn: () => syncSource(source.id),
    onSuccess: refresh,
  });
  const remove = useMutation({
    mutationFn: () => deleteSource(source.id),
    onSuccess: () => {
      refresh();
      void queryClient.invalidateQueries({ queryKey: ["suggestions"] });
    },
  });
  const dot = STATUS_DOT[source.status];
  const syncing = source.status === "syncing";
  return (
    <div className="flex flex-wrap items-start gap-x-4 gap-y-2 px-4 py-3">
      <div className="min-w-0 flex-1 basis-64">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="text-[13px] font-medium">
            {kindLabel(source.kind)}
          </span>
          {source.url ? (
            <a
              href={source.url}
              target="_blank"
              rel="noreferrer"
              className="inline-flex min-w-0 items-center gap-1 truncate text-[13px] text-ink-2 hover:text-ink hover:underline"
            >
              <span className="truncate">
                {source.kind === "website" || source.kind === "youtube"
                  ? source.handle.replace(/^https?:\/\//, "")
                  : source.handle}
              </span>
              <ExternalIcon className="size-3 shrink-0" />
            </a>
          ) : (
            source.kind === "note" && (
              <span className="text-[13px] text-ink-2">{source.handle}</span>
            )
          )}
        </div>
        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-2">
          <DotBadge color={dot.color}>{dot.label}</DotBadge>
          <span className="tnum">
            {source.evidence_count}{" "}
            {source.evidence_count === 1 ? "item" : "items"}
          </span>
          {source.pending_count > 0 && (
            <span className="tnum text-ink">
              {source.pending_count} to review
            </span>
          )}
          {source.last_synced_at && (
            <span>{timeAgo(source.last_synced_at)}</span>
          )}
        </div>
        {source.error && (
          <p role="alert" className="mt-1 text-xs text-danger">
            {source.error}
          </p>
        )}
        {source.warning && (
          <p className="mt-1 text-xs text-review">{source.warning}</p>
        )}
      </div>
      <div className="flex shrink-0 gap-1">
        {PASTE_KINDS.includes(source.kind) && (
          <Button
            size="sm"
            variant="secondary"
            onClick={onPaste}
            disabled={syncing}
          >
            Paste posts
          </Button>
        )}
        {source.fetchable && (
          <Button
            size="sm"
            variant="ghost"
            aria-label={`Sync ${kindLabel(source.kind)}`}
            disabled={syncing || sync.isPending}
            onClick={() => sync.mutate()}
          >
            <SyncIcon
              className={syncing ? "size-3.5 animate-spin" : "size-3.5"}
            />
            Sync
          </Button>
        )}
        {confirming ? (
          <>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => setConfirming(false)}
            >
              Keep
            </Button>
            <Button
              size="sm"
              variant="danger"
              loading={remove.isPending}
              onClick={() => remove.mutate()}
            >
              Remove
            </Button>
          </>
        ) : (
          <Button
            size="sm"
            variant="ghost"
            aria-label={`Remove ${kindLabel(source.kind)}`}
            disabled={syncing}
            onClick={() => setConfirming(true)}
          >
            <RemoveIcon className="size-3.5" />
          </Button>
        )}
      </div>
      {(sync.isError || remove.isError) && (
        <Alert role="alert" className="basis-full">
          {(sync.error ?? remove.error)?.message}
        </Alert>
      )}
    </div>
  );
}

export default function SourcesPage() {
  const sources = useSources();
  const suggestions = useQuery({
    queryKey: ["suggestions", "pending"],
    queryFn: () => fetchSuggestions("pending"),
  });
  const [pasting, setPasting] = useState<ProfileSource | null>(null);
  const [tab, setTab] = useState<string | null>(null);

  const pending = suggestions.data?.suggestions ?? [];
  const list = sources.data?.sources ?? [];
  const linkedin = list.find((row) => row.kind === "linkedin");
  // Open on the inbox when there's something in it, until the user picks a tab.
  const current = tab ?? (pending.length > 0 ? "review" : "sources");

  return (
    <div className="space-y-6">
      <PageHeader
        title="Sources"
        lede="Connect your accounts. What they show becomes suggestions, and nothing reaches your graph until you accept it."
        actions={
          <Link to="/profile" className={buttonVariants("secondary")}>
            View profile
          </Link>
        }
      />

      <Tabs value={current} onValueChange={(value) => setTab(String(value))}>
        <TabsList>
          <TabsTrigger value="review">
            To review
            {pending.length > 0 && (
              <span className="tnum ml-1 text-ink-2">{pending.length}</span>
            )}
          </TabsTrigger>
          <TabsTrigger value="sources">
            Sources
            {list.length > 0 && (
              <span className="tnum ml-1 text-ink-2">{list.length}</span>
            )}
          </TabsTrigger>
        </TabsList>

        <TabsContent value="review" className="pt-4">
          {suggestions.isPending ? (
            <Skeleton className="h-64 rounded-lg" />
          ) : suggestions.isError ? (
            <Alert role="alert">
              Failed to load suggestions: {suggestions.error.message}
            </Alert>
          ) : pending.length === 0 ? (
            <EmptyState
              title="Nothing to review"
              action={
                <Button variant="secondary" onClick={() => setTab("sources")}>
                  Connect a source
                </Button>
              }
            >
              {list.length > 0
                ? "You're caught up. Sync a source again to look for new work."
                : "Connect GitHub, upload your LinkedIn export, or add a blog to get suggestions."}
            </EmptyState>
          ) : (
            <SuggestionList suggestions={pending} />
          )}
        </TabsContent>

        <TabsContent value="sources" className="space-y-8 pt-4">
          <Section
            title="Connect"
            description="Public accounts are read by the server. Syncing again picks up new work and skips anything you've already decided on."
          >
            <ConnectForm />
          </Section>
          <Section
            title="LinkedIn"
            description="Your work history, skills, education, and certifications."
          >
            <LinkedInUpload source={linkedin} />
          </Section>
          <Section
            title="Connected"
            description="Removing a source drops its suggestions you haven't reviewed. What you accepted stays in your graph."
          >
            {sources.isPending ? (
              <Skeleton className="h-32 rounded-lg" />
            ) : sources.isError ? (
              <Alert role="alert">
                Failed to load sources: {sources.error.message}
              </Alert>
            ) : list.length === 0 ? (
              <p className="text-[13px] text-ink-2">No sources yet.</p>
            ) : (
              <Card className="gap-0 divide-y divide-line p-0">
                {list.map((source) => (
                  <SourceRow
                    key={source.id}
                    source={source}
                    onPaste={() => setPasting(source)}
                  />
                ))}
              </Card>
            )}
          </Section>
        </TabsContent>
      </Tabs>

      {pasting && (
        <PasteDialog source={pasting} onClose={() => setPasting(null)} />
      )}
    </div>
  );
}

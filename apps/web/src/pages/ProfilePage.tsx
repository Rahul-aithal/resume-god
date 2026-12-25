import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import type { Profile } from "@resume-god/api-client";
import { CheckIcon, CopyIcon, ExternalIcon } from "../components/icons";
import ProfileView from "../components/ProfileView";
import {
  Alert,
  Button,
  Card,
  EmptyState,
  Field,
  Input,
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
import { Switch } from "../components/ui/switch";
import { fetchProfile, generateInsights, updateProfileCard } from "../lib/api";

function publicUrl(handle: string) {
  return `${window.location.origin}/p/${handle}`;
}

function Sharing({ profile }: { profile: Profile }) {
  const queryClient = useQueryClient();
  const [handle, setHandle] = useState(profile.handle ?? "");
  const [copied, setCopied] = useState(false);
  useEffect(() => setHandle(profile.handle ?? ""), [profile.handle]);
  const save = useMutation({
    mutationFn: (patch: { handle?: string; is_public?: boolean }) =>
      updateProfileCard(patch),
    onSuccess: (data) => queryClient.setQueryData(["profile"], data),
  });
  const handleChanged = handle.trim() !== (profile.handle ?? "");
  return (
    <Card className="gap-3 p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-[13px] font-medium">Public profile</p>
          <p className="mt-0.5 text-xs text-ink-2">
            Anyone with the link sees this page, without your email, phone,
            LinkedIn export, or notes.
          </p>
        </div>
        <Switch
          aria-label="Make profile public"
          checked={profile.is_public}
          disabled={save.isPending || (!profile.handle && !handle.trim())}
          onCheckedChange={(checked) =>
            save.mutate({
              ...(handleChanged ? { handle: handle.trim() } : {}),
              is_public: checked,
            })
          }
        />
      </div>
      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          save.mutate({ handle: handle.trim() });
        }}
      >
        <Field label="Address" className="min-w-56 flex-1">
          <div className="flex items-center rounded-md border border-input focus-within:ring-[3px] focus-within:ring-ring/50">
            <span className="pl-2.5 text-[13px] text-ink-2 select-none">
              {window.location.host}/p/
            </span>
            <input
              className="h-8 min-w-0 flex-1 bg-transparent pr-2.5 text-[13px] outline-none"
              value={handle}
              placeholder="your-name"
              onChange={(event) => setHandle(event.target.value.toLowerCase())}
            />
          </div>
        </Field>
        {handleChanged && (
          <Button type="submit" variant="secondary" loading={save.isPending}>
            Save
          </Button>
        )}
        {profile.handle && !handleChanged && (
          <>
            <Button
              variant="ghost"
              onClick={() => {
                void navigator.clipboard
                  ?.writeText(publicUrl(profile.handle!))
                  .then(() => setCopied(true));
              }}
            >
              {copied ? (
                <CheckIcon className="size-4" />
              ) : (
                <CopyIcon className="size-4" />
              )}
              {copied ? "Copied" : "Copy link"}
            </Button>
            {profile.is_public && (
              <a
                href={`/p/${profile.handle}`}
                target="_blank"
                rel="noreferrer"
                className={buttonVariants("ghost")}
              >
                <ExternalIcon className="size-4" />
                Open
              </a>
            )}
          </>
        )}
      </form>
      {save.isError && <Alert role="alert">{save.error.message}</Alert>}
    </Card>
  );
}

function EditSummary({
  profile,
  onClose,
}: {
  profile: Profile;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const [headline, setHeadline] = useState(profile.headline);
  const [summary, setSummary] = useState(profile.summary);
  const save = useMutation({
    mutationFn: () => updateProfileCard({ headline, summary }),
    onSuccess: (data) => {
      queryClient.setQueryData(["profile"], data);
      onClose();
    },
  });
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Edit headline and summary</DialogTitle>
          <DialogDescription>
            Generating again replaces what you write here.
          </DialogDescription>
        </DialogHeader>
        <form
          className="space-y-3"
          onSubmit={(event) => {
            event.preventDefault();
            save.mutate();
          }}
        >
          <Field label="Headline">
            <Input
              value={headline}
              maxLength={160}
              onChange={(event) => setHeadline(event.target.value)}
            />
          </Field>
          <Field label="Summary">
            <Textarea
              rows={5}
              value={summary}
              maxLength={1200}
              onChange={(event) => setSummary(event.target.value)}
            />
          </Field>
          {save.isError && <Alert role="alert">{save.error.message}</Alert>}
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" loading={save.isPending}>
              Save
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export default function ProfilePage() {
  const queryClient = useQueryClient();
  const profile = useQuery({ queryKey: ["profile"], queryFn: fetchProfile });
  const [editing, setEditing] = useState(false);
  const insights = useMutation({
    mutationFn: generateInsights,
    onSuccess: (data) => queryClient.setQueryData(["profile"], data),
  });

  if (profile.isPending) {
    return (
      <div aria-busy="true" className="space-y-4">
        <Skeleton className="h-48 rounded-lg" />
        <Skeleton className="h-32 rounded-lg" />
      </div>
    );
  }
  if (profile.isError) {
    return (
      <Alert role="alert">
        Failed to load your profile: {profile.error.message}
      </Alert>
    );
  }
  const data = profile.data;
  const empty =
    data.stats.skills === 0 &&
    data.stats.achievements === 0 &&
    data.experiences.length === 0;
  if (empty) {
    return (
      <EmptyState
        title="Your profile builds itself from your work"
        action={
          <Link to="/sources" className={buttonVariants("primary")}>
            Connect a source
          </Link>
        }
      >
        Connect GitHub, upload your LinkedIn export, or add your blog. Accept
        the suggestions you agree with and they show up here.
      </EmptyState>
    );
  }
  const warnings = insights.data?.warnings ?? [];

  return (
    <div className="space-y-6">
      {(data.stats.pending ?? 0) > 0 && (
        <Alert tone="review">
          {data.stats.pending} suggestions from your sources are waiting.{" "}
          <Link
            to="/sources"
            className="font-medium underline underline-offset-2"
          >
            Review them
          </Link>
        </Alert>
      )}
      <ProfileView
        profile={data}
        headerActions={
          <>
            <Button variant="ghost" size="sm" onClick={() => setEditing(true)}>
              Edit
            </Button>
            <Button
              variant="secondary"
              size="sm"
              loading={insights.isPending}
              onClick={() => insights.mutate()}
            >
              {data.summary ? "Write again" : "Write summary"}
            </Button>
          </>
        }
        emptyHint={
          <p className="text-[13px] text-ink-2">
            No summary yet. Write one with AI from your graph and sources, or
            edit it yourself.
          </p>
        }
      />
      {insights.isError && <Alert role="alert">{insights.error.message}</Alert>}
      {insights.isSuccess && data.generated_by === "deterministic" && (
        <Alert tone="review">
          Written without AI
          {warnings.length ? `: ${warnings[warnings.length - 1]}` : ""}. Add an
          API key in Settings for a fuller summary and working-style traits.
        </Alert>
      )}
      <Sharing profile={data} />
      {editing && (
        <EditSummary profile={data} onClose={() => setEditing(false)} />
      )}
    </div>
  );
}

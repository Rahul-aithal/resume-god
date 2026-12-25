import { useQuery } from "@tanstack/react-query";
import { useEffect } from "react";
import { Link, useParams } from "react-router-dom";
import { LogoMark } from "../components/icons";
import ProfileView from "../components/ProfileView";
import { Alert, EmptyState, Skeleton, ThemeToggle } from "../components/ui";
import { ApiError, fetchPublicProfile } from "../lib/api";

/** /p/:handle — a shareable page outside the app frame. */
export default function PublicProfilePage() {
  const { handle = "" } = useParams();
  const profile = useQuery({
    queryKey: ["public-profile", handle],
    queryFn: () => fetchPublicProfile(handle),
    retry: false,
  });

  useEffect(() => {
    document.title = profile.data
      ? `${profile.data.name} · resume-god`
      : "resume-god";
  }, [profile.data]);

  return (
    <div className="min-h-dvh bg-background">
      <header className="mx-auto flex max-w-5xl items-center justify-between px-4 py-4 sm:px-6">
        <Link to="/" className="flex items-center gap-2 text-ink">
          <LogoMark className="h-5 w-5" />
          <span className="text-[13px] font-semibold tracking-tight">
            resume-god
          </span>
        </Link>
        <ThemeToggle />
      </header>
      <main className="mx-auto max-w-5xl px-4 pb-16 sm:px-6">
        {profile.isPending ? (
          <div aria-busy="true" className="space-y-4">
            <Skeleton className="h-48 rounded-lg" />
            <Skeleton className="h-32 rounded-lg" />
          </div>
        ) : profile.isError ? (
          profile.error instanceof ApiError &&
          [400, 404].includes(profile.error.status) ? (
            <EmptyState title="No profile here">
              This page doesn't exist, or its owner made it private.
            </EmptyState>
          ) : (
            <Alert role="alert">
              Failed to load this profile: {profile.error.message}
            </Alert>
          )
        ) : (
          <ProfileView profile={profile.data} />
        )}
      </main>
    </div>
  );
}

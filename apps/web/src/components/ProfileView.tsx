import { useState, type ReactNode } from "react";
import type { Profile, ProfileParent } from "@resume-god/api-client";
import { kindLabel } from "../lib/source-kinds";
import { ExternalIcon } from "./icons";
import { Card, DotBadge, cx } from "./ui";

const SKILLS_SHOWN = 24;

function Stat({ value, label }: { value: number; label: string }) {
  return (
    <div className="min-w-0">
      <p className="tnum text-lg font-semibold tracking-tight text-ink">
        {value}
      </p>
      <p className="text-xs text-ink-2">{label}</p>
    </div>
  );
}

function Block({
  title,
  aside,
  children,
}: {
  title: string;
  aside?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section aria-label={title} className="space-y-3">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="text-sm font-semibold">{title}</h2>
        {aside}
      </div>
      {children}
    </section>
  );
}

function ExternalLink({
  href,
  children,
}: {
  href: string;
  children: ReactNode;
}) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      className="inline-flex min-w-0 items-center gap-1 text-ink-2 hover:text-ink hover:underline"
    >
      <span className="truncate">{children}</span>
      <ExternalIcon className="size-3 shrink-0" />
    </a>
  );
}

function Parents({
  rows,
  kind,
}: {
  rows: ProfileParent[];
  kind: "experience" | "project";
}) {
  return (
    <ol className="space-y-4">
      {rows.map((row) => (
        <li key={row.id} className="relative border-l border-line pl-4">
          <span
            aria-hidden
            className="absolute top-1.5 -left-[3.5px] size-1.5 rounded-full"
            style={{ background: `var(--kind-${kind})` }}
          />
          <div className="flex flex-wrap items-baseline justify-between gap-x-3">
            <p className="text-[13px] font-medium text-ink">
              {kind === "experience" && row.title ? `${row.title} · ` : ""}
              {row.url ? (
                <ExternalLink href={row.url}>{row.name}</ExternalLink>
              ) : (
                row.name
              )}
            </p>
            {row.date_range && (
              <span className="tnum text-xs text-ink-2">{row.date_range}</span>
            )}
          </div>
          {row.achievements.length > 0 && (
            <ul className="mt-1.5 space-y-1">
              {row.achievements.map((achievement) => (
                <li
                  key={achievement.id}
                  className="text-[13px] leading-relaxed text-ink-2"
                >
                  {achievement.text}
                  {achievement.metrics.length > 0 &&
                    !achievement.metrics.every((metric) =>
                      achievement.text.includes(metric),
                    ) && (
                      <span className="tnum text-ink">
                        {" "}
                        · {achievement.metrics.join(", ")}
                      </span>
                    )}
                </li>
              ))}
            </ul>
          )}
        </li>
      ))}
    </ol>
  );
}

/** The Clave-style profile: who, what the evidence shows, and where it came from. */
export default function ProfileView({
  profile,
  headerActions,
  emptyHint,
}: {
  profile: Profile;
  headerActions?: ReactNode;
  /** Shown in place of the summary when there isn't one yet. */
  emptyHint?: ReactNode;
}) {
  const [allSkills, setAllSkills] = useState(false);
  const skills = allSkills
    ? profile.skills
    : profile.skills.slice(0, SKILLS_SHOWN);
  const strongest =
    profile.skills[0]?.achievements + profile.skills[0]?.evidence_count || 1;
  const contactLinks = [
    profile.contact.github && { label: "GitHub", url: profile.contact.github },
    profile.contact.linkedin && {
      label: "LinkedIn",
      url: profile.contact.linkedin,
    },
    profile.contact.personal_site && {
      label: "Website",
      url: profile.contact.personal_site,
    },
  ].filter((link): link is { label: string; url: string } => Boolean(link));

  return (
    <div className="space-y-8">
      <Card className="gap-5 p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0 space-y-1">
            <h1 className="text-xl font-semibold tracking-tight text-ink">
              {profile.name}
            </h1>
            {profile.headline && (
              <p className="text-[14px] text-ink">{profile.headline}</p>
            )}
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-2">
              {profile.contact.location && (
                <span>{profile.contact.location}</span>
              )}
              {contactLinks.map((link) => (
                <ExternalLink key={link.label} href={link.url}>
                  {link.label}
                </ExternalLink>
              ))}
            </div>
          </div>
          {headerActions && (
            <div className="flex flex-wrap gap-2">{headerActions}</div>
          )}
        </div>
        <div className="grid grid-cols-2 gap-4 border-t border-line pt-4 sm:grid-cols-4">
          <Stat value={profile.stats.sources} label="sources" />
          <Stat value={profile.stats.evidence} label="pieces of evidence" />
          <Stat value={profile.stats.skills} label="skills" />
          <Stat value={profile.stats.achievements} label="achievements" />
        </div>
        {profile.summary ? (
          <p className="max-w-3xl text-[14px] leading-relaxed text-ink">
            {profile.summary}
          </p>
        ) : (
          emptyHint
        )}
      </Card>

      {profile.traits.length > 0 && (
        <Block title="How they work">
          <div className="grid gap-3 sm:grid-cols-2">
            {profile.traits.map((trait) => (
              <Card key={trait.name} className="gap-1.5 p-4">
                <p className="text-[13px] font-medium text-ink">{trait.name}</p>
                <p className="text-[13px] leading-relaxed text-ink-2">
                  {trait.detail}
                </p>
                {trait.evidence.length > 0 && (
                  <p className="flex flex-wrap gap-x-3 gap-y-1 text-xs">
                    {trait.evidence.map((item) =>
                      item.url ? (
                        <ExternalLink key={item.id} href={item.url}>
                          {item.title}
                        </ExternalLink>
                      ) : (
                        <span key={item.id} className="text-ink-2">
                          {item.title}
                        </span>
                      ),
                    )}
                  </p>
                )}
              </Card>
            ))}
          </div>
        </Block>
      )}

      {profile.skills.length > 0 && (
        <Block
          title="Skills"
          aside={
            <span className="text-xs text-ink-2">
              Ordered by the evidence behind each
            </span>
          }
        >
          <ul className="flex flex-wrap gap-1.5">
            {skills.map((skill) => {
              const weight = skill.achievements + skill.evidence_count;
              const shown = [
                skill.achievements && `${skill.achievements} achievements`,
                skill.sources.length &&
                  `seen on ${skill.sources.map(kindLabel).join(", ")}`,
              ]
                .filter(Boolean)
                .join(", ");
              return (
                <li
                  key={skill.id}
                  title={shown || "Added by hand"}
                  className={cx(
                    "inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-[13px]",
                    weight > 0
                      ? "border-line-strong text-ink"
                      : "border-line text-ink-2",
                  )}
                >
                  {skill.name}
                  {weight > 0 && (
                    <span
                      aria-label={shown}
                      className="h-1 rounded-full bg-ink/60"
                      style={{
                        width: `${Math.max(4, Math.round((weight / strongest) * 20))}px`,
                      }}
                    />
                  )}
                </li>
              );
            })}
          </ul>
          {profile.skills.length > SKILLS_SHOWN && (
            <button
              type="button"
              className="text-xs text-ink-2 hover:text-ink hover:underline"
              onClick={() => setAllSkills(!allSkills)}
            >
              {allSkills ? "Show fewer" : `Show all ${profile.skills.length}`}
            </button>
          )}
        </Block>
      )}

      <div className="grid gap-8 lg:grid-cols-2">
        {profile.experiences.length > 0 && (
          <Block title="Experience">
            <Parents rows={profile.experiences} kind="experience" />
          </Block>
        )}
        {profile.projects.length > 0 && (
          <Block title="Built">
            <Parents rows={profile.projects} kind="project" />
          </Block>
        )}
      </div>

      {(profile.education.length > 0 || profile.certifications.length > 0) && (
        <div className="grid gap-8 lg:grid-cols-2">
          {profile.education.length > 0 && (
            <Block title="Education">
              <ul className="space-y-2 text-[13px]">
                {profile.education.map((row) => (
                  <li
                    key={row.id}
                    className="flex flex-wrap justify-between gap-x-3"
                  >
                    <span className="text-ink">
                      {[row.credential, row.institution]
                        .filter(Boolean)
                        .join(", ")}
                    </span>
                    <span className="tnum text-xs text-ink-2">
                      {row.date_range}
                    </span>
                  </li>
                ))}
              </ul>
            </Block>
          )}
          {profile.certifications.length > 0 && (
            <Block title="Certifications">
              <ul className="space-y-2 text-[13px]">
                {profile.certifications.map((row) => (
                  <li
                    key={row.id}
                    className="flex flex-wrap justify-between gap-x-3"
                  >
                    <span className="text-ink">
                      {row.name}
                      {row.issuer && (
                        <span className="text-ink-2"> · {row.issuer}</span>
                      )}
                    </span>
                    <span className="tnum text-xs text-ink-2">
                      {row.issued_on}
                    </span>
                  </li>
                ))}
              </ul>
            </Block>
          )}
        </div>
      )}

      {profile.recent_evidence.length > 0 && (
        <Block title="Recent work">
          <Card className="gap-0 divide-y divide-line p-0">
            {profile.recent_evidence.map((item) => (
              <div
                key={item.id}
                className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-2.5 text-[13px]"
              >
                <span className="min-w-0 flex-1 truncate">
                  {item.url ? (
                    <ExternalLink href={item.url}>{item.title}</ExternalLink>
                  ) : (
                    <span className="text-ink-2">{item.title}</span>
                  )}
                </span>
                <span className="flex shrink-0 items-center gap-3 text-xs text-ink-2">
                  <DotBadge color="st-wishlist">
                    {kindLabel(item.source)}
                  </DotBadge>
                  {item.occurred_at && (
                    <span className="tnum">{item.occurred_at}</span>
                  )}
                </span>
              </div>
            ))}
          </Card>
        </Block>
      )}
    </div>
  );
}

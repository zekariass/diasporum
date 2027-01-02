import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { NotYourRole } from "@/components/business/no-shop";
import { InviteForm, TeamList, type RoleChoice, type TeamRow } from "@/components/business/team-forms";
import { Card, PageBody, PageHeader, PageSkeleton, ShareBar } from "@/components/business/ui";
import { businessPlan, managesTeam, requireAccount, signedIn, viewerTimezone } from "@/lib/business/access";
import * as api from "@/lib/business/api";
import { plural, shortDate } from "@/lib/business/format";
import { roleName } from "@/lib/business/labels";
import { ROLE_ACCESS, isFull, mayChange, planUse, rolesToGive, type Access } from "@/lib/business/team";
import type { BusinessPlan, TeamMember } from "@/lib/business/types";

export const metadata: Metadata = { title: "Team" };

type Props = PageProps<"/business/[account]/team">;

export default function TeamPage(props: Props) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Team {...props} />
    </Suspense>
  );
}

async function Team({ params }: Props) {
  const account = await requireAccount((await params).account);
  const { businessAccountId, role } = account;
  if (businessAccountId === null || role === null) notFound();
  if (!managesTeam(account)) return <NotYourRole title="Team" what="the team" />;
  const [members, me, plan, timezone] = await Promise.all([
    signedIn(() => api.team(businessAccountId)),
    signedIn(() => api.myId()),
    businessPlan(businessAccountId),
    viewerTimezone(),
  ]);
  const now = new Date();
  const rows = members.map((m): TeamRow => ({
    userId: m.userId,
    name: m.displayName || m.username || "A member",
    detail: [m.username && `@${m.username}`, since(m, timezone, now)].filter(Boolean).join(", "),
    role: m.role,
    roleName: roleName(m.role),
    look: m.membershipStatus === "ACTIVE" ? { label: "Active", tone: "green" } : m.invitationExpired ? { label: "Expired", tone: "red" } : { label: "Invited", tone: "amber" },
    invited: m.membershipStatus === "PENDING",
    self: m.userId === me,
    changeable: m.userId !== me && mayChange(role, m.role),
  }));
  const canGive: RoleChoice[] = rolesToGive(role).map(({ value, label }) => ({ value, label }));
  const seats = plan?.limits.find((l) => l.featureKey === "BUSINESS_TEAM_SEATS");
  const places = seats && seats.limit !== null
    ? isFull(seats)
      ? ` Your plan has no free place, so nobody can accept until someone leaves or the plan is bigger.`
      : ` ${seats.used} of ${plural(seats.limit, "place")} on your plan used.`
    : "";

  return (
    <>
      <PageHeader title="Team" description={`People who can work on ${account.name}`} />
      <PageBody>
        <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] xl:grid-rows-[auto_1fr]">
          <TeamList
            account={account.id}
            business={account.name}
            rows={rows}
            roles={role === "OWNER" ? [...canGive, { value: "OWNER", label: "Owner" }] : canGive}
          />
          <div className="min-w-0 xl:col-start-2 xl:row-span-2 xl:row-start-1">
            <InviteForm
              account={account.id}
              roles={canGive}
              note={`They accept it in the Diasporum app, under Settings, Business workspace, within 14 days.${places}`}
            />
          </div>
          {plan && <PlanUse plan={plan} />}
        </div>
        <h2 className="mt-2 text-lg font-bold text-ink">What each role can manage</h2>
        <RoleTable />
      </PageBody>
    </>
  );
}

function since(m: TeamMember, timezone: string, now: Date): string {
  const day = (iso: string) => shortDate(iso, timezone, now);
  if (m.acceptedAt) return `joined ${day(m.acceptedAt)}`;
  if (m.invitationExpired) return "didn't answer in time. Invite them again if you still want them";
  return [`invited ${day(m.invitedAt)}`, m.invitedByName && ` by ${m.invitedByName}`, m.invitationExpiresAt && `, until ${day(m.invitationExpiresAt)}`].filter(Boolean).join("");
}

const CURRENT = ["TRIALING", "ACTIVE", "PAST_DUE", "PAUSED"];

function PlanUse({ plan }: { plan: BusinessPlan }) {
  const { subscription } = plan;
  const limits = planUse(plan.limits);
  return (
    <Card
      title="What you use of your plan"
      aside={<span className="text-[13px] text-muted">{subscription && CURRENT.includes(subscription.status) ? subscription.displayName : "Free plan"}</span>}
    >
      <ul className="flex flex-col gap-4">
        {limits.map((l) => (
          <li key={l.featureKey} className="flex flex-col gap-1.5">
            <p className="flex justify-between gap-3 text-sm text-ink">
              {l.label} <span className="font-semibold tabular-nums">{l.text}</span>
            </p>
            {l.limit !== null && <ShareBar part={l.used} whole={l.limit} />}
          </li>
        ))}
      </ul>
      {limits.some(isFull) && <p className="mt-4 text-[13px] leading-[18px] text-muted">Contact Diasporum for a bigger plan. What you have stays as it is.</p>}
    </Card>
  );
}

const AREAS = [
  { key: "events", label: "Events" },
  { key: "shop", label: "Shop" },
  { key: "messages", label: "Messages" },
  { key: "ads", label: "Ads" },
  { key: "directory", label: "Directory" },
  { key: "team", label: "Team" },
] as const;

const words = (access: Access) => (access === true ? "Yes" : access === false ? "No" : access);

/** A table with room for it, and one list per role on a phone. */
function RoleTable() {
  return (
    <Card flush>
      <table className="hidden w-full text-sm md:table">
        <thead>
          <tr className="border-b border-line text-left text-[13px] text-muted">
            <th scope="col" className="py-3 pl-5 pr-2 font-medium">Role</th>
            {AREAS.map((a) => <th key={a.key} scope="col" className="px-2 py-3 font-medium last:pr-5">{a.label}</th>)}
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {ROLE_ACCESS.map((r) => (
            <tr key={r.role}>
              <th scope="row" className="py-3 pl-5 pr-2 text-left font-semibold text-ink">{r.label}</th>
              {AREAS.map((a) => (
                <td key={a.key} className={`px-2 py-3 last:pr-5 ${r[a.key] === false ? "text-muted" : "text-ink"}`}>{words(r[a.key])}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <ul className="divide-y divide-line md:hidden">
        {ROLE_ACCESS.map((r) => (
          <li key={r.role} className="px-5 py-4">
            <p className="text-[15px] font-semibold text-ink">{r.label}</p>
            <dl className="mt-1">
              {AREAS.map((a) => (
                <div key={a.key} className="flex justify-between gap-4 py-1 text-sm">
                  <dt className="text-ink-soft">{a.label}</dt>
                  <dd className={`text-right ${r[a.key] === false ? "text-muted" : "font-medium text-ink"}`}>{words(r[a.key])}</dd>
                </div>
              ))}
            </dl>
          </li>
        ))}
      </ul>
    </Card>
  );
}

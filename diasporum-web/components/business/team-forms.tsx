"use client";

import { useState } from "react";
import { changeRole, invite, leave, remove } from "@/app/business/[account]/team/actions";
import type { StatusLook } from "@/lib/business/labels";
import { Card, Field, INPUT, Notice, PRIMARY, SECONDARY, SELECT, Status } from "./ui";
import { useChange } from "./use-change";

export interface RoleChoice {
  value: string;
  label: string;
}

/** Asks someone on Diasporum to join the team. */
export function InviteForm({ account, roles, note }: { account: string; roles: RoleChoice[]; note: string }) {
  const first = roles.find((r) => r.value === "EDITOR")?.value ?? roles[0].value;
  const [username, setUsername] = useState("");
  const [role, setRole] = useState(first);
  const [sent, setSent] = useState<string | null>(null);
  const { error, busy, run } = useChange();
  return (
    <Card title="Invite someone">
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          setSent(null);
          run(() => invite(account, username, role), () => {
            setSent(username.trim().replace(/^@/, ""));
            setUsername("");
            setRole(first);
          });
        }}
      >
        <Field label="Diasporum username">
          <input value={username} onChange={(e) => setUsername(e.target.value)} required maxLength={62} autoCapitalize="none" autoCorrect="off" autoComplete="off" spellCheck={false} placeholder="@username" className={INPUT} />
        </Field>
        <Field label="Role">
          <select value={role} onChange={(e) => setRole(e.target.value)} className={SELECT}>
            {roles.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
          </select>
        </Field>
        {error && <Notice tone="red" role="alert">{error}</Notice>}
        {sent && !busy && <Notice tone="green" role="status">Invitation sent to @{sent}.</Notice>}
        <button type="submit" disabled={busy} className={`self-start ${PRIMARY}`}>{busy ? "Sending…" : "Send invitation"}</button>
        <p className="text-[13px] leading-[18px] text-muted">{note}</p>
      </form>
    </Card>
  );
}

export interface TeamRow {
  userId: string;
  name: string;
  /** "@samuel, joined 12 Dec" */
  detail: string;
  role: string;
  roleName: string;
  look: StatusLook;
  invited: boolean;
  self: boolean;
  /** Whether the viewer ranks above this person. */
  changeable: boolean;
}

/** The team and open invitations. One question is open at a time. */
export function TeamList({ account, business, rows, roles }: { account: string; business: string; rows: TeamRow[]; roles: RoleChoice[] }) {
  const [open, setOpen] = useState<{ userId: string; ask: "role" | "remove" } | null>(null);
  const close = () => setOpen(null);
  return (
    <Card title="Members" flush>
      <ul className="divide-y divide-line">
        {rows.map((m) => {
          const ask = open?.userId === m.userId ? open.ask : null;
          return (
            <li key={m.userId} className="flex flex-col gap-4 px-5 py-4">
              <div className="grid items-center gap-x-4 gap-y-3 sm:grid-cols-[minmax(0,1fr)_8.5rem_14.5rem]">
                <div className="min-w-0">
                  <p className="text-[15px] font-semibold leading-5 text-ink [overflow-wrap:anywhere]">{m.name}{m.self && <span className="font-normal text-muted"> (you)</span>}</p>
                  <p className="mt-0.5 text-[13px] leading-[18px] text-muted [overflow-wrap:anywhere]">{m.detail}</p>
                </div>
                <div className="flex items-center justify-between gap-1.5 text-sm text-ink sm:flex-col sm:items-start">
                  {m.roleName}
                  <Status look={m.look} />
                </div>
                <div className="flex flex-wrap gap-2 empty:hidden sm:justify-end">
                  {!ask && m.changeable && !m.invited && (
                    <button type="button" onClick={() => setOpen({ userId: m.userId, ask: "role" })} className={SECONDARY}>
                      Change role<span className="sr-only"> of {m.name}</span>
                    </button>
                  )}
                  {!ask && (m.changeable || (m.self && m.role !== "OWNER")) && (
                    <button type="button" onClick={() => setOpen({ userId: m.userId, ask: "remove" })} className={SECONDARY}>
                      {m.self ? "Leave" : m.invited ? "Withdraw" : "Remove"}<span className="sr-only"> {m.self ? business : m.name}</span>
                    </button>
                  )}
                </div>
              </div>
              {ask === "role" && <RoleForm account={account} business={business} member={m} roles={roles} close={close} />}
              {ask === "remove" && <RemoveForm account={account} business={business} member={m} close={close} />}
            </li>
          );
        })}
      </ul>
    </Card>
  );
}

interface Question {
  account: string;
  business: string;
  member: TeamRow;
  close: () => void;
}

function RoleForm({ account, business, member, roles, close }: Question & { roles: RoleChoice[] }) {
  const [role, setRole] = useState(member.role);
  const { error, busy, run } = useChange();
  const handOver = role === "OWNER";
  return (
    <form
      className="flex flex-col gap-4 rounded-[10px] bg-background p-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (role === member.role) close();
        else run(() => changeRole(account, member.userId, role), close);
      }}
    >
      <div className="sm:max-w-xs">
        <Field label={`New role for ${member.name}`}>
          <select value={role} onChange={(e) => setRole(e.target.value)} className={SELECT}>
            {roles.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
          </select>
        </Field>
      </div>
      {handOver && (
        <Notice tone="amber">
          {member.name} becomes the owner of {business}, and you become an administrator. Only {member.name} can change that back.
        </Notice>
      )}
      <Answers error={error} busy={busy} yes={handOver ? "Make owner" : "Save role"} busyText="Saving…" close={close} />
    </form>
  );
}

function RemoveForm({ account, business, member, close }: Question) {
  const { error, busy, run } = useChange();
  const { name, self, invited } = member;
  return (
    <form
      className="flex flex-col gap-4 rounded-[10px] bg-background p-4"
      onSubmit={(e) => {
        e.preventDefault();
        run(() => (self ? leave(account) : remove(account, member.userId, invited)), close);
      }}
    >
      <p className="text-sm leading-[22px] text-ink">
        {self
          ? `You will no longer be able to work on ${business}. To come back you need a new invitation.`
          : invited
            ? `The invitation to ${name} stops working.`
            : `${name} can no longer work on ${business}, starting now.`}
      </p>
      <Answers
        error={error}
        busy={busy}
        yes={self ? "Leave the team" : invited ? "Withdraw invitation" : "Remove from the team"}
        busyText={self ? "Leaving…" : invited ? "Withdrawing…" : "Removing…"}
        close={close}
      />
    </form>
  );
}

function Answers({ error, busy, yes, busyText, close }: { error: string | null; busy: boolean; yes: string; busyText: string; close: () => void }) {
  return (
    <>
      {error && <Notice tone="red" role="alert">{error}</Notice>}
      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={busy} className={PRIMARY}>{busy ? busyText : yes}</button>
        <button type="button" disabled={busy} onClick={close} className={SECONDARY}>Cancel</button>
      </div>
    </>
  );
}

import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { Suspense } from "react";
import { Bars } from "@/components/business/bars";
import { ArchiveButton, Composer } from "@/components/business/chat-composer";
import { LookForMessages, MarkRead } from "@/components/business/chat-live";
import { NotYourRole } from "@/components/business/no-shop";
import { CountChart } from "@/components/business/series-charts";
import { ShowFromTop } from "@/components/business/show-from-top";
import { Card, Empty, PageBody, PageHeader, PageSkeleton, PillLink, PillRow, RangeHeading, SECONDARY, Status } from "@/components/business/ui";
import {
  can, managesDirectory, managesEvents, managesMessages, orNotFound, pickShop, requireAccount, signedIn, viewerTimezone, type Account,
} from "@/lib/business/access";
import * as api from "@/lib/business/api";
import { CHAT_TABS, aboutRows, chatSubject, chatTab, fileLabel, isOfAccount, isOwn, parseHistory, previewLine } from "@/lib/business/chats";
import { count, initials, shortTime } from "@/lib/business/format";
import { orderStatus } from "@/lib/business/labels";
import { accountPath, isUuid, param } from "@/lib/business/paths";
import { parseDays } from "@/lib/business/series";
import type { ChatMessage, ChatSide, Conversation, ConversationThread } from "@/lib/business/types";
import { notFound } from "next/navigation";

export const metadata: Metadata = { title: "Messages" };

type Props = PageProps<"/business/[account]/messages">;

const PAGE_SIZE = 20;
const PART = 50;

export default function MessagesPage(props: Props) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Messages {...props} />
    </Suspense>
  );
}

/** The newest messages of a conversation, oldest first, and whether there are older ones. */
async function history(chatId: string, parts: number): Promise<{ messages: ChatMessage[]; more: boolean }> {
  const messages: ChatMessage[] = [];
  let beforeSeq: string | undefined;
  for (let i = 0; i < parts; i++) {
    const page = await api.chatMessages(chatId, { beforeSeq, size: PART });
    messages.push(...page.items);
    if (!page.nextCursor) return { messages: messages.reverse(), more: false };
    beforeSeq = page.nextCursor;
  }
  return { messages: messages.reverse(), more: true };
}

async function Messages({ params, searchParams }: Props) {
  const account = await requireAccount((await params).account);
  if (!managesMessages(account)) return <NotYourRole title="Messages" what="messages" />;
  const query = await searchParams;
  const days = parseDays(param(query.days));
  const tab = chatTab(param(query.show));
  const cursor = param(query.cursor);
  const chosen = isUuid(param(query.chat)) ? param(query.chat) : null;
  const parts = parseHistory(param(query.parts));
  const timezone = await viewerTimezone();
  const business = account.businessAccountId;

  const [list, report, thread, past] = await Promise.all([
    signedIn(() => api.conversations(business, {
      mailbox: tab.mailbox, archivedOnly: tab.show === "ARCHIVED" || undefined, cursor: cursor || undefined, size: PAGE_SIZE,
    })),
    signedIn(() => api.conversationReport(business, { days, timezone })),
    chosen ? orNotFound(() => api.getConversation(chosen)) : null,
    chosen ? orNotFound(() => history(chosen, parts)) : null,
  ]);
  if (thread && !isOfAccount(thread.conversation, business)) notFound();

  const now = new Date();
  const keep = { shop: param(query.shop) || null, days: query.days ? days : null, show: tab.show === "ALL" ? null : tab.show };
  const href = (change: Record<string, string | number | null>) => accountPath(account.id, "messages", { ...keep, ...change });
  // Someone who opened a chat but never wrote isn't worth a row.
  const rows = list.items.filter((c) => c.lastMessageAt !== null || c.id === chosen);
  const about = aboutRows(report.mailboxes);

  return (
    <>
      <LookForMessages />
      <PageHeader
        title="Messages"
        description={account.role ? `People who wrote to ${account.name}` : "People who wrote about your own shop, events and directory profiles"}
      />
      <PageBody>
        <div className={chosen ? "hidden lg:block" : ""}>
          <PillRow label="Which conversations">
            {CHAT_TABS.map((t) => (
              <PillLink key={t.show} href={href({ show: t.show === "ALL" ? null : t.show })} active={t.show === tab.show}>{t.label}</PillLink>
            ))}
          </PillRow>
        </div>

        <div className="grid items-stretch overflow-clip rounded-2xl border border-line bg-white lg:h-[700px] lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
          <div className={`min-w-0 flex-col lg:overflow-y-auto lg:border-r lg:border-line ${chosen ? "hidden lg:flex" : "flex"}`}>
            {rows.length === 0 ? (
              <Empty title={cursor ? "No older conversations" : tab.show === "ARCHIVED" ? "Nothing is archived" : "No conversations here"}>
                {!cursor && tab.show === "ALL" && "When someone writes to you in the app, you can answer them here."}
              </Empty>
            ) : (
              <ul aria-label="Conversations" className="divide-y divide-line border-b border-line">
                {rows.map((c) => (
                  <ChatRow
                    key={c.id}
                    chat={c}
                    href={href({ cursor: cursor || null, chat: c.id })}
                    open={c.id === chosen}
                    time={c.lastMessageAt ? shortTime(c.lastMessageAt, timezone, now) : ""}
                  />
                ))}
              </ul>
            )}
            {(cursor || list.nextCursor) && (
              <nav aria-label="Conversation pages" className="flex flex-wrap gap-2 p-4">
                {cursor && <Link href={href({})} className={SECONDARY}>Newest</Link>}
                {list.nextCursor && <Link href={href({ cursor: list.nextCursor })} className={SECONDARY}>Older conversations</Link>}
              </nav>
            )}
          </div>
          {thread && past ? (
            <Thread
              key={thread.conversation.id}
              account={account}
              thread={thread}
              messages={past.messages}
              back={href({ cursor: cursor || null })}
              older={past.more && parts < 10 ? href({ cursor: cursor || null, chat: thread.conversation.id, parts: parts + 1 }) : null}
              timezone={timezone}
              now={now}
            />
          ) : (
            <p className="hidden place-self-center px-6 text-center text-sm text-ink-soft lg:block">Pick a conversation to read it.</p>
          )}
        </div>

        <div className={`flex-col gap-5 ${chosen ? "hidden lg:flex" : "flex"}`}>
          <RangeHeading title="Messages over time" days={days} href={(d) => href({ days: d, cursor: cursor || null, chat: chosen })} />
          <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
            <CountChart heading="New conversations" series={report.conversations} days={days} one="conversation" />
            <Card title="What people write about">
              {about.length === 0
                ? <p className="text-sm text-muted">Nobody wrote to you in this time.</p>
                : <Bars rows={about.map((r) => ({ ...r, text: count(r.value) }))} />}
            </Card>
          </div>
        </div>
      </PageBody>
    </>
  );
}

function Avatar({ side }: { side: ChatSide }) {
  return (
    <span aria-hidden="true" className="relative grid size-10 shrink-0 place-items-center overflow-hidden rounded-full bg-brand-100 text-[13px] font-bold text-brand-800">
      {side.avatarUrl ? <Image src={side.avatarUrl} alt="" fill unoptimized sizes="40px" className="object-cover" /> : initials(side.displayName)}
    </span>
  );
}

function ChatRow({ chat: c, href, open, time }: { chat: Conversation; href: string; open: boolean; time: string }) {
  const fresh = c.unreadCount > 0 && !open;
  return (
    <li>
      <Link href={href} scroll={false} aria-current={open ? "true" : undefined} className={`flex items-start gap-3 px-5 py-3.5 ${open ? "bg-brand-50" : "hover:bg-background"}`}>
        <Avatar side={c.other} />
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="flex justify-between gap-3">
            <span className="truncate text-sm font-semibold text-ink">{c.other.displayName}</span>
            <span className="shrink-0 text-[13px] leading-5 text-muted">{time}</span>
          </span>
          {c.contextTitle && <span className="truncate text-[13px] font-medium leading-[18px] text-brand-700">{c.contextTitle}</span>}
          <span className="flex items-center gap-2">
            <span className={`min-w-0 flex-1 truncate text-sm leading-[22px] ${fresh ? "font-semibold text-ink" : "text-ink-soft"}`}>
              {previewLine(c)}
            </span>
            {fresh && (
              <span className="min-w-[22px] rounded-full bg-brand-700 px-1.5 text-center text-xs font-bold leading-[22px] text-white">
                {c.unreadCount > 99 ? "99+" : c.unreadCount}<span className="sr-only"> unread</span>
              </span>
            )}
          </span>
        </span>
      </Link>
    </li>
  );
}

function Thread({ account, thread, messages, back, older, timezone, now }: {
  account: Account;
  thread: ConversationThread;
  messages: ChatMessage[];
  back: string;
  older: string | null;
  timezone: string;
  now: Date;
}) {
  const { conversation: c, context } = thread;
  const title = context?.title ?? c.contextTitle;
  const subtitle = context?.available === false ? "No longer available" : context?.subtitle ?? c.contextSubtitle;
  const subject = context?.available === false ? null : chatSubject(c);
  const shop = pickShop(account, subject?.query.shop);
  const maySee = subject !== null && (subject.needs ? can(shop, subject.needs)
    : subject.page === "events" ? managesEvents(account) : managesDirectory(account));
  return (
    <section aria-label={`Conversation with ${c.other.displayName}`} className="flex min-h-0 min-w-0 flex-col">
      <ShowFromTop />
      <MarkRead chatId={c.id} unread={c.unreadCount} />
      <div className="flex flex-wrap items-center gap-3 px-5 py-3.5">
        <Link href={back} className="w-full text-sm font-semibold text-brand-700 hover:underline lg:hidden">Back to all conversations</Link>
        <Avatar side={c.other} />
        <h2 className="min-w-0 flex-1 truncate text-base font-bold text-ink">{c.other.displayName}</h2>
        <ArchiveButton chatId={c.id} archived={c.archivedAt !== null} />
      </div>
      {title && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-line bg-background px-5 py-2.5">
          <div className="min-w-0 flex-1">
            <p className="flex flex-wrap items-center gap-2 text-sm font-semibold text-ink">
              <span className="min-w-0 truncate">{title}</span>
              {c.contextType === "SHOP_ORDER" && context?.status && <Status look={orderStatus(context.status)} />}
            </p>
            {subtitle && <p className="truncate text-[13px] text-muted">{subtitle}</p>}
          </div>
          {subject && maySee && <Link href={accountPath(account.id, subject.page, subject.query)} className={SECONDARY}>{subject.label}</Link>}
        </div>
      )}
      {/* Reversed around one list: the browser keeps it scrolled to the newest message. */}
      <div tabIndex={0} role="region" aria-label="Messages" className="flex max-h-[60dvh] min-h-[280px] flex-1 flex-col-reverse overflow-y-auto border-t border-line px-5 py-5 lg:max-h-none lg:min-h-0">
        <ol className="flex flex-col gap-3.5">
          {older && (
            <li className="self-center">
              <Link href={older} scroll={false} className="text-sm font-semibold text-brand-700 hover:underline">Show older messages</Link>
            </li>
          )}
          {messages.length === 0 && <li className="self-center text-sm text-muted">Nothing written yet. Say hello.</li>}
          {messages.map((m) => <Bubble key={m.id} message={m} chat={c} time={shortTime(m.createdAt, timezone, now)} />)}
        </ol>
      </div>
      {c.status === "ACCEPTED"
        ? <Composer chatId={c.id} />
        : <p className="border-t border-line px-5 py-4 text-sm text-ink-soft">{c.other.displayName} has to accept this conversation in the app first.</p>}
    </section>
  );
}

function Bubble({ message: m, chat, time }: { message: ChatMessage; chat: Conversation; time: string }) {
  const own = isOwn(m, chat.self);
  const file = (assetId: string) => `/business/file/${chat.id}/${m.id}/${assetId}`;
  return (
    <li className={`flex max-w-[85%] flex-col gap-1 sm:max-w-[80%] ${own ? "items-end self-end" : "items-start self-start"}`}>
      <div className={`flex flex-col gap-2.5 rounded-[14px] px-3.5 py-2.5 text-sm leading-[21px] text-ink ${own ? "bg-brand-100" : "bg-background"}`}>
        {m.body && <p className="whitespace-pre-line [overflow-wrap:anywhere]">{m.body}</p>}
        {m.attachments.map((a, i) => a.mimeType.startsWith("image/") ? (
          <a key={a.assetId} href={file(a.assetId)} target="_blank" rel="noopener noreferrer" className="relative block h-36 w-48 max-w-full overflow-hidden rounded-[10px] bg-line">
            <Image src={file(a.assetId)} alt={`Photo ${i + 1}, opens larger`} fill unoptimized sizes="192px" className="object-cover" />
          </a>
        ) : (
          <a key={a.assetId} href={file(a.assetId)} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center rounded-[10px] border border-[#d3cfc8] bg-white px-3.5 font-semibold text-ink hover:bg-background">
            Open {fileLabel(a.mimeType)}
          </a>
        ))}
      </div>
      <p className="text-xs leading-4 text-muted">
        {own ? <span className="sr-only">You, </span> : <span className="sr-only">{chat.other.displayName}, </span>}
        {time}{own && m.actorDisplayName ? `, ${m.actorDisplayName}` : ""}
      </p>
    </li>
  );
}

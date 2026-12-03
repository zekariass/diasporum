/**
 * Post overflow (···) menu → ActionSheet groups.
 * Spec: docs/design/social/SOCIAL_COMPONENT_GUIDELINES.md §11.
 *
 * Groups (empty groups are skipped by ActionSheet):
 *   1. Viewer actions — Save lives in the action bar (SOCIAL_FEED_DESIGN §3.2
 *      removes the duplicate); Copy link needs a clipboard dependency and
 *      Not interested needs backend → nothing here yet.
 *   2. About the author — Follow / Unfollow (when relationship is known),
 *      Block (exists: /social/blocks).
 *   3. Owner or moderator — Edit · Close poll · Mark help resolved · Delete.
 *      Backend allows author OR moderator for all four (FeedService).
 *   4. Safety — Report, with a second page of human-readable reasons.
 */
import type { ActionSheetItem } from "@/shared/components/social/action-sheet";

import { FeedStrings, REPORT_REASON_LABELS } from "../strings";
import type { FeedItem, ReportReason } from "../types/feed-types";

export interface PostMenuOptions {
  item: FeedItem;
  isOwner: boolean;
  canManage: boolean;
  /** undefined = relationship unknown on this screen → no follow row. */
  following?: boolean;
  onFollowToggle?: () => void;
  onBlock?: () => void;
  onEdit?: () => void;
  onClosePoll?: () => void;
  onMarkResolved?: () => void;
  onDelete?: () => void;
  onReport?: (reason: ReportReason) => void;
}

const M = FeedStrings.menu;

export function buildPostMenu(o: PostMenuOptions): ActionSheetItem[][] {
  const { item } = o;
  const isPoll = item.contentType === "POLL";
  const handle = item.author?.username
    ? `@${item.author.username}`
    : (item.author?.displayName ?? "this member");

  const author: ActionSheetItem[] = [];
  if (!o.isOwner && item.author?.id) {
    if (o.following !== undefined && o.onFollowToggle) {
      author.push({
        key: "follow",
        label: o.following ? M.unfollow(handle) : M.follow(handle),
        icon: o.following ? "person-remove-outline" : "person-add-outline",
        onPress: o.onFollowToggle,
      });
    }
    if (o.onBlock) {
      author.push({
        key: "block",
        label: M.block(handle),
        icon: "ban-outline",
        confirm: { message: M.blockConfirm(handle), confirmLabel: "Block" },
        destructive: true,
        onPress: o.onBlock,
      });
    }
  }

  const manage: ActionSheetItem[] = [];
  if (o.canManage) {
    if (o.onEdit) {
      manage.push({
        key: "edit",
        label: M.edit,
        icon: "create-outline",
        accessibilityLabel: "Edit post",
        onPress: o.onEdit,
      });
    }
    if (isPoll && item.payload?.poll?.status === "ACTIVE" && o.onClosePoll) {
      manage.push({
        key: "close-poll",
        label: M.closePoll,
        icon: "lock-closed-outline",
        confirm: {
          message: M.closePollConfirm,
          confirmLabel: M.closePoll,
          confirmA11yLabel: "Confirm close poll",
          cancelA11yLabel: "Cancel close",
        },
        onPress: o.onClosePoll,
      });
    }
    const helpStatus = item.payload?.helpStatus as string | undefined;
    if (
      item.contentType === "COMMUNITY_HELP" &&
      (helpStatus === "OPEN" || helpStatus === "PAUSED") &&
      o.onMarkResolved
    ) {
      manage.push({
        key: "resolve",
        label: M.markResolved,
        icon: "checkmark-circle-outline",
        onPress: o.onMarkResolved,
      });
    }
    if (o.onDelete) {
      manage.push({
        key: "delete",
        label: M.delete,
        icon: "trash-outline",
        destructive: true,
        accessibilityLabel: "Delete post",
        confirm: {
          message: M.deleteConfirm,
          confirmLabel: M.delete,
          confirmA11yLabel: "Confirm delete",
          cancelA11yLabel: "Cancel delete",
        },
        onPress: o.onDelete,
      });
    }
  }

  const safety: ActionSheetItem[] = [];
  if (!o.isOwner && o.onReport) {
    const report = o.onReport;
    safety.push({
      key: "report",
      label: isPoll ? M.reportPoll : M.report,
      icon: "flag-outline",
      destructive: true,
      page: {
        title: M.reportTitle,
        items: REPORT_REASON_LABELS.map(({ reason, label }) => ({
          key: reason,
          label,
          onPress: () => report(reason),
        })),
      },
    });
  }

  return [author, manage, safety];
}

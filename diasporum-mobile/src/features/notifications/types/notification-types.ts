/**
 * In-app notification wire types — mirror NotificationInboxService records
 * (NotificationView, NotificationPage, UnreadCount).
 */

export interface NotificationView {
  id: string;
  /** Backend `notification_type` enum, e.g. FOLLOW, COMMENT, DM_MESSAGE. */
  type: string;
  title: string;
  body: string | null;
  /** What the notification points at, e.g. USER, FEED_POST, CONVERSATION. */
  targetType: string | null;
  targetId: string | null;
  read: boolean;
  createdAt: string;
}

export interface NotificationPage {
  items: NotificationView[];
  nextCursor: string | null;
}

export interface NotificationUnreadCount {
  unread: number;
}

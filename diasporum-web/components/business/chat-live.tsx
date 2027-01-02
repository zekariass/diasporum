"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { markRead } from "@/app/business/[account]/messages/actions";

const EVERY_MS = 20_000;

/** Looks for new messages while the page is in front, and as soon as it comes back. */
export function LookForMessages() {
  const router = useRouter();
  useEffect(() => {
    const look = () => {
      if (document.visibilityState === "visible") router.refresh();
    };
    const timer = setInterval(look, EVERY_MS);
    document.addEventListener("visibilitychange", look);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", look);
    };
  }, [router]);
  return null;
}

/** The open conversation counts as read once it is in front, also when more arrives while it is open. */
export function MarkRead({ chatId, unread }: { chatId: string; unread: number }) {
  useEffect(() => {
    if (unread === 0) return;
    const read = () => {
      if (document.visibilityState !== "visible") return;
      document.removeEventListener("visibilitychange", read);
      void markRead(chatId);
    };
    document.addEventListener("visibilitychange", read);
    read();
    return () => document.removeEventListener("visibilitychange", read);
  }, [chatId, unread]);
  return null;
}

"use client";

import { useId, useRef, useState } from "react";
import { archive, send } from "@/app/business/[account]/messages/actions";
import { FILE_TYPES, MAX_FILES, fileLabel } from "@/lib/business/chats";
import { shrink } from "./shrink";
import { INPUT, Notice, PRIMARY, SECONDARY } from "./ui";
import { useChange } from "./use-change";

interface Attached {
  id: string;
  name: string;
}

const PHOTOS = ["image/jpeg", "image/png", "image/webp"];
const MAX_BYTES = 8 * 1024 * 1024;

async function upload(file: File): Promise<{ id: string } | { error: string }> {
  const photo = PHOTOS.includes(file.type);
  if (!photo && !FILE_TYPES.includes(file.type)) {
    return { error: `${file.name} can't be sent. Use a photo, a PDF, or a Word, Excel, PowerPoint or text file.` };
  }
  let body: Blob = file;
  if (photo) {
    try {
      body = await shrink(file);
    } catch {
      return { error: `${file.name} can't be read as a photo.` };
    }
  }
  if (body.size > MAX_BYTES) return { error: `${file.name} is too large. Files can be up to 8 MB.` };
  try {
    const response = await fetch("/business/upload?for=message", { method: "POST", headers: { "Content-Type": photo ? "image/jpeg" : file.type }, body });
    const answer = (await response.json()) as { mediaId?: string; error?: string };
    return response.ok && answer.mediaId ? { id: answer.mediaId } : { error: answer.error ?? "The file couldn't be sent. Try again." };
  } catch {
    return { error: "The file couldn't be sent. Check your connection and try again." };
  }
}

/** Where a reply is written. What was typed stays when sending doesn't work. */
export function Composer({ chatId }: { chatId: string }) {
  const [text, setText] = useState("");
  const [files, setFiles] = useState<Attached[]>([]);
  const [adding, setAdding] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const { error, busy, run } = useChange();
  // Kept until the message is sent: sending the same one again then can't make two.
  const messageId = useRef<string | null>(null);
  const fileInput = useId();
  const empty = !text.trim() && files.length === 0;

  function submit() {
    if (busy || adding || empty) return;
    setProblem(null);
    messageId.current ??= crypto.randomUUID();
    const message = { id: messageId.current, text, files: files.map((f) => f.id) };
    run(() => send(chatId, message), () => {
      messageId.current = null;
      setText("");
      setFiles([]);
    });
  }

  async function add(chosen: File[]) {
    const room = MAX_FILES - files.length;
    setProblem(chosen.length > room ? `You can send ${MAX_FILES} photos or files at once. The rest were left out.` : null);
    setAdding(true);
    for (const file of chosen.slice(0, room)) {
      const result = await upload(file);
      if ("error" in result) {
        setProblem(result.error);
        break;
      }
      messageId.current = null;
      setFiles((all) => [...all, { id: result.id, name: PHOTOS.includes(file.type) ? file.name : `${fileLabel(file.type)}: ${file.name}` }]);
    }
    setAdding(false);
  }

  const words = problem ?? error;
  return (
    <form
      className="flex flex-col gap-2.5 border-t border-line px-5 py-3.5"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      {words && <Notice tone="red" role="alert">{words}</Notice>}
      {files.length > 0 && (
        <ul aria-label="Added to this message" className="flex flex-wrap gap-2">
          {files.map((f) => (
            <li key={f.id} className="flex min-w-0 max-w-full items-center gap-1 rounded-lg border border-line bg-background pl-3 text-[13px] text-ink">
              <span className="truncate">{f.name}</span>
              <button type="button" aria-label={`Remove ${f.name}`} disabled={busy} onClick={() => setFiles((all) => all.filter((x) => x.id !== f.id))} className="grid size-9 shrink-0 place-items-center text-ink-soft hover:text-ink">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" className="size-4" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="flex items-end gap-2">
        <input
          id={fileInput}
          type="file"
          multiple
          accept={[...PHOTOS, ...FILE_TYPES].join(",")}
          disabled={busy || adding || files.length >= MAX_FILES}
          className="peer sr-only"
          onChange={(e) => {
            const chosen = [...(e.target.files ?? [])];
            e.target.value = "";
            if (chosen.length > 0) void add(chosen);
          }}
        />
        <label
          htmlFor={fileInput}
          className="grid size-11 shrink-0 cursor-pointer place-items-center rounded-[10px] border border-[#d3cfc8] text-ink hover:bg-background peer-focus-visible:ring-4 peer-focus-visible:ring-brand-500/15 peer-disabled:cursor-not-allowed peer-disabled:opacity-50"
        >
          <span className="sr-only">Add a photo or file</span>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="size-5" aria-hidden="true">
            <path d="M20 11l-8.5 8.5a5 5 0 0 1-7-7L13 4a3.3 3.3 0 0 1 4.7 4.7l-8.4 8.4a1.7 1.7 0 0 1-2.4-2.4L14.5 7" />
          </svg>
        </label>
        <textarea
          aria-label="Your reply"
          rows={Math.min(6, text.split("\n").length)}
          maxLength={10_000}
          value={text}
          disabled={busy}
          onChange={(e) => {
            messageId.current = null;
            setText(e.target.value);
          }}
          onKeyDown={(e) => {
            // Enter sends where there is a keyboard; on a phone it starts a new line.
            if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing || !window.matchMedia("(pointer: fine)").matches) return;
            e.preventDefault();
            submit();
          }}
          placeholder="Write a reply"
          className={`${INPUT} min-w-0 flex-1 resize-none py-3 leading-5`}
        />
        <button type="submit" disabled={busy || adding || empty} className={PRIMARY}>{busy ? "Sending…" : adding ? "Adding…" : "Send"}</button>
      </div>
    </form>
  );
}

export function ArchiveButton({ chatId, archived }: { chatId: string; archived: boolean }) {
  const { error, busy, run } = useChange();
  return (
    <div className="flex flex-col items-end gap-2">
      <button type="button" disabled={busy} onClick={() => run(() => archive(chatId, !archived))} className={SECONDARY}>
        {archived ? "Move to inbox" : "Archive"}
      </button>
      {error && <Notice tone="red" role="alert">{error}</Notice>}
    </div>
  );
}

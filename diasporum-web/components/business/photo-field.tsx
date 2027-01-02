"use client";

import Image from "next/image";
import { useId, useState } from "react";
import { Notice } from "./ui";

const LONGEST_SIDE = 2048;

/** Makes a phone photo small enough to send, as JPEG on white. Throws when the browser can't read the file. */
async function shrink(file: File): Promise<Blob> {
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  const scale = Math.min(1, LONGEST_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const context = canvas.getContext("2d");
  if (!context) throw new Error("No canvas");
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return new Promise((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("No picture"))), "image/jpeg", 0.85));
}

type Purpose = "product" | "event" | "business";

async function upload(file: File, purpose: Purpose): Promise<{ mediaId: string; preview: string } | { error: string }> {
  let photo: Blob;
  try {
    photo = await shrink(file);
  } catch {
    return { error: `${file.name} can't be read as a photo. Use a JPEG, PNG or WebP picture.` };
  }
  try {
    const response = await fetch(`/business/upload?for=${purpose}`, { method: "POST", headers: { "Content-Type": "image/jpeg" }, body: photo });
    const body = (await response.json()) as { mediaId?: string; error?: string };
    if (response.ok && body.mediaId) return { mediaId: body.mediaId, preview: URL.createObjectURL(photo) };
    return { error: body.error ?? "The photo couldn't be saved. Try again." };
  } catch {
    return { error: "The photo couldn't be sent. Check your connection and try again." };
  }
}

/** Photos in the order people see them. */
export function PhotoField({ photos, urls, max, purpose, lead = true, disabled, onChange, onBusy }: {
  photos: string[];
  /** Addresses of the photos that are saved already. */
  urls: Record<string, string>;
  max: number;
  purpose: Purpose;
  /** The first of several is the one shown in lists. */
  lead?: boolean;
  disabled: boolean;
  onChange: (change: (photos: string[]) => string[]) => void;
  onBusy: (busy: boolean) => void;
}) {
  const inputId = useId();
  const [previews, setPreviews] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function add(files: File[]) {
    const room = max - photos.length;
    setError(files.length > room ? `Only ${max === 1 ? "one photo fits" : `${max} photos fit`}. The rest were left out.` : null);
    setBusy(true);
    onBusy(true);
    for (const file of files.slice(0, room)) {
      const result = await upload(file, purpose);
      if ("error" in result) {
        setError(result.error);
        break;
      }
      setPreviews((all) => ({ ...all, [result.mediaId]: result.preview }));
      onChange((all) => [...all, result.mediaId]);
    }
    setBusy(false);
    onBusy(false);
  }

  const move = (index: number, by: number) => onChange((all) => {
    const next = [...all];
    [next[index], next[index + by]] = [next[index + by], next[index]];
    return next;
  });

  return (
    <div className="flex flex-col gap-3">
      <ul className="flex flex-wrap gap-3">
        {photos.map((id, i) => {
          const url = previews[id] ?? urls[id];
          return (
            <li key={id} className="flex w-[120px] flex-col gap-1.5">
              <div className="relative size-[120px] overflow-hidden rounded-xl border border-line bg-brand-50">
                {url && <Image src={url} alt={`Photo ${i + 1}`} fill unoptimized sizes="120px" className="object-cover" />}
                {i === 0 && max > 1 && lead && <span className="absolute left-1.5 top-1.5 rounded-full bg-white px-2 py-0.5 text-xs font-semibold text-ink">Main</span>}
              </div>
              <div className="flex justify-between">
                {max > 1 && (
                  <>
                    <PhotoButton label={`Move photo ${i + 1} earlier`} disabled={disabled || busy || i === 0} onClick={() => move(i, -1)} d="M14 6l-6 6 6 6" />
                    <PhotoButton label={`Move photo ${i + 1} later`} disabled={disabled || busy || i === photos.length - 1} onClick={() => move(i, 1)} d="M10 6l6 6-6 6" />
                  </>
                )}
                <PhotoButton label={`Remove photo ${i + 1}`} disabled={disabled || busy} onClick={() => onChange((all) => all.filter((p) => p !== id))} d="M6 6l12 12M18 6 6 18" />
              </div>
            </li>
          );
        })}
        {photos.length < max && (
          <li>
            <input
              id={inputId}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              multiple={max > 1}
              disabled={disabled || busy}
              className="peer sr-only"
              onChange={(e) => {
                const files = [...(e.target.files ?? [])];
                e.target.value = "";
                if (files.length > 0) void add(files);
              }}
            />
            <label
              htmlFor={inputId}
              className="grid size-[120px] cursor-pointer place-items-center rounded-xl border border-dashed border-[#d3cfc8] px-2 text-center text-sm font-semibold text-brand-700 hover:bg-background peer-focus-visible:ring-4 peer-focus-visible:ring-brand-500/15 peer-disabled:cursor-not-allowed peer-disabled:text-muted"
            >
              {busy ? "Adding…" : max > 1 ? "Add photos" : "Add photo"}
            </label>
          </li>
        )}
      </ul>
      {error && <Notice tone="red" role="alert">{error}</Notice>}
    </div>
  );
}

function PhotoButton({ label, d, disabled, onClick }: { label: string; d: string; disabled: boolean; onClick: () => void }) {
  return (
    <button type="button" aria-label={label} title={label} disabled={disabled} onClick={onClick} className="grid size-9 place-items-center rounded-lg border border-line text-ink-soft hover:bg-background disabled:opacity-40">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="size-4" aria-hidden="true">
        <path d={d} />
      </svg>
    </button>
  );
}

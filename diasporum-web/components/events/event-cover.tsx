import Image from "next/image";
import { CalendarIcon } from "./icons";

/**
 * Cover image from the organiser, or a plain brand-coloured tile when there is none (never a
 * stand-in picture). The image is decorative: the title next to it carries the meaning.
 */
export function EventCover({ coverUrl, className = "" }: { coverUrl: string | null; className?: string }) {
  if (coverUrl) {
    return (
      <div className={`relative overflow-hidden bg-brand-100 ${className}`}>
        {/* Organiser media lives on the storage host; unoptimized avoids pinning remote hosts in config. */}
        <Image src={coverUrl} alt="" fill unoptimized sizes="(min-width: 1024px) 400px, 100vw" className="object-cover" />
      </div>
    );
  }
  return (
    <div
      aria-hidden="true"
      className={`grid place-items-center bg-gradient-to-br from-brand-100 via-brand-200 to-brand-300 text-brand-700 ${className}`}
    >
      <CalendarIcon className="size-10 opacity-70" />
    </div>
  );
}

import Link from "next/link";

/** The Diasporum mark: a rounded "D" with the community dot, in brand violet. */
export function LogoMark({ className = "size-8" }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden="true">
      <circle cx="6" cy="7.5" r="3.5" fill="#8b5cf6" />
      <path
        fillRule="evenodd"
        fill="#6d28d9"
        d="M3.5 13.5A2.5 2.5 0 0 1 6 11h9a10.5 10.5 0 0 1 0 21H6a2.5 2.5 0 0 1-2.5-2.5v-16Zm6 3.5v9h5.5a4.5 4.5 0 0 0 0-9H9.5Z"
        transform="translate(0 -2)"
      />
    </svg>
  );
}

export function Logo({
  href = "/",
  className = "",
  tone = "dark",
}: {
  href?: string;
  className?: string;
  tone?: "dark" | "light";
}) {
  return (
    <Link
      href={href}
      aria-label="Diasporum home"
      className={`inline-flex items-center gap-2 text-[22px] font-bold leading-none tracking-tight ${
        tone === "light" ? "text-white" : "text-ink"
      } ${className}`}
    >
      <LogoMark className="size-7" />
      diasporum
    </Link>
  );
}

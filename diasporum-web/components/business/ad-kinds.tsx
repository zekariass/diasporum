import Link from "next/link";
import { adKinds } from "@/lib/business/ads";
import { accountPath } from "@/lib/business/paths";
import { SECONDARY } from "./ui";

/** The things an ad can be about, each leading to the next step. */
export function AdKinds({ account, personal }: { account: string; personal: boolean }) {
  return (
    <ul className="grid grid-cols-[repeat(auto-fit,minmax(min(220px,100%),1fr))] gap-4">
      {adKinds(personal).map((k) => (
        <li key={k.kind} className="flex flex-col justify-between gap-3 rounded-xl border border-line p-4">
          <div>
            <p className="text-[15px] font-semibold leading-5 text-ink">{k.title}</p>
            <p className="mt-0.5 text-[13px] leading-[18px] text-muted">{k.detail}</p>
          </div>
          <Link href={accountPath(account, "ads/new", { kind: k.kind })} className={`${SECONDARY} self-start`}>{k.choose}</Link>
        </li>
      ))}
    </ul>
  );
}

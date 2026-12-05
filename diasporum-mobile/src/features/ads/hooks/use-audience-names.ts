/** Resolves the community and country ids that campaigns target into names. */
import { useEffect, useRef, useState } from "react";

import type { CampaignView, PickOption } from "../types/advertiser-types";
import { useAdvertiserApi } from "./use-advertiser-api";

export function useAudienceNames(campaigns: CampaignView[]): Record<string, string> {
  const api = useAdvertiserApi();
  const [names, setNames] = useState<Record<string, string>>({});
  const asked = useRef(new Set<string>());
  const key = campaigns.flatMap((c) => c.targets.map((t) => t.communityId ?? t.countryId ?? "")).join(",");

  useEffect(() => {
    const add = (options: PickOption[]) =>
      setNames((current) => ({ ...current, ...Object.fromEntries(options.map((o) => [o.id, o.label])) }));
    const targets = campaigns.flatMap((c) => c.targets);
    for (const target of targets) {
      const id = target.communityId;
      if (!id || asked.current.has(id)) continue;
      asked.current.add(id);
      void api.community(id).then((o) => add([o])).catch(() => asked.current.delete(id));
    }
    if (targets.some((t) => t.countryId) && !asked.current.has("countries")) {
      asked.current.add("countries");
      void api.countries().then(add).catch(() => asked.current.delete("countries"));
    }
    // `key` stands for the targeted id set; the array identity changes every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api, key]);

  return names;
}

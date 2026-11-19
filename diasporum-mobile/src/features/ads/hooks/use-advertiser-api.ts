import { useMemo } from "react";

import { useSession } from "@/core/session/session-provider";
import { createAdvertiserApi } from "../services/advertiser-api";

export function useAdvertiserApi() {
  const { apiClient } = useSession();
  return useMemo(() => createAdvertiserApi(apiClient), [apiClient]);
}

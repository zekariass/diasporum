import { useMemo } from "react";

import { useSession } from "@/core/session/session-provider";
import { createTicketApi } from "../services/ticket-api";

export function useTicketApi() {
  const { apiClient } = useSession();
  return useMemo(() => createTicketApi(apiClient), [apiClient]);
}

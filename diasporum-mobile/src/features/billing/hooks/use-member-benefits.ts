import { useCallback, useState } from "react";
import { useFocusEffect } from "expo-router";

import type { MemberBenefits } from "../types/billing-types";
import { useBillingApi } from "./use-billing-api";

/** What the member's plan includes; null until known. Asked again on focus, so buying a plan shows at once. */
export function useMemberBenefits(): MemberBenefits | null {
  const api = useBillingApi();
  const [benefits, setBenefits] = useState<MemberBenefits | null>(null);
  useFocusEffect(
    useCallback(() => {
      let current = true;
      api
        .benefits()
        .then((b) => current && setBenefits(b))
        .catch(() => {});
      return () => {
        current = false;
      };
    }, [api]),
  );
  return benefits;
}

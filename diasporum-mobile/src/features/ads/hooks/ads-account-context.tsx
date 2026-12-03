/** Advertiser account selection shared by the Ad Manager screens. */

import React, { createContext, useContext, useMemo, useState } from "react";

export const ALL_AD_ACCOUNTS = "__all__";
export const PERSONAL_AD_ACCOUNT = "__me__";

interface AdsAccountContextValue {
  accountFilter: string;
  setAccountFilter: (value: string) => void;
}

const AdsAccountContext = createContext<AdsAccountContextValue>({
  accountFilter: ALL_AD_ACCOUNTS,
  setAccountFilter: () => {},
});

export function AdsAccountProvider({ children }: { children: React.ReactNode }) {
  const [accountFilter, setAccountFilter] = useState(ALL_AD_ACCOUNTS);
  const value = useMemo(() => ({ accountFilter, setAccountFilter }), [accountFilter]);
  return <AdsAccountContext.Provider value={value}>{children}</AdsAccountContext.Provider>;
}

export function useAdsAccountFilter() {
  return useContext(AdsAccountContext);
}

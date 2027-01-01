"use client";

import { useEffect } from "react";

/** On small screens an opened order replaces the list, so the page starts at its top again. */
export function ShowFromTop() {
  useEffect(() => {
    if (window.matchMedia("(max-width: 1023px)").matches) window.scrollTo(0, 0);
  }, []);
  return null;
}

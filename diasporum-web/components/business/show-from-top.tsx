"use client";

import { useEffect } from "react";

/** On small screens an opened order replaces the list, so the page starts at its top again. */
export function ShowFromTop() {
  useEffect(() => {
    if (window.matchMedia("(max-width: 1023px)").matches) window.scrollTo(0, 0);
  }, []);
  return null;
}

/** Opens the page at the part the address names (`#id`): while the page loads, that part isn't there to jump to yet. */
export function ShowPart({ id }: { id: string }) {
  useEffect(() => {
    if (window.location.hash === `#${id}`) document.getElementById(id)?.scrollIntoView();
  }, [id]);
  return null;
}

/** The bottom tab set matches the Figma bar; retired tabs are gone. */
import fs from "fs";
import path from "path";

import { t } from "@/core/i18n";

const tabsDir = path.join(__dirname, "../../app/(app)/(tabs)");
const layout = fs.readFileSync(path.join(tabsDir, "_layout.tsx"), "utf8");

describe("tab bar", () => {
  it("declares Home, Discover, Create, Inbox, Profile in order", () => {
    const names = [...layout.matchAll(/<Tabs\.Screen\s+name="(\w+)"/g)].map((m) => m[1]);
    expect(names.slice(0, 5)).toEqual(["index", "discover", "create", "messages", "profile"]);
    expect(layout).toContain('title: t("tabs.inbox")');
    expect(t("tabs.inbox")).toBe("Inbox");
  });

  it("no longer has Market or Rooms tabs", () => {
    expect(layout).not.toMatch(/name="(market|rooms)"/);
    expect(fs.existsSync(path.join(tabsDir, "market.tsx"))).toBe(false);
    expect(fs.existsSync(path.join(tabsDir, "rooms.tsx"))).toBe(false);
    expect(fs.existsSync(path.join(tabsDir, "discover.tsx"))).toBe(true);
  });
});

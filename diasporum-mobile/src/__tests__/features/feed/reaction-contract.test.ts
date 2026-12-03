/**
 * Contract guard: the mobile ReactionKey list must equal the backend's
 * FeedService.REACTIONS set. A previous mismatch (mobile INSIGHTFUL vs backend
 * SUPPORT) would have produced 400s for any non-LIKE reaction.
 */
import fs from "fs";
import path from "path";

import { REACTION_KEYS } from "@/features/feed/types/feed-types";

const FEED_SERVICE = path.resolve(
  __dirname,
  "../../../../../diasporum-backend/src/main/java/com/diasporum/backend/feed/internal/application/FeedService.java",
);

describe("reaction contract", () => {
  it("does not contain values the backend rejects", () => {
    expect(REACTION_KEYS).not.toContain("INSIGHTFUL");
    expect(REACTION_KEYS).toContain("SUPPORT");
  });

  const backendAvailable = fs.existsSync(FEED_SERVICE);
  (backendAvailable ? it : it.skip)("matches FeedService.REACTIONS", () => {
    const source = fs.readFileSync(FEED_SERVICE, "utf8");
    const match = source.match(/REACTIONS\s*=\s*Set\.of\(([^)]*)\)/);
    expect(match).not.toBeNull();
    const backend = [...match![1].matchAll(/"([A-Z_]+)"/g)].map((m) => m[1]);
    expect([...REACTION_KEYS].sort()).toEqual(backend.sort());
  });
});

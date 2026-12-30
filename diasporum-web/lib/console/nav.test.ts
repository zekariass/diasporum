import assert from "node:assert/strict";
import { test } from "node:test";
import { CONSOLE_SECTIONS, sectionHref } from "./nav.ts";

test("ticketing, community access and taxonomy are ready sections", () => {
  for (const segment of ["ticketing", "community-access", "taxonomy"]) {
    const section = CONSOLE_SECTIONS.find((s) => s.segment === segment);
    assert.ok(section, `${segment} is missing`);
    assert.equal(section.ready, true, `${segment} is not ready`);
    assert.ok(section.description, `${segment} has no overview description`);
  }
});

test("the retired services and spare-bag marketplaces are not in the console", () => {
  for (const s of CONSOLE_SECTIONS) {
    assert.notEqual(s.segment, "spare-bag");
    assert.notEqual(s.segment, "service");
    assert.notEqual(s.icon as string, "spare-bag");
    assert.notEqual(s.icon as string, "service");
  }
});

test("segments are unique and the overview is the only root", () => {
  const segments = CONSOLE_SECTIONS.map((s) => s.segment);
  assert.equal(new Set(segments).size, segments.length);
  assert.equal(segments.filter((s) => s === null).length, 1);
  assert.equal(sectionHref("/slug", null), "/slug");
  assert.equal(sectionHref("/slug", "taxonomy"), "/slug/taxonomy");
});

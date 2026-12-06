/** The composer's formatting: live highlighting and the editing actions. */
import {
  activeFormats,
  continueList,
  insertLink,
  toggleInline,
} from "@/features/feed/utils/markdown-edit";
import { highlight } from "@/features/feed/utils/markdown-highlight";

const at = (start: number, end = start) => ({ start, end });

describe("highlight", () => {
  it.each([
    "",
    "plain text",
    "**bold** and *italic* and _also_ ~~gone~~ `code`",
    "**bold with *italic* inside** and #tag",
    "# Heading\n## Smaller\n- one\n  - nested\n1. first\n- [x] done\n> quoted **loudly**",
    "[label](https://example.com) and [broken](nope)",
    "unfinished ** and * and [",
    "\n\n  \n",
    "ሰላም **አበበ** 👋🏾 #ኢትዮጵያ",
  ])("never changes the text: %j", (text) => {
    expect(highlight(text).map((s) => s.text).join("")).toBe(text);
  });

  it("styles the content and marks the markers", () => {
    expect(highlight("**hi**")).toMatchObject([
      { text: "**", marker: "bold", opens: true },
      { text: "hi", bold: true },
      { text: "**", marker: "bold", opens: false },
    ]);
  });
});

describe("toggleInline", () => {
  it("wraps a selection, leaving its spaces outside", () => {
    expect(toggleInline("say hello now", at(3, 10), "bold").text).toBe("say **hello** now");
  });

  it("removes the format the cursor is in", () => {
    expect(toggleInline("a **bold** b", at(6), "bold")).toEqual({ text: "a bold b", selection: at(4) });
  });

  it("applies to the word the cursor is inside", () => {
    expect(toggleInline("hello there", at(2), "italic").text).toBe("*hello* there");
  });

  it("opens an empty pair to type into, and takes it away again", () => {
    const opened = toggleInline("a ", at(2), "bold");
    expect(opened).toEqual({ text: "a ****", selection: at(4) });
    expect(toggleInline(opened.text, opened.selection, "bold").text).toBe("a ");
  });

  it("adds italic inside bold instead of eating a bold marker", () => {
    expect(toggleInline("**word**", at(2, 6), "italic").text).toBe("***word***");
  });
});

describe("activeFormats", () => {
  it("reports what applies at the cursor", () => {
    expect(activeFormats("**bold**", at(4))).toMatchObject({ bold: true, italic: false });
    expect(activeFormats("- [ ] task", at(8))).toMatchObject({ checklist: true, bullet: false });
    expect(activeFormats("## Title\nbody", at(4))).toMatchObject({ heading: true });
    expect(activeFormats("## Title\nbody", at(11))).toMatchObject({ heading: false });
  });
});

describe("links and lists", () => {
  it("inserts a link with a scheme", () => {
    expect(insertLink("see ", at(4), "our page", "example.com").text).toBe(
      "see [our page](https://example.com)",
    );
  });

  it("continues a list on Enter", () => {
    expect(continueList("- one", at(5), "- one\n")?.text).toBe("- one\n- ");
  });
});

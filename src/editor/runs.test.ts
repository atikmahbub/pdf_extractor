import { describe, expect, it } from "vitest";
import {
  applyRunStyle,
  normaliseRuns,
  rangeHasStyle,
  reconcileText,
  runsText,
  sliceRuns,
} from "./runs";
import type { TextRun } from "@/schema/document";

const run = (text: string, over: Partial<TextRun> = {}): TextRun => ({
  text,
  bold: false,
  italic: false,
  sizeRatio: 1,
  ...over,
});

/** "Backend: Node.js, Express" — the case that motivated inline formatting. */
const line = [run("Backend: Node.js, Express")];

describe("applyRunStyle", () => {
  it("bolds only the selected word, leaving the rest alone", () => {
    const out = applyRunStyle(line, 0, 7, { bold: true });

    expect(runsText(out)).toBe("Backend: Node.js, Express");
    expect(out[0]).toMatchObject({ text: "Backend", bold: true });
    expect(out[1]).toMatchObject({ text: ": Node.js, Express", bold: false });
  });

  it("styles a word in the middle without touching either side", () => {
    const out = applyRunStyle(line, 9, 16, { bold: true });
    expect(out.map((r) => [r.text, r.bold])).toEqual([
      ["Backend: ", false],
      ["Node.js", true],
      [", Express", false],
    ]);
  });

  it("leaves the text itself completely unchanged", () => {
    for (const [a, b] of [[0, 7], [3, 12], [9, 25], [0, 25]]) {
      expect(runsText(applyRunStyle(line, a, b, { bold: true }))).toBe(
        runsText(line),
      );
    }
  });

  it("applies across a boundary between existing runs", () => {
    const mixed = [run("Backend: ", { bold: true }), run("Node.js, Express")];
    const out = applyRunStyle(mixed, 5, 15, { italic: true });

    expect(runsText(out)).toBe("Backend: Node.js, Express");
    expect(rangeHasStyle(out, 5, 15, (r) => r.italic)).toBe(true);
    expect(rangeHasStyle(out, 0, 5, (r) => r.italic)).toBe(false);
  });

  it("removes styling as readily as it applies it", () => {
    const bolded = applyRunStyle(line, 0, 7, { bold: true });
    const cleared = applyRunStyle(bolded, 0, 7, { bold: false });

    expect(cleared).toHaveLength(1);
    expect(cleared[0].bold).toBe(false);
  });

  it("merges neighbours back together instead of fragmenting forever", () => {
    // Formatting overlapping ranges repeatedly must not leave a run per word.
    let out = line;
    for (let i = 0; i < 6; i++) out = applyRunStyle(out, i, i + 4, { bold: true });
    out = applyRunStyle(out, 0, 25, { bold: false });

    expect(out).toHaveLength(1);
    expect(runsText(out)).toBe("Backend: Node.js, Express");
  });

  it("ignores an empty or inverted range", () => {
    expect(applyRunStyle(line, 5, 5, { bold: true })).toBe(line);
    expect(applyRunStyle(line, 9, 4, { bold: true })).toBe(line);
  });

  it("clamps a range that runs past the end of the text", () => {
    const out = applyRunStyle(line, 18, 999, { bold: true });
    expect(runsText(out)).toBe("Backend: Node.js, Express");
    expect(out[out.length - 1]).toMatchObject({ text: "Express", bold: true });
  });

  it("carries other attributes, not just weight", () => {
    const out = applyRunStyle(line, 0, 7, { color: "#cc0000", sizeRatio: 1.2 });
    expect(out[0]).toMatchObject({ color: "#cc0000", sizeRatio: 1.2 });
    expect(out[1].color).toBeUndefined();
  });

  it("adds a link only to the selected word", () => {
    const out = applyRunStyle(line, 9, 16, { href: "https://example.com" });
    expect(out.map((r) => [r.text, r.href])).toEqual([
      ["Backend: ", undefined],
      ["Node.js", "https://example.com"],
      [", Express", undefined],
    ]);
  });
});

describe("rangeHasStyle", () => {
  const partly = applyRunStyle(line, 0, 7, { bold: true });

  it("is true only when every character in the range matches", () => {
    expect(rangeHasStyle(partly, 0, 7, (r) => r.bold)).toBe(true);
    expect(rangeHasStyle(partly, 0, 12, (r) => r.bold)).toBe(false);
    expect(rangeHasStyle(partly, 8, 20, (r) => r.bold)).toBe(false);
  });

  it("is false for an empty range", () => {
    expect(rangeHasStyle(partly, 4, 4, (r) => r.bold)).toBe(false);
  });
});

describe("sliceRuns", () => {
  it("clips runs to the requested window", () => {
    const mixed = [run("Backend: ", { bold: true }), run("Node.js")];
    expect(sliceRuns(mixed, 5, 12).map((r) => r.text)).toEqual(["nd: ", "Nod"]);
  });

  it("returns nothing for an empty window", () => {
    expect(sliceRuns(line, 3, 3)).toEqual([]);
  });
});

describe("reconcileText", () => {
  const styled = applyRunStyle(line, 0, 7, { bold: true });

  it("keeps the bold word when text after it is edited", () => {
    // This is what collapsing to a single run used to destroy.
    const out = reconcileText(styled, "Backend: Node.js, Express, Fastify");

    expect(runsText(out)).toBe("Backend: Node.js, Express, Fastify");
    expect(rangeHasStyle(out, 0, 7, (r) => r.bold)).toBe(true);
    expect(rangeHasStyle(out, 8, 20, (r) => r.bold)).toBe(false);
  });

  it("keeps formatting when text before the styled word is edited", () => {
    const trailing = applyRunStyle(line, 18, 25, { bold: true });
    const out = reconcileText(trailing, "Backends: Node.js, Express");

    expect(runsText(out)).toBe("Backends: Node.js, Express");
    expect(out[out.length - 1]).toMatchObject({ text: "Express", bold: true });
  });

  it("handles deletion inside the unstyled region", () => {
    const out = reconcileText(styled, "Backend: Express");
    expect(runsText(out)).toBe("Backend: Express");
    expect(rangeHasStyle(out, 0, 7, (r) => r.bold)).toBe(true);
  });

  it("returns the same runs when the text is unchanged", () => {
    expect(reconcileText(styled, runsText(styled))).toBe(styled);
  });

  it("handles clearing the text entirely", () => {
    const out = reconcileText(styled, "");
    expect(runsText(out)).toBe("");
  });

  it("handles typing into an empty block", () => {
    const out = reconcileText([run("")], "Hello");
    expect(runsText(out)).toBe("Hello");
  });

  it("never loses or duplicates characters", () => {
    for (const next of [
      "Backend: Node.js, Express",
      "B",
      "Backend: Node.js, Express and more",
      "Totally different text",
      "",
    ]) {
      expect(runsText(reconcileText(styled, next))).toBe(next);
    }
  });
});

describe("normaliseRuns", () => {
  it("drops empty runs and merges identical neighbours", () => {
    const out = normaliseRuns([run("a"), run(""), run("b"), run("c", { bold: true })]);
    expect(out.map((r) => r.text)).toEqual(["ab", "c"]);
  });

  it("always returns at least one run", () => {
    expect(normaliseRuns([])).toHaveLength(1);
    expect(normaliseRuns([run("")])).toHaveLength(1);
  });

  it("does not merge adjacent runs with different links", () => {
    const out = normaliseRuns([run("Portfolio", { href: "https://example.com" }), run(" text")]);
    expect(out).toHaveLength(2);
  });
});

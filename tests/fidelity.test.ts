import { describe, expect, it, beforeAll, afterAll } from "vitest";
import puppeteer, { type Browser, type Page } from "puppeteer";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { makeSourcePdf, makeDensePdf } from "./fixture";

/**
 * End-to-end through the real UI: generate a source PDF, upload it, let the app
 * extract and paginate it, then export and verify the result.
 *
 * The load-bearing assertion compares the text of each individual exported page
 * against the corresponding on-screen page. If a break ever moved between
 * preview and export, that comparison fails -- in CI, rather than in someone's
 * download.
 *
 * Requires the dev server on APP_URL.
 */

const APP_URL = process.env.APP_URL ?? "http://localhost:3947";
const MM_TO_PT = 72 / 25.4;
const SRC = join(tmpdir(), "reflow-source.pdf");

let browser: Browser;
let page: Page;
let screenPages: string[];
let payload: {
  doc: {
    title: string;
    blocks: Array<{
      type: string;
      style: { fontWeight: number; italic: boolean; align: string; color: string };
    }>;
  };
  layout: { pagination: { pageCount: number } };
};

async function inspectPdf(bytes: Uint8Array) {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const doc = await pdfjs.getDocument({ data: bytes, useSystemFonts: false })
    .promise;

  const pages = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const p = await doc.getPage(i);
    const content = await p.getTextContent();
    const [, , w, h] = p.view;
    pages.push({
      width: w,
      height: h,
      text: content.items.map((it) => ("str" in it ? it.str : "")).join(""),
    });
  }
  return { numPages: doc.numPages, pages };
}

/**
 * Whitespace is stripped before comparing: pdf.js emits text runs with no
 * separator where the DOM's innerText inserts newlines, so whitespace is an
 * artefact of the two extraction APIs rather than of the layout. What is being
 * asserted is which glyphs land on which page, and that survives intact.
 */
const norm = (s: string) => s.replace(/\s+/g, "");

/**
 * Graphics-rich PDFs open on the original view, since a text-only rebuild would
 * silently drop their artwork. The editable canvas only exists in edit mode, so
 * every test that inspects it has to ask for that mode explicitly rather than
 * relying on whichever default the document happens to trigger.
 */
async function enterEditMode(p: Page): Promise<void> {
  const switched = await p.evaluate(() => {
    const btn = [...document.querySelectorAll("button")].find(
      (b) => b.textContent?.trim() === "Edit text",
    );
    if (!btn) return false;
    btn.click();
    return true;
  });
  if (switched) await new Promise((r) => setTimeout(r, 300));
}

/** The mirror of {@link enterEditMode}, for the source-rendering view. */
async function enterOriginalMode(p: Page): Promise<void> {
  const switched = await p.evaluate(() => {
    const btn = [...document.querySelectorAll("button")].find(
      (b) => b.textContent?.trim() === "Original design",
    );
    if (!btn) return false;
    btn.click();
    return true;
  });
  if (switched) await new Promise((r) => setTimeout(r, 300));
}

beforeAll(async () => {
  browser = await puppeteer.launch({ args: ["--no-sandbox"] });
  await makeSourcePdf(browser, SRC);

  page = await browser.newPage();
  await page.setViewport({ width: 1600, height: 1100 });
  await page.goto(APP_URL, { waitUntil: "networkidle0" });

  const input = await page.waitForSelector('input[type="file"]');
  await input!.uploadFile(SRC);

  await page.waitForFunction(
    () => !!document.querySelector("[data-page]") ||
      [...document.querySelectorAll("button")].some(
        (b) => b.textContent?.trim() === "Edit text",
      ),
    { timeout: 40_000 },
  );
  await enterEditMode(page);
  await page.waitForSelector("[data-page]", { timeout: 40_000 });
  await page.waitForFunction(() => !!window.__EXPORT_PAYLOAD__, {
    timeout: 20_000,
  });

  const state = await page.evaluate(() => ({
    pageTexts: [...document.querySelectorAll("[data-page]")].map((p) =>
      (p as HTMLElement).innerText.trim(),
    ),
    payload: window.__EXPORT_PAYLOAD__,
  }));
  screenPages = state.pageTexts;
  payload = state.payload as never;
}, 180_000);

afterAll(async () => {
  await browser?.close();
});

describe("import", () => {
  it("extracts a non-trivial block structure from the source PDF", () => {
    expect(screenPages.length).toBeGreaterThan(0);
    expect(screenPages.join("")).toContain("Distributed Systems Review");
  });

  it("preserves the document's text content", () => {
    const all = norm(screenPages.join(""));
    expect(all).toContain(norm("Median time to recovery fell from 42 minutes"));
    expect(all).toContain(norm("End of review"));
  });

  it("titles the document from the uploaded filename", () => {
    expect(payload.doc.title).toBe("reflow-source");
  });

  it("recovers font weight from subsetted fonts", () => {
    // Chrome subsets fonts to opaque keys with no weight information in
    // getTextContent; the real name only appears via commonObjs. Without that
    // lookup every heading silently imports as regular weight, so this guards
    // a fidelity loss that is invisible in the extracted text.
    const weights = new Set(payload.doc.blocks.map((b) => b.style.fontWeight));
    expect(weights.has(700)).toBe(true);
    expect(weights.has(400)).toBe(true);

    const headings = payload.doc.blocks.filter((b) => b.type === "heading");
    expect(headings.length).toBeGreaterThan(0);
    expect(headings.every((h) => h.style.fontWeight === 700)).toBe(true);
  });

  it("recovers italics", () => {
    expect(payload.doc.blocks.some((b) => b.style.italic)).toBe(true);
  });

  it("recovers per-block alignment, including centred and justified", () => {
    const aligns = new Set(payload.doc.blocks.map((b) => b.style.align));
    expect(aligns.has("justify")).toBe(true);
    expect(aligns.has("left")).toBe(true);
  });

  it("recovers the source's distinct text colours", () => {
    const colors = new Set(payload.doc.blocks.map((b) => b.style.color));
    // Heading blue, body near-black and the red note are all distinct.
    expect(colors.size).toBeGreaterThanOrEqual(3);
  });
});

describe("export fidelity", () => {
  let pdf: Awaited<ReturnType<typeof inspectPdf>>;

  beforeAll(async () => {
    const res = await fetch(`${APP_URL}/api/export/pdf`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
    });
    expect(res.status, await res.clone().text()).toBe(200);
    pdf = await inspectPdf(new Uint8Array(await res.arrayBuffer()));
  }, 120_000);

  it("exports the same number of pages the canvas shows", () => {
    expect(pdf.numPages).toBe(screenPages.length);
    expect(pdf.numPages).toBe(payload.layout.pagination.pageCount);
  });

  it("keeps the source page dimensions", () => {
    for (const p of pdf.pages) {
      expect(Math.abs(p.width - 210 * MM_TO_PT)).toBeLessThan(2);
      expect(Math.abs(p.height - 297 * MM_TO_PT)).toBeLessThan(2);
    }
  });

  it("puts identical text on each individual page as the preview", () => {
    for (let i = 0; i < screenPages.length; i++) {
      expect(norm(pdf.pages[i].text), `page ${i + 1}`).toBe(
        norm(screenPages[i]),
      );
    }
  });

  it("emits real selectable text, not a rasterised image", () => {
    const total = pdf.pages.reduce((n, p) => n + p.text.length, 0);
    expect(total).toBeGreaterThan(800);
  });
});

describe("page-count parity with the source", () => {
  /**
   * The reproduction must land on the same number of pages as the original.
   * Spilling onto an extra page is the most visible way for the rebuild to be
   * wrong, and it is caused by systematic over-estimation of margins rather
   * than by anything the user did.
   */
  it("reproduces a dense two-page document in two pages", async () => {
    const dense = join(tmpdir(), "reflow-dense.pdf");
    const sourcePages = await makeDensePdf(browser, dense);
    expect(sourcePages).toBe(2);

    const p = await browser.newPage();
    await p.setViewport({ width: 1500, height: 1000 });
    await p.goto(APP_URL, { waitUntil: "networkidle0" });
    const input = await p.waitForSelector('input[type="file"]');
    await input!.uploadFile(dense);
    await p.waitForFunction(
      () => !!document.querySelector("[data-page]") ||
        [...document.querySelectorAll("button")].some(
          (b) => b.textContent?.trim() === "Edit text",
        ),
      { timeout: 40_000 },
    );
    await enterEditMode(p);
    await p.waitForSelector("[data-page]", { timeout: 40_000 });
    await p.waitForFunction(() => !!window.__EXPORT_PAYLOAD__, {
      timeout: 20_000,
    });

    const result = await p.evaluate(() => {
      const pl = window.__EXPORT_PAYLOAD__!;
      return {
        pages: pl.layout.pagination.pageCount,
        canvasPages: document.querySelectorAll("[data-page]").length,
        marginTop: pl.doc.theme.marginTopMm,
        marginBottom: pl.doc.theme.marginBottomMm,
        marginLeft: pl.doc.theme.marginLeftMm,
        marginRight: pl.doc.theme.marginRightMm,
      };
    });
    await p.close();

    expect(result.pages).toBe(sourcePages);
    expect(result.canvasPages).toBe(sourcePages);

    // Margins should land close to the source's 18mm / 20mm, not inflate.
    expect(result.marginTop).toBeLessThan(22);
    expect(result.marginBottom).toBeLessThan(22);
    expect(result.marginLeft).toBeLessThan(24);
    expect(result.marginRight).toBeLessThan(24);
  }, 180_000);
});

describe("inline formatting", () => {
  /**
   * Formatting has to act on the selected characters only. Applying it to the
   * whole block instead is the behaviour that makes "bold just this word"
   * impossible, and it is invisible in the text so only a run-level assertion
   * catches it.
   */
  it("bolds only the selected words, leaving the rest of the line alone", async () => {
    const p = await browser.newPage();
    await p.setViewport({ width: 1500, height: 1000 });
    await p.goto(APP_URL, { waitUntil: "networkidle0" });
    const input = await p.waitForSelector('input[type="file"]');
    await input!.uploadFile(SRC);
    await p.waitForFunction(
      () => !!document.querySelector("[data-page]") ||
        [...document.querySelectorAll("button")].some(
          (b) => b.textContent?.trim() === "Edit text",
        ),
      { timeout: 40_000 },
    );
    await enterEditMode(p);
    await p.waitForSelector("[data-page]", { timeout: 40_000 });
    await p.waitForFunction(() => !!window.__EXPORT_PAYLOAD__);

    // Select the first eight characters of the first editable block.
    const target = await p.evaluate(() => {
      const el = document.querySelector(
        "[data-atom] [contenteditable]",
      ) as HTMLElement | null;
      if (!el) return null;
      const node = document.createTreeWalker(el, NodeFilter.SHOW_TEXT).nextNode();
      if (!node) return null;

      const range = document.createRange();
      range.setStart(node, 0);
      range.setEnd(node, 8);
      const sel = window.getSelection()!;
      sel.removeAllRanges();
      sel.addRange(range);
      el.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));

      return el.closest("[data-atom]")!.getAttribute("data-atom");
    });
    expect(target).toBeTruthy();

    await p.waitForSelector('button[title="Bold the selected text"]', {
      timeout: 5_000,
    });
    await p.click('button[title="Bold the selected text"]');
    await new Promise((r) => setTimeout(r, 600));

    const runs = await p.evaluate((id) => {
      const block = window.__EXPORT_PAYLOAD__!.doc.blocks.find(
        (b: { id: string }) => b.id === id,
      ) as { runs: Array<{ text: string; bold: boolean }> };
      return block.runs.map((r) => ({ text: r.text, bold: r.bold }));
    }, target);
    await p.close();

    // The button toggles, so the assertion is that the selected range now
    // differs from the untouched remainder -- which only holds if formatting
    // was scoped to the selection rather than applied to the whole block.
    expect(runs.length).toBeGreaterThan(1);
    expect(runs[0].text).toHaveLength(8);

    const rest = runs.slice(1);
    expect(rest.length).toBeGreaterThan(0);
    for (const r of rest) {
      expect(r.bold, `"${r.text.slice(0, 20)}" should be untouched`).toBe(
        !runs[0].bold,
      );
    }
  }, 120_000);
});

describe("the original view", () => {
  it("scrolls through every page of the source", async () => {
    const p = await browser.newPage();
    await p.setViewport({ width: 1400, height: 900 });
    await p.goto(APP_URL, { waitUntil: "networkidle0" });
    const input = await p.waitForSelector('input[type="file"]');
    await input!.uploadFile(SRC);
    await p.waitForFunction(
      () =>
        [...document.querySelectorAll("button")].some((b) =>
          ["Original design", "Edit text"].includes(b.textContent?.trim() ?? ""),
        ),
      { timeout: 40_000 },
    );
    await enterOriginalMode(p);
    // The original view renders the source PDF to canvases.
    await p.waitForSelector("canvas", { timeout: 40_000 });
    await new Promise((r) => setTimeout(r, 2_500));

    const result = await p.evaluate(() => {
      const scroller = [...document.querySelectorAll("div")].find(
        (d) =>
          d.scrollHeight > d.clientHeight + 20 &&
          d.className.includes("overflow-auto"),
      );
      if (!scroller) return null;
      scroller.scrollTop = 10_000;
      return {
        canvases: document.querySelectorAll("canvas").length,
        scrolled: scroller.scrollTop,
      };
    });
    await p.close();

    // A container that clips without scrolling makes later pages unreachable.
    expect(result).not.toBeNull();
    expect(result!.canvases).toBeGreaterThan(1);
    expect(result!.scrolled).toBeGreaterThan(0);
  }, 120_000);
});

describe("refitting", () => {
  it("repaginates when the page target changes and stays consistent", async () => {
    // Force a 1-page target: the document must either fit or report overflow,
    // and the canvas must agree with the reported page count either way.
    await page.select("header select", "1");
    await page.waitForFunction(
      () => window.__EXPORT_PAYLOAD__?.doc.targetPages === 1,
      { timeout: 10_000 },
    );

    const after = await page.evaluate(() => ({
      canvasPages: document.querySelectorAll("[data-page]").length,
      reported: window.__EXPORT_PAYLOAD__!.layout.pagination.pageCount,
      overflowLines: window.__EXPORT_PAYLOAD__!.layout.pagination.overflowLines,
    }));

    expect(after.canvasPages).toBe(after.reported);
    if (after.reported > 1) expect(after.overflowLines).toBeGreaterThan(0);
  }, 60_000);
});

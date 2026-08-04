import { NextResponse } from "next/server";
import { extractPdf } from "@/import/extract";
import { buildDocument } from "@/import/blocks";

export const runtime = "nodejs";
export const maxDuration = 60;

const MAX_BYTES = 20 * 1024 * 1024;

export async function POST(req: Request) {
  const form = await req.formData();
  const file = form.get("file");

  if (!(file instanceof File)) {
    return NextResponse.json({ error: "No file uploaded" }, { status: 400 });
  }
  if (file.size > MAX_BYTES) {
    return NextResponse.json(
      { error: "That file is larger than 20MB." },
      { status: 413 },
    );
  }

  const bytes = new Uint8Array(await file.arrayBuffer());

  // Reject anything that is not actually a PDF before it reaches the parser.
  if (String.fromCharCode(...bytes.slice(0, 5)) !== "%PDF-") {
    return NextResponse.json(
      { error: "That file is not a PDF." },
      { status: 400 },
    );
  }

  try {
    const { items, pages, graphicsCount } = await extractPdf(bytes);

    if (items.length === 0) {
      return NextResponse.json(
        {
          error:
            "No text layer found. This looks like a scanned image — it needs OCR before it can be edited.",
        },
        { status: 422 },
      );
    }

    const doc = buildDocument(items, { pages, filename: file.name, graphicsCount });

    return NextResponse.json({
      doc,
      stats: {
        blocks: doc.blocks.length,
        runs: items.length,
        sourcePages: pages.length,
        graphics: graphicsCount,
        links: doc.blocks.reduce(
          (count, block) => count + block.runs.filter((run) => run.href).length,
          0,
        ),
      },
    });
  } catch (err) {
    return NextResponse.json(
      { error: `Could not read that PDF: ${String(err)}` },
      { status: 422 },
    );
  }
}

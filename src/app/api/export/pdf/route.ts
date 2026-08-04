import { NextResponse } from "next/server";
import { z } from "zod";
import { PdfDoc } from "@/schema/document";
import { renderPdf } from "@/server/pdf";

export const runtime = "nodejs";
export const maxDuration = 60;

/**
 * The layout is accepted from the client rather than recomputed.
 *
 * That is deliberate: recomputing here would introduce a second layout engine
 * and reintroduce exactly the preview/export divergence this design exists to
 * prevent. It is validated structurally, and the renderer clips to the page box
 * regardless, so a malformed layout can only produce an ugly PDF for whoever
 * sent it -- never anything unsafe.
 */
const Placement = z.object({
  atomId: z.string(),
  gapBefore: z.number(),
  height: z.number(),
  lineRange: z.tuple([z.number(), z.number()]).optional(),
  oversized: z.boolean().optional(),
});

const Body = z.object({
  doc: PdfDoc,
  layout: z.object({
    atoms: z.array(z.looseObject({ id: z.string() })),
    pageBox: z.object({
      pageWidth: z.number().positive(),
      pageHeight: z.number().positive(),
      contentWidth: z.number().positive(),
      contentHeight: z.number().positive(),
      marginTop: z.number(),
      marginBottom: z.number(),
      marginLeft: z.number(),
      marginRight: z.number(),
      widthMm: z.number().positive(),
      heightMm: z.number().positive(),
    }),
    pagination: z.object({
      pages: z.array(
        z.object({
          index: z.number().int().min(0),
          placements: z.array(Placement),
          used: z.number(),
          free: z.number(),
        }),
      ),
      pageCount: z.number().int().min(1).max(50),
      overflowPx: z.number(),
      overflowLines: z.number(),
      oversizedAtomIds: z.array(z.string()),
    }),
  }),
});

export async function POST(req: Request) {
  const parsed = Body.safeParse(await req.json());
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid payload", detail: parsed.error.issues.slice(0, 5) },
      { status: 400 },
    );
  }

  const { doc, layout } = parsed.data;

  try {
    const pdf = await renderPdf(
      doc,
      layout as never,
      new URL(req.url).origin,
    );
    const name = (doc.title || "document").replace(/[^\w -]/g, "") || "document";
    return new NextResponse(Buffer.from(pdf), {
      headers: {
        "content-type": "application/pdf",
        "content-disposition": `attachment; filename="${name}.pdf"`,
      },
    });
  } catch (err) {
    return NextResponse.json(
      { error: "Render failed", detail: String(err) },
      { status: 500 },
    );
  }
}

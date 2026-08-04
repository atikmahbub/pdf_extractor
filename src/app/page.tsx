"use client";

import { useState } from "react";
import { Uploader } from "@/components/Uploader";
import { Editor } from "@/components/Editor";
import type { PdfDoc } from "@/schema/document";

export default function Home() {
  const [loaded, setLoaded] = useState<{ doc: PdfDoc; file: File } | null>(null);

  if (!loaded) {
    return <Uploader onLoaded={(doc, file) => setLoaded({ doc, file })} />;
  }

  return (
    <Editor
      // Remounting on a new document discards all editor state, which is what
      // you want when the underlying file changes entirely.
      key={loaded.doc.id}
      initialDoc={loaded.doc}
      sourceFile={loaded.file}
      onClose={() => setLoaded(null)}
    />
  );
}

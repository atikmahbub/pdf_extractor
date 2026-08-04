import type { Metadata } from "next";
import {
  Source_Serif_4,
  Inter,
  IBM_Plex_Sans,
  IBM_Plex_Mono,
  Lora,
} from "next/font/google";
import "./globals.css";

/**
 * Fonts are self-hosted by next/font (no runtime CDN fetch), which matters for
 * two reasons: headless Chrome renders the export against these exact files, so
 * no fallback substitution can creep into the PDF; and `display: block` means
 * the measurement pass never races a font swap.
 */
const sourceSerif = Source_Serif_4({
  subsets: ["latin"],
  display: "block",
  variable: "--font-source-serif",
});
const inter = Inter({
  subsets: ["latin"],
  display: "block",
  variable: "--font-inter",
});
const plexSans = IBM_Plex_Sans({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  display: "block",
  variable: "--font-plex-sans",
});
const plexMono = IBM_Plex_Mono({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  display: "block",
  variable: "--font-plex-mono",
});
const lora = Lora({
  subsets: ["latin"],
  display: "block",
  variable: "--font-lora",
});

export const metadata: Metadata = {
  title: "Reflow — edit and refit any PDF",
  description:
    "Rebuild a PDF as an editable document that keeps its original look, then refit it to any number of pages.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${sourceSerif.variable} ${inter.variable} ${plexSans.variable} ${plexMono.variable} ${lora.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}

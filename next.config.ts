import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /**
   * Both of these resolve files relative to their own package at runtime --
   * pdf.js loads its worker, puppeteer its browser binary. Bundling rewrites
   * those paths and the lookups fail, so they must stay external and be
   * resolved by Node itself.
   */
  serverExternalPackages: ["pdfjs-dist", "puppeteer"],
};

export default nextConfig;

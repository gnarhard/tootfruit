import { defineConfig } from "cf/config";

// Assets-only Worker: dist/ is built by scripts/build.mjs and deployed with
// `cf deploy ./dist` (npm run deploy). _headers and _redirects in dist/ apply.
export default defineConfig({
  accountId: "c32b0ce22df30cd2b01378070fa7c34b",
  worker: {
    name: "tootfruit",
    compatibilityDate: "2026-12-01",
    domains: ["tootfruit.com", "www.tootfruit.com"],
    assets: {
      // /banana → banana.html
      htmlHandling: "auto-trailing-slash",
      // Unknown navigations get index.html (the client resolves the route,
      // case-insensitively); unknown asset/script requests still 404.
      notFoundHandling: "single-page-application",
    },
  },
});

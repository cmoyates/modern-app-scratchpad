import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import viteReact from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// Cloudflare is the deployment target, but the Cloudflare Vite plugin is injected
// by Alchemy (`Cloudflare.Website.Vite` in website.resource.ts), not listed here.
export default defineConfig({
  server: { port: 3000 },
  plugins: [
    tanstackStart(),
    // must come after tanstackStart()
    viteReact(),
  ],
});

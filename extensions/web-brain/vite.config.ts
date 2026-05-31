import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { resolve } from "path";
import { copyFileSync, mkdirSync, existsSync } from "fs";

// Plugin to copy manifest and icons to dist after build
function copyAssetsPlugin() {
  return {
    name: "copy-extension-assets",
    writeBundle() {
      // Copy manifest.json
      copyFileSync(
        resolve(__dirname, "manifest.json"),
        resolve(__dirname, "dist/manifest.json")
      );

      // Copy icons
      const destIcons = resolve(__dirname, "dist/icons");
      if (!existsSync(destIcons)) mkdirSync(destIcons, { recursive: true });

      const srcIcons = resolve(__dirname, "public/icons");
      for (const size of [16, 48, 128]) {
        const src = resolve(srcIcons, `icon${size}.png`);
        if (existsSync(src)) {
          copyFileSync(src, resolve(destIcons, `icon${size}.png`));
        }
      }
    },
  };
}

export default defineConfig({
  // Set root to project root so popup.html resolves relative paths correctly
  root: __dirname,
  plugins: [react(), copyAssetsPlugin()],
  resolve: {
    alias: {
      "@shared": resolve(__dirname, "src/shared"),
    },
  },
  build: {
    outDir: "dist",
    emptyOutDir: true,
    sourcemap: false,
    rollupOptions: {
      input: {
        background: resolve(__dirname, "src/background.ts"),
        content: resolve(__dirname, "src/content/index.ts"),
        popup: resolve(__dirname, "popup.html"),
      },
      output: {
        entryFileNames: (chunk) => {
          if (chunk.name === "background" || chunk.name === "content") {
            return "[name].js";
          }
          // popup entry — let Vite handle it as HTML
          return "assets/[name]-[hash].js";
        },
        chunkFileNames: "assets/[name]-[hash].js",
        assetFileNames: (asset) => {
          if (asset.name?.endsWith(".css")) return "assets/[name][extname]";
          return "assets/[name]-[hash][extname]";
        },
      },
    },
  },
});

import path from "node:path";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, type ProxyOptions } from "vite";

const DEFAULT_BACKEND_PORT = 3020;
const DEFAULT_VITE_PORT = 5283;

function parseEnvPort(raw: string | undefined, fallback: number): number {
  if (raw === undefined) return fallback;
  const n = Number(String(raw).trim());
  return Number.isInteger(n) && n >= 1 && n <= 65535 ? n : fallback;
}

function resolveLocalApiProxyTarget(): string {
  const explicit = process.env.VITE_API_PROXY_TARGET?.trim();
  if (explicit) return explicit;
  const port = parseEnvPort(process.env.APROOF_PORT, DEFAULT_BACKEND_PORT);
  return `http://127.0.0.1:${port}`;
}

function resolveViteDevPort(): number {
  return parseEnvPort(process.env.APROOF_VITE_PORT ?? process.env.VITE_DEV_SERVER_PORT, DEFAULT_VITE_PORT);
}

const target = resolveLocalApiProxyTarget();

const apiProxy: Record<string, ProxyOptions> = {
  "/auth": { target, changeOrigin: true },
  "/subjects": { target, changeOrigin: true },
  "/events": { target, changeOrigin: true },
  "/proofs": { target, changeOrigin: true },
  "/lineages": { target, changeOrigin: true },
  "/failures": { target, changeOrigin: true },
  "/settings": { target, changeOrigin: true },
  "/health": { target, changeOrigin: true },
  "/sandbox": { target, changeOrigin: true },
  "/torque": { target, changeOrigin: true },
  "/events": { target, changeOrigin: true },
  "/public": { target, changeOrigin: true },
};

function figmaAssetResolver() {
  return {
    name: "figma-asset-resolver",
    resolveId(id: string) {
      if (id.startsWith("figma:asset/")) {
        const filename = id.replace("figma:asset/", "");
        return path.resolve(__dirname, "src/assets", filename);
      }
    },
  };
}

export default defineConfig({
  plugins: [figmaAssetResolver(), react(), tailwindcss()],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
  assetsInclude: ["**/*.svg", "**/*.csv"],
  server: {
    host: "127.0.0.1",
    port: resolveViteDevPort(),
    strictPort: true,
    proxy: apiProxy,
  },
  preview: {
    host: "127.0.0.1",
    port: 4173,
    proxy: apiProxy,
  },
});

import { defineConfig } from "vite";
// SEPOLIA_RPC_URL is read at build/dev time from ui/.env (or the Pages workflow env) and inlined into the bundle: use a PUBLIC rpc only.
// UI_BASE is the path the site is served under: "/BREAKWATER/" on GitHub Pages (.github/workflows/pages.yml), "/" locally.
export default defineConfig({ base: process.env.UI_BASE || "/", envPrefix: ["VITE_", "SEPOLIA_"], build: { target: "es2022" }, server: { fs: { allow: ["..", "../.."] } } });

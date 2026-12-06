import { defineConfig } from "vite";
// SEPOLIA_RPC_URL is read at build/dev time from ui/.env and inlined into the bundle: use a PUBLIC rpc only.
export default defineConfig({ envPrefix: ["VITE_", "SEPOLIA_"], build: { target: "es2022" }, server: { fs: { allow: ["..", "../.."] } } });

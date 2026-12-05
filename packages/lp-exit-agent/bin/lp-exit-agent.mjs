#!/usr/bin/env node
// lp-exit-agent launcher: registers tsx (Node does not strip types inside installed packages), then runs src/main.ts.
import { register } from "tsx/esm/api";
register();
const { run } = await import("../src/main.ts");
await run(process.argv.slice(2));

#!/usr/bin/env node
// lp-setup launcher: registers tsx, then runs src/setup-main.ts.
import { register } from "tsx/esm/api";
register();
const { runSetupCli } = await import("../src/setup-main.ts");
await runSetupCli(process.argv.slice(2));

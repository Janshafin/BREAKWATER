/** Writes src/abi.generated.ts from the forge-generated ABI JSON. Idempotent. */
import { writeFileSync } from "node:fs";
import { ABI_MODULE_URL, readAbiJson, renderAbiModule } from "./abi-render.ts";

writeFileSync(ABI_MODULE_URL, renderAbiModule(readAbiJson()), "utf8");
console.log(`wrote ${ABI_MODULE_URL.pathname}`);

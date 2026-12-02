#!/usr/bin/env node
import { buildPackage } from "#build";

const args = process.argv.slice(2);
if (args.length > 1 || args.some((arg) => arg !== "--web-only")) {
  throw new Error("Usage: pnpm port:build [--web-only]");
}
await buildPackage({ webOnly: args.includes("--web-only") });

#!/usr/bin/env node
import { resolve } from "node:path";
import { stageSource } from "#build";
import { nativeFamilies } from "#native";

const [platform, destination, ...flags] = process.argv.slice(2);
if (
  (platform !== "native" && platform !== "web") ||
  !destination ||
  (platform === "web" && flags.length)
) {
  throw new Error(
    "Usage: pnpm port:stage-web <empty-directory> or pnpm port:stage-native <empty-directory> [--family=<name>]"
  );
}
const selection = flags.map((flag) => {
  const family = nativeFamilies.find(
    (candidate) => flag === `--family=${candidate}`
  );
  if (!family) throw new Error(`Invalid native stage option ${flag}`);
  return family;
});
const output = resolve(process.env.INIT_CWD ?? process.cwd(), destination);
stageSource(platform, output, selection.length ? selection : undefined);

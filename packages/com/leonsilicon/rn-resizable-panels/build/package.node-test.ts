import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { upstream, workspace } from "#snapshot";

test("a clean consumer resolves the packed entrypoints and type declarations", () => {
  const publicPackage = join(workspace, "npm/rn-resizable-panels");
  const sourceLicense = readFileSync(join(publicPackage, "LICENSE.md"));
  const sourceProvenance = readFileSync(
    join(publicPackage, "dist/provenance.json")
  );
  const provenance = JSON.parse(sourceProvenance.toString()) as {
    upstream: typeof upstream;
    exports: { values: string[] };
    targets: string[];
  };
  assert.deepEqual(provenance.upstream, upstream);
  const directory = mkdtempSync(
    join(tmpdir(), "rn-resizable-panels-consumer-")
  );
  const archive = `rn-resizable-panels-${upstream.version}.tgz`;

  try {
    run("pnpm", ["pack", "--pack-destination", directory], publicPackage);
    writeFileSync(
      join(directory, "package.json"),
      JSON.stringify({
        name: "resizable-panels-consumer",
        private: true,
        type: "module",
        packageManager: "pnpm@10.34.9",
        dependencies: {
          "rn-resizable-panels": `file:./${archive}`,
          react: "19.2.3",
          "react-dom": "19.2.3"
        },
        devDependencies: {
          "@types/react": "19.2.7",
          "@types/react-dom": "19.2.3",
          typescript: "5.9.3"
        },
        pnpm: { overrides: { csstype: "3.2.3" } }
      })
    );
    run(
      "pnpm",
      [
        "install",
        "--offline",
        "--ignore-scripts",
        "--strict-peer-dependencies"
      ],
      directory
    );
    const installed = join(directory, "node_modules/rn-resizable-panels");
    assert.deepEqual(
      readFileSync(join(installed, "LICENSE.md")),
      sourceLicense
    );
    assert.deepEqual(
      readFileSync(join(installed, "dist/provenance.json")),
      sourceProvenance
    );
    writeFileSync(
      join(directory, "runtime.mjs"),
      `
      import assert from "node:assert/strict";
      import { createRequire } from "node:module";
      import { createElement as h } from "react";
      import { renderToString } from "react-dom/server";
      import * as panel from "rn-resizable-panels";

      const require = createRequire(import.meta.url);
      const commonJS = require("rn-resizable-panels");
      assert.match(import.meta.resolve("rn-resizable-panels"), /dist\\/web\\/index\\.node\\.js$/);
      assert.match(require.resolve("rn-resizable-panels"), /dist\\/web-cjs\\/index\\.cjs$/);
      assert.deepEqual(Object.keys(panel).sort(), ${JSON.stringify(provenance.exports.values.slice().sort())});
      assert.deepEqual(Object.keys(commonJS).sort(), Object.keys(panel).sort());
      for (const name of Object.keys(panel)) {
        assert.equal(commonJS[name], panel[name], name);
      }
      const html = renderToString(h(panel.Group, null,
        h(panel.Panel, null, "first panel"),
        h(panel.Separator),
        h(panel.Panel, null, "second panel")));
      assert.match(html, /first panel/);
      assert.match(html, /second panel/);
    `
    );
    run(process.execPath, ["runtime.mjs"], directory);
    run(
      process.execPath,
      [
        "--conditions=browser",
        "--input-type=module",
        "-e",
        'import assert from "node:assert/strict"; import { Group } from "rn-resizable-panels"; assert.equal(typeof Group, "function"); assert.match(import.meta.resolve("rn-resizable-panels"), /dist\\/web\\/index\\.js$/);'
      ],
      directory
    );
    run(
      process.execPath,
      [
        "--conditions=react-server",
        "--input-type=module",
        "-e",
        'import assert from "node:assert/strict"; assert.match(import.meta.resolve("rn-resizable-panels"), /dist\\/web\\/index\\.js$/);'
      ],
      directory
    );

    if (provenance.targets.includes("native")) {
      run(
        process.execPath,
        [
          "--conditions=react-native",
          "--input-type=module",
          "-e",
          'import assert from "node:assert/strict"; assert.match(import.meta.resolve("rn-resizable-panels"), /dist\\/native\\/index\\.js$/);'
        ],
        directory
      );
    }

    writeFileSync(
      join(directory, "consumer.mts"),
      `
      import { Group, Grid, Workspace, type WorkspaceProps } from "rn-resizable-panels";
      export const components = { Group, Grid, Workspace };
      export type Props = WorkspaceProps;
    `
    );
    writeFileSync(
      join(directory, "consumer.cts"),
      `
      import Panels = require("rn-resizable-panels");
      export const components = { Group: Panels.Group, Grid: Panels.Grid, Workspace: Panels.Workspace };
      export type Props = Panels.WorkspaceProps;
    `
    );
    const flags = [
      "exec",
      "tsc",
      "--strict",
      "--noEmit",
      "--target",
      "es2022",
      "--lib",
      "es2022,dom,dom.iterable"
    ];
    for (const module of ["Node16", "NodeNext"]) {
      run(
        "pnpm",
        [...flags, "--module", module, "consumer.mts", "consumer.cts"],
        directory
      );
    }
    run(
      "pnpm",
      [
        ...flags,
        "--module",
        "ESNext",
        "--moduleResolution",
        "bundler",
        "--customConditions",
        "browser",
        "consumer.mts"
      ],
      directory
    );
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

function run(command: string, args: string[], cwd: string) {
  try {
    execFileSync(command, args, { cwd, encoding: "utf8" });
  } catch (error) {
    const result = error as { stdout?: string; stderr?: string };
    throw new Error(
      `${command} ${args.join(" ")} failed\n${result.stdout ?? ""}${result.stderr ?? ""}`,
      { cause: error }
    );
  }
}

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  globSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { parse, stringify } from "yaml";
import { stageSource } from "#build";
import { upstream, workspace } from "#snapshot";

const publicPackage = join(workspace, "npm/rn-resizable-panels");
const archive = `rn-resizable-panels-${upstream.version}.tgz`;

test("web staging accepts both absent and empty destinations", () => {
  const directory = mkdtempSync(join(tmpdir(), "rn-resizable-panels-staging-"));
  const existing = join(directory, "empty");
  const absent = join(directory, "absent");
  try {
    mkdirSync(existing);
    stageSource("web", existing);
    stageSource("web", absent);
    const original = execFileSync(
      "git",
      ["show", `${upstream.revision}:lib/index.ts`],
      { cwd: workspace }
    );
    assert.deepEqual(readFileSync(join(existing, "index.ts")), original);
    assert.deepEqual(readFileSync(join(absent, "index.ts")), original);
    assert.deepEqual(globSync("**/*.test.*", { cwd: existing }), []);
    assert.throws(() => stageSource("web", existing), /must be empty/);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("a clean consumer resolves the packed entrypoints and type declarations", () => {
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
      assert.match(import.meta.resolve("rn-resizable-panels"), /dist\\/web\\/index\\.js$/);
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

test("a locked native consumer resolves the packed declarations without React DOM", (context) => {
  if (!existsSync(join(publicPackage, "dist/native/index.js"))) {
    context.skip("This build only includes web output");
    return;
  }

  const directory = mkdtempSync(
    join(tmpdir(), "rn-resizable-panels-native-consumer-")
  );
  try {
    run("pnpm", ["pack", "--pack-destination", directory], publicPackage);
    const lock = parse(
      readFileSync(join(workspace, "pnpm-lock.yaml"), "utf8")
    ) as {
      importers: Record<
        string,
        {
          devDependencies: Record<
            string,
            { specifier: string; version: string }
          >;
        }
      >;
    };
    const tools =
      lock.importers["packages/com/leonsilicon/rn-resizable-panels/build"]
        .devDependencies;
    const references = (names: string[]) =>
      Object.fromEntries(names.map((name) => [name, tools[name]]));
    const dependencies = references(["react", "react-native"]);
    const devDependencies = references(["@types/react", "typescript"]);
    const specifiers = (entries: Record<string, { specifier: string }>) =>
      Object.fromEntries(
        Object.entries(entries).map(([name, reference]) => [
          name,
          reference.specifier
        ])
      );
    writeFileSync(
      join(directory, "pnpm-lock.yaml"),
      stringify({
        ...lock,
        importers: { ".": { dependencies, devDependencies } }
      })
    );
    writeFileSync(
      join(directory, "package.json"),
      JSON.stringify({
        name: "resizable-panels-native-consumer",
        private: true,
        type: "module",
        packageManager: "pnpm@10.34.9",
        dependencies: specifiers(dependencies),
        devDependencies: specifiers(devDependencies)
      })
    );
    run(
      "pnpm",
      ["install", "--frozen-lockfile", "--offline", "--ignore-scripts"],
      directory
    );
    run(
      "pnpm",
      ["add", `./${archive}`, "--offline", "--ignore-scripts"],
      directory
    );
    assert.equal(existsSync(join(directory, "node_modules/react-dom")), false);
    writeFileSync(
      join(directory, "consumer.tsx"),
      `
      import { Text } from "react-native";
      import { Cell, Grid, Group, Panel, Separator, Workspace, type WorkspaceProps } from "rn-resizable-panels";
      export const components = { Cell, Grid, Group, Panel, Separator, Workspace };
      export type Props = WorkspaceProps;
      export const example = <Group style={{ flex: 1 }}>
        <Panel><Text>Left</Text></Panel>
        <Separator />
        <Panel><Text>Right</Text></Panel>
      </Group>;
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
      "es2022",
      "--jsx",
      "react-jsx",
      "--types",
      "react",
      "--module",
      "ESNext",
      "--moduleResolution",
      "bundler",
      "--customConditions",
      "react-native",
      "consumer.tsx"
    ];
    run("pnpm", [...flags, "--skipLibCheck"], directory);
    const files = run(
      "pnpm",
      [...flags, "--listFilesOnly"],
      directory
    ).replaceAll("\\", "/");
    assert.match(files, /dist\/native\/types\/index\.d\.ts/);
    assert.doesNotMatch(files, /lib\.dom\.d\.ts|dist\/web\/types/);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

function run(command: string, args: string[], cwd: string) {
  try {
    return execFileSync(command, args, { cwd, encoding: "utf8" });
  } catch (error) {
    const result = error as { stdout?: string; stderr?: string };
    throw new Error(
      `${command} ${args.join(" ")} failed\n${result.stdout ?? ""}${result.stderr ?? ""}`,
      { cause: error }
    );
  }
}

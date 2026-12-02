import assert from "node:assert/strict";
import {
  existsSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync
} from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { applications, command, originalName, packageName } from "#fixture";
import { readJson } from "#inventory";
import { isInside, sha256 } from "#provenance";

const probeName = ".port-public-entry.mjs";
const probe = `import { createRequire } from "node:module";
const name = process.argv[2];
const inspect = process.argv[3] === "inspect";
const require = createRequire(import.meta.url);
process.stdout.write(JSON.stringify({
  esm: import.meta.resolve(name), cjs: require.resolve(name),
  esmExports: inspect ? Object.keys(await import(name)).sort() : undefined,
  cjsExports: inspect ? Object.keys(require(name)).sort() : undefined
}));
`;

function nodeResolution(app, name, conditions = [], inspect = true) {
  const file = join(app, probeName);
  assert.ok(!existsSync(file));
  writeFileSync(file, probe);
  try {
    const flags = conditions.map((condition) => `--conditions=${condition}`);
    const result = JSON.parse(
      command(app, [...flags, file, name, inspect ? "inspect" : "resolve"], {
        bin: process.execPath
      }).check()
    );
    return { ...result, esm: fileURLToPath(result.esm) };
  } finally {
    rmSync(file);
  }
}

export function originalExports(root) {
  const { types } = readJson(join(root, "package.json"));
  const ts = createRequire(join(root, "package.json"))("typescript");
  return {
    runtime: nodeResolution(join(root, "integrations/tests"), originalName)
      .cjsExports,
    declarations: declarationExports(ts, root, [join(root, types)])[0]
  };
}

export function verifyPublicEntries(root, packed, expectedExports) {
  const resolveFromRoot = createRequire(join(root, "package.json"));
  const ts = resolveFromRoot("typescript");
  const installed = packed.installed;
  const entries = packed.manifest.exports["."];
  assert.ok(
    entries.browser &&
      entries.import &&
      entries.require &&
      entries["react-native"]
  );
  const conditions = [
    [
      "node",
      [],
      entries.import.default,
      entries.require.default,
      entries.import.types
    ],
    [
      "browser",
      ["browser"],
      entries.browser.default,
      entries.browser.default,
      entries.browser.types
    ]
  ];
  if (entries["react-server"]) {
    const server = entries["react-server"];
    assert.equal(
      server.default,
      entries.browser.default,
      "React Server and browser use separate client modules"
    );
    conditions.push([
      "react-server",
      ["react-server"],
      server.default,
      server.default,
      server.types
    ]);
  }
  const report = [];
  if (existsSync(join(installed, entries["react-native"].default))) {
    const native = entries["react-native"];
    conditions.push([
      "react-native",
      ["react-native"],
      native.default,
      native.default,
      native.types
    ]);
  } else {
    assert.ok(!existsSync(join(installed, entries["react-native"].types)));
    report.push({ target: "react-native", status: "web-only artifact" });
  }
  for (const appName of applications) {
    const app = join(root, "integrations", appName);
    for (const name of [originalName, packageName]) {
      for (const [target, customConditions, esm, cjs, types] of conditions) {
        // SSR-only Node ESM wrappers and browser packages deliberately have different files.
        const inspect = target === "node";
        const actual = nodeResolution(app, name, customConditions, inspect);
        assert.equal(actual.esm, join(installed, esm));
        assert.equal(actual.cjs, join(installed, cjs));
        if (inspect) {
          assert.deepEqual(
            actual.esmExports,
            expectedExports.runtime,
            `${appName} Node ESM API`
          );
          assert.deepEqual(
            actual.cjsExports,
            expectedExports.runtime,
            `${appName} Node CJS API`
          );
        }
        const result = ts.resolveModuleName(
          name,
          join(app, probeName),
          {
            module: ts.ModuleKind.ESNext,
            moduleResolution: ts.ModuleResolutionKind.Bundler,
            customConditions
          },
          ts.sys
        ).resolvedModule;
        const resolvedTypes = realpathSync(result.resolvedFileName);
        assert.equal(resolvedTypes, join(installed, types));
        assert.ok(isInside(installed, resolvedTypes));
        report.push({
          app: appName,
          name,
          target,
          ...actual,
          types: resolvedTypes,
          esmSha256: sha256(readFileSync(actual.esm)),
          cjsSha256: sha256(readFileSync(actual.cjs)),
          typesSha256: sha256(readFileSync(resolvedTypes))
        });
      }
    }
    if (appName === "next") {
      const config = ts.readConfigFile(
        join(app, "tsconfig.json"),
        ts.sys.readFile
      );
      const { options } = ts.parseJsonConfigFileContent(
        config.config,
        ts.sys,
        app
      );
      const result = ts.resolveModuleName(
        originalName,
        join(app, "app/page.tsx"),
        options,
        ts.sys
      ).resolvedModule;
      assert.equal(
        realpathSync(result.resolvedFileName),
        join(installed, packed.manifest.types)
      );
      report.push({
        app: appName,
        name: originalName,
        target: "next-types",
        types: result.resolvedFileName
      });
    }
  }
  const cjsTypes = ts.resolveModuleName(
    packageName,
    join(root, "test.cjs"),
    {
      module: ts.ModuleKind.NodeNext,
      moduleResolution: ts.ModuleResolutionKind.NodeNext
    },
    ts.sys,
    undefined,
    undefined,
    ts.ModuleKind.CommonJS
  ).resolvedModule;
  assert.equal(
    realpathSync(cjsTypes.resolvedFileName),
    join(installed, entries.require.types)
  );
  report.push({ target: "node-cjs-types", types: cjsTypes.resolvedFileName });

  const files = [
    ...new Set([
      entries.browser.types,
      entries.import.types,
      entries.require.types
    ])
  ].map((file) => join(installed, file));
  for (const [index, exports] of declarationExports(
    ts,
    root,
    files
  ).entries()) {
    assert.deepEqual(
      exports,
      expectedExports.declarations,
      `Declaration API of ${files[index]}`
    );
    report.push({
      target: "declaration-exports",
      types: files[index],
      exports
    });
  }
  return report;
}

function declarationExports(ts, root, files) {
  const program = ts.createProgram(files, {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.NodeNext,
    moduleResolution: ts.ModuleResolutionKind.NodeNext,
    strict: true,
    noEmit: true,
    typeRoots: [join(root, "node_modules/@types")],
    types: ["react", "react-dom"],
    // Deliberately type check the declaration files as installed, including their relative imports.
    skipLibCheck: false
  });
  const diagnostics = ts.getPreEmitDiagnostics(program);
  assert.equal(
    diagnostics.length,
    0,
    ts.formatDiagnosticsWithColorAndContext(diagnostics, {
      getCanonicalFileName: (file) => file,
      getCurrentDirectory: () => process.cwd(),
      getNewLine: () => "\n"
    })
  );
  const checker = program.getTypeChecker();
  return files.map((file) => {
    const source = program.getSourceFile(file);
    const module = checker.getSymbolAtLocation(source);
    assert.ok(module, `Missing TypeScript declaration module: ${file}`);
    return checker
      .getExportsOfModule(module)
      .map((symbol) => symbol.name)
      .sort();
  });
}

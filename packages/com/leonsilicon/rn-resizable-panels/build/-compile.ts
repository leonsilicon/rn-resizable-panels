import { cpSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, relative, resolve, sep } from "node:path";
import { build, type BuildOptions } from "esbuild";
import ts from "typescript";

type Names = { values: string[]; types: string[] };

export function publicNames(file: string): Names {
  const entry = ts.createSourceFile(
    file,
    readFileSync(file, "utf8"),
    ts.ScriptTarget.ESNext,
    true
  );
  const result: Names = { values: [], types: [] };
  const included = new Set<string>();
  for (const statement of entry.statements) {
    if (
      !ts.isExportDeclaration(statement) ||
      !statement.exportClause ||
      !ts.isNamedExports(statement.exportClause)
    ) {
      throw new Error(
        `Unexpected public export node in ${file}: ${statement.getText(entry)}`
      );
    }
    for (const item of statement.exportClause.elements) {
      const name = item.name.text;
      if (!ts.isIdentifier(item.name) || included.has(name)) {
        throw new Error(
          `Unexpected or duplicate public export ${name} in ${file}`
        );
      }
      included.add(name);
      result[statement.isTypeOnly || item.isTypeOnly ? "types" : "values"].push(
        name
      );
    }
  }
  return result;
}

export async function compile(
  platform: "web" | "native",
  snapshot: string,
  output: string,
  names: Names
) {
  const root = join(snapshot, "lib");
  const entry = join(root, "index.ts");
  const destination = join(output, platform);
  const native = platform === "native";
  const commonJS = join(output, "web-cjs");
  writeTypes(entry, root, join(destination, "types"), native);
  const bundle = {
    absWorkingDir: snapshot,
    entryPoints: [entry],
    bundle: true,
    packages: "external",
    jsx: "automatic",
    target: "es2022",
    legalComments: "eof",
    banner: { js: '"use client";' },
    tsconfigRaw: { compilerOptions: { useDefineForClassFields: true } },
    metafile: true
  } satisfies BuildOptions;
  const runtime = native
    ? join(destination, "index.js")
    : join(commonJS, "index.cjs");
  const result = await build({
    ...bundle,
    platform: native ? "neutral" : "node",
    conditions: native ? ["react-native"] : undefined,
    format: native ? "esm" : "cjs",
    outfile: runtime
  });
  const [metadata] = Object.values(result.metafile.outputs);
  const external = native
    ? new Set(["react", "react/jsx-runtime", "react-native"])
    : new Set(["react", "react/jsx-runtime", "react-dom"]);
  for (const imported of metadata.imports) {
    if (!imported.external || !external.has(imported.path)) {
      throw new Error(`Unexpected ${platform} runtime import ${imported.path}`);
    }
  }
  const exported = native
    ? metadata.exports
    : Object.keys(createRequire(import.meta.url)(runtime));
  if (exported.slice().sort().join() !== names.values.slice().sort().join()) {
    throw new Error(
      `Unexpected ${platform} runtime exports: ${exported.join(", ")}`
    );
  }

  if (native) return;

  cpSync(join(destination, "types"), join(commonJS, "types"), {
    recursive: true
  });
  writeFileSync(join(commonJS, "package.json"), '{"type":"commonjs"}\n');
  writeFileSync(
    join(destination, "index.js"),
    [
      '"use client";',
      'import library from "../web-cjs/index.cjs";',
      ...names.values.map((name) => `export const ${name} = library.${name};`),
      ""
    ].join("\n")
  );
}

function writeTypes(
  entry: string,
  root: string,
  destination: string,
  native: boolean
) {
  const program = ts.createProgram([entry], {
    rootDir: root,
    outDir: destination,
    lib: native
      ? ["lib.es2022.d.ts"]
      : ["lib.es2022.d.ts", "lib.dom.d.ts", "lib.dom.iterable.d.ts"],
    types: ["node", "react"],
    declaration: true,
    emitDeclarationOnly: true,
    noEmitOnError: true,
    strict: true,
    exactOptionalPropertyTypes: true,
    skipLibCheck: true,
    verbatimModuleSyntax: true,
    jsx: ts.JsxEmit.ReactJSX,
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler
  });
  if (native) verifyNativeJsx(program, root);
  const result = program.emit(undefined, undefined, undefined, true, {
    afterDeclarations: [withRuntimeExtensions]
  });
  if (result.emitSkipped || result.diagnostics.length) {
    throw new Error(
      ts.formatDiagnostics(result.diagnostics, {
        getCurrentDirectory: () => dirname(root),
        getCanonicalFileName: (file) => file,
        getNewLine: () => "\n"
      })
    );
  }
}

function withRuntimeExtensions(context: ts.TransformationContext) {
  const { factory } = context;
  return (file: ts.SourceFile | ts.Bundle) => {
    if (!ts.isSourceFile(file)) return file;
    const { fileName } = file;

    function withExtension(specifier: ts.Expression | undefined) {
      if (
        !specifier ||
        !ts.isStringLiteral(specifier) ||
        !specifier.text.startsWith(".")
      ) {
        return specifier;
      }
      const source = specifier.text;
      if (/\.[cm]?js$/.test(source)) return specifier;
      const base = source.replace(/(?:\.d)?\.tsx?$/, "");
      const candidate = resolve(dirname(fileName), base);
      const location = [candidate, join(candidate, "index")].find((path) =>
        [".ts", ".tsx", ".d.ts"].some((suffix) =>
          ts.sys.fileExists(path + suffix)
        )
      );
      if (!location) {
        throw new Error(
          `Cannot resolve declaration import ${source} in ${fileName}`
        );
      }
      return factory.createStringLiteral(
        base + (location === candidate ? ".js" : "/index.js")
      );
    }
    const visitor: ts.Visitor = (node) => {
      if (ts.isImportDeclaration(node)) {
        return factory.updateImportDeclaration(
          node,
          node.modifiers,
          node.importClause,
          withExtension(node.moduleSpecifier)!,
          node.attributes
        );
      }
      if (ts.isExportDeclaration(node)) {
        return factory.updateExportDeclaration(
          node,
          node.modifiers,
          node.isTypeOnly,
          node.exportClause,
          withExtension(node.moduleSpecifier),
          node.attributes
        );
      }
      if (
        ts.isImportTypeNode(node) &&
        ts.isLiteralTypeNode(node.argument) &&
        ts.isStringLiteral(node.argument.literal)
      ) {
        return factory.updateImportTypeNode(
          node,
          factory.createLiteralTypeNode(
            withExtension(node.argument.literal) as ts.StringLiteral
          ),
          node.attributes,
          node.qualifier,
          node.typeArguments,
          node.isTypeOf
        );
      }
      return ts.visitEachChild(node, visitor, context);
    };
    return ts.visitEachChild(file, visitor, context);
  };
}

function verifyNativeJsx(program: ts.Program, root: string) {
  const errors: string[] = [];
  for (const file of program.getSourceFiles()) {
    if (!file.fileName.startsWith(root + sep) || file.isDeclarationFile)
      continue;
    const visit = (node: ts.Node) => {
      if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
        if (ts.isIdentifier(node.tagName) && /^[a-z]/.test(node.tagName.text)) {
          const { line } = file.getLineAndCharacterOfPosition(
            node.tagName.getStart(file)
          );
          errors.push(
            `${relative(root, file.fileName)}:${line + 1} <${node.tagName.text}>`
          );
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(file);
  }
  if (errors.length) {
    throw new Error(
      `Unexpected DOM JSX in staged native sources:\n${errors.join("\n")}`
    );
  }
}

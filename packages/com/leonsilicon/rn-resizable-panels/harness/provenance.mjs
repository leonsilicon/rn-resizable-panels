import assert from "node:assert/strict";
import { appendFileSync, readFileSync, realpathSync } from "node:fs";
import { createHash } from "node:crypto";
import { isAbsolute, relative, resolve, sep } from "node:path";

export function sha256(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

export function isInside(root, file) {
  const path = relative(root, file);
  return (
    path !== "" &&
    path !== ".." &&
    !path.startsWith(`..${sep}`) &&
    !isAbsolute(path)
  );
}

function record(value) {
  appendFileSync(
    process.env.PORT_RESOLUTION_TRACE,
    `${JSON.stringify(value)}\n`
  );
}

export function stagedSourceProvenance() {
  const stage = JSON.parse(
    readFileSync(process.env.PORT_STAGE_MANIFEST, "utf8")
  );
  return {
    name: "panels-staged-source-provenance",
    enforce: "pre",
    transform(_code, id) {
      const file = id.split("?")[0];
      if (!isAbsolute(file)) return;
      assert.ok(
        !isInside(stage.archiveLib, file),
        `Original implementation loaded: ${file}`
      );
      assert.ok(
        !isInside(stage.checkoutLib, file),
        `Checkout implementation loaded: ${file}`
      );
      const path = relative(stage.lib, file);
      if (!isInside(stage.lib, file) || stage.fixtures.includes(path)) return;
      assert.equal(realpathSync(file), file, `Unexpected source link: ${file}`);
      const digest = sha256(readFileSync(file));
      assert.equal(
        digest,
        stage.modules[path],
        `Unverified generated source: ${file}`
      );
      record({ kind: "staged-source", path, sha256: digest });
    }
  };
}

export function packedPackageProvenance() {
  const installed = process.env.PORT_PACKED_PACKAGE;
  if (!installed) return { name: "panels-original-package" };
  return {
    name: "panels-packed-package-provenance",
    enforce: "pre",
    async resolveId(source, importer, options) {
      if (
        source !== "react-resizable-panels" &&
        source !== "rn-resizable-panels"
      )
        return;
      const result = await this.resolve(source, importer, {
        ...options,
        skipSelf: true
      });
      assert.ok(
        result,
        `No packed package resolution for ${source} from ${importer}`
      );
      const environment =
        this.environment?.name ?? (options.ssr ? "ssr" : "client");
      if (result.external && !isAbsolute(result.id)) {
        const base =
          importer && isAbsolute(importer)
            ? resolve(importer, "..")
            : process.cwd();
        // External SSR imports are checked by the Node probe and the original SSR tests.
        assert.equal(result.id, source);
        record({ kind: "external", environment, source, importer, base });
        return result;
      }
      const file = realpathSync(result.id.replace(/\?.*$/, ""));
      assert.ok(
        isInside(installed, file),
        `Resolved outside installed tarball: ${file}`
      );
      assert.ok(
        isInside(resolve(installed, "dist/web"), file),
        `Resolved outside web ESM: ${file}`
      );
      record({ kind: "resolve", environment, source, importer, file });
      return result;
    },
    generateBundle(_, bundle) {
      for (const chunk of Object.values(bundle)) {
        if (chunk.type !== "chunk") continue;
        for (const file of Object.keys(chunk.modules)) {
          if (isInside(installed, file)) {
            record({
              kind: "bundle",
              environment: this.environment?.name,
              chunk: chunk.fileName,
              file
            });
          }
        }
      }
    }
  };
}

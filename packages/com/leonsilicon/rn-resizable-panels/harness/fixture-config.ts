import type { Transform } from "@codemod.com/jssg-types/main";
import type TypeScript from "@codemod.com/jssg-types/langs/typescript";

// This pass is only run on copies of the pinned fixture configuration files.
const transform: Transform<TypeScript> = (root) => {
  const node = root.root();
  const path = root.filename().replaceAll("\\", "/");

  if (path.endsWith("/next/next.config.ts")) {
    const [config, duplicate] = node.findAll({
      rule: {
        pattern: "const nextConfig: NextConfig = { /* config options here */ };"
      }
    });
    if (!config || duplicate)
      throw new Error(`Next source-map instrumentation drift: ${path}`);
    const value = config.field("value");
    // tree-sitter may return the declarator as a child of the declaration.
    const object = value ?? config.find({ rule: { kind: "object" } });
    if (!object || !object.is("object"))
      throw new Error(`Expected empty Next config: ${path}`);
    return node.commitEdits([
      object.replace(`{
  productionBrowserSourceMaps: true,
  experimental: { serverSourceMaps: true }
}`)
    ]);
  }

  const expected = path.endsWith("/vike/vite.config.ts")
    ? "[vike(), react(), tailwindcss()]"
    : path.endsWith("/vite/vite.config.ts")
      ? "[react(), tailwindcss()]"
      : undefined;
  if (!expected) throw new Error(`Unexpected fixture config: ${path}`);
  const [plugins, duplicate] = node.findAll({ rule: { pattern: expected } });
  if (!plugins || duplicate)
    throw new Error(`Vite plugin instrumentation drift: ${path}`);
  return `import { packedPackageProvenance } from "../../.port-harness/provenance.mjs";\n${node.commitEdits(
    [plugins.replace(`[packedPackageProvenance(), ${expected.slice(1)}`)]
  )}`;
};

export default transform;

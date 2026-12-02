# @-/com.leonsilicon.rn-resizable-panels.build

Use Node.js 24 or 26 and pnpm 10.34.9. From the repository root, run the following commands.

```sh
pnpm install --frozen-lockfile
pnpm port:check
pnpm port:build
pnpm port:test-package
pnpm port:pack
```

The builder archives `lib`, the root manifest and the MIT license from upstream
commit `afcd60a8f3e0b96acb046a5a11a40f8e0e028911`. It verifies the archived tree
and release number, then copies the library into a separate native stage.
Codemod 1.18.7 and JSSG types 1.6.3 match the RN Base UI toolchain. Each platform
compiles from its staging directory. The library and its upstream tests stay in
their original tree. Shared algorithms come from the pinned source.

Each native package has a `targets.json` manifest and a default JSSG transform in
`transform.ts`.

```json
{
  "targets": ["lib/flex/components/Group.tsx"],
  "overlays": {
    "lib/native/example.ts": "@overlay/lib/native/example.ts"
  }
}
```

`targets` lists existing repository-relative TypeScript source files. The
runner calls the transform per file with `params.file` set to that path and
`params.dist` set to the absolute archive root. `source.filename()` is the
absolute staged path. Target selectors should identify the expected symbol and
node kinds, and throw with the file and expected and observed counts on drift.
The runner rejects duplicate targets, unchanged results and overlays that
would replace pinned files. `overlays` names new staged files and their
package-relative templates.

`pnpm port:stage-web <empty-dir>` and `pnpm port:stage-native <empty-dir>`
export the source tree with `index.ts` at its root. Native staging accepts
repeated `--family=<shared|flex|grid|workspace>` options for local family tests.
`pnpm port:build --web-only` generates a web fixture for the parity harness.
Use the full build when preparing the public tarball.

`pnpm port:test-package` installs the current tarball into an isolated
consumer using the versions already available in the frozen workspace
store. It checks server rendering, CommonJS and ESM export identity, browser
resolution, and Node16, NodeNext and bundler declarations. A full build also
checks an isolated React Native consumer with the locked dependencies and
ES2022 declarations.

The npm root export checks `react-native`, `react-server`, `browser`, `import`,
`require` and `default` in that order. Native types use the `react-native`
custom TypeScript condition. React Server Components, browsers and generic
ESM imports select one client boundary over the CommonJS web implementation.
This keeps component contexts shared when frameworks mix condition sets
or module formats. The generated provenance records the pin,
tool versions, build targets, hashes for the staged native changes, and value
and type exports in source order.

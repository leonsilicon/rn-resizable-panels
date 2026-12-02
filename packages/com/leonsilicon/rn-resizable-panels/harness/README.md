# @-/com.leonsilicon.rn-resizable-panels.harness

From the fork root, install its locked dependencies, then run the harness with Node 22.18 or later and pnpm 10.34.9.

```sh
pnpm install --frozen-lockfile
node packages/com/leonsilicon/rn-resizable-panels/harness/run.mjs
```

Pass a locally packed `rn-resizable-panels` tarball as the only argument to verify that artifact. The default builds and packs the web target. A full tarball also runs the React Native runtime and declaration **resolution** probe. The script prints a disposable artifact directory with the runner logs, raw and normalized case reports, `summary.json`, and the stage, tarball, dependency lock and resolver evidence. Its subprocesses need the original integration ports 3010, 3011 and 3012. Keep each Chromium run isolated and headless. The runner installs the lockfile's Playwright Chromium headless shell in the run directory. `PORT_CHROMIUM_CACHE` can point to a separately prepared task-local installation. Set `PORT_PNPM_BIN` to a pinned pnpm executable if a global shim selects a different release.

Set `PORT_VITEST_WORKERS` to limit both Vitest runs to the same worker count on a shared host.

Use a task-owned headless Camoufox session for ordinary browser QA and a named headless agent-browser session for interactive Chromium checks. The exhaustive reproduction runs Playwright 1.57.0 with its pinned Chromium 143.0.7499.4 headless shell and per-worker temporary profiles so the original `Browser` fixture owns test contexts and popups.

## Original workflow mapping

| Upstream workflow              | Reference                                                                                                                                     | Generated or packed target                                                                                                                                                           |
| ------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `vitest.yml`                   | Original `pnpm run test:ci` against an archive of the upstream tree                                                                           | Same runner, original setup, 94 unchanged files, and Node/jsdom annotations against `pnpm port:stage-web`                                                                            |
| `playwright.yml` Chromium jobs | `pnpm build` includes the original `build:lib`, then Vite production build and `pnpm e2e:test` with each original project and `E2E_APPS=vite` | `pnpm port:build --web-only` and packed install, Vite production build, and the same independent Playwright projects                                                                 |
| `playwright.yml` SSR job       | `pnpm integrations:build` then `pnpm e2e:test tests/default-layout.spec.tsx` in both projects                                                 | Original Vite, Next and Vike production build/start scripts against the installed tarball, plus the original six SSR case occurrences                                                |
| `typescript.yml`               | Original `pnpm build` and `pnpm tsc`                                                                                                          | Original docs build and `pnpm tsc` against staged web source, framework build/type checks against the packed declarations, installed declaration checking with `skipLibCheck: false` |
| `eslint.yml`, `prettier.yml`   | `pnpm lint` and `pnpm run prettier:ci`                                                                                                        | Repository source hygiene, with the fork's `pnpm port:check` for port tooling                                                                                                        |
| `pending-changes.yml`          | `pnpm dev` and `pnpm run compile` followed by a working-tree diff                                                                             | Upstream docs generation and repository diff, with no packaged test cases                                                                                                            |

The reference builds the original full library once for both Playwright lanes. Its Chromium-only upstream CI job uses `pnpm prerelease` with `SKIP_TYPE_DECLARATIONS=true`, which runs the same library build without emitting declarations. The harness uses the equivalent library output from the full build so it can also verify the SSR and declaration paths. It keeps both original Playwright project configurations, their worker settings, viewport, popup flag, and CI timeouts.

## Inventory and resolution

`pinned-cases.json` records exact runner-expanded identities as `[file, project, suites, title, occurrence]`. This includes 504 Node and 991 jsdom Vitest occurrences, 158 Chromium and 158 Chromium popup occurrences, and six SSR occurrences. An occurrence differentiates identical titles within one file, project, and suite path. The gate checks each role independently against the pin, checks the complete file population, preserves original skips, and reports unexpected skips, failures and retries. The build leaves every original test and helper byte-for-byte unchanged.

Private Vitest imports need the staged, unbundled web source. The harness replaces the archive's implementation directory with the build's staged output and restores only test fixtures from the archive. The Vitest plugin hashes each loaded implementation module, verifies the hashes against the staged manifest and rejects paths into the original reference or fork checkout. Playwright and framework consumers use a pnpm `file:` dependency on the actual tarball under both the historical import name and the public name. The original lock is saved separately. The candidate lock guard permits only the named importer changes and new entries for the tarball.

The guarded JSSG changes add Vite and Vike resolver and bundle evidence and turn on Next source maps in the disposable integration configs. Vike's client imports must resolve to packed ESM. SSR externals are validated by the package resolution probe and the original server tests. Next's emitted client and server source-map content must match files from the installed tarball. The public probe verifies real paths and bytes for Node CommonJS, Node ESM, browser and React Server selections, checks framework declaration resolution, and compares the packed web runtime and declaration export names against the original build.

## Native conformance

`native-conformance.mjs` lets family tests cite the exact upstream case identity and describe the assertion they run through a native driver. `deliverLayouts` sends measured React Native layout events as a batch. `deliverResponderGesture` sends grant, move and release or termination events through the rendered native host. Test callbacks own the original behavioral assertions, for example minimum and maximum sizes, snap values, callback order and the committed model. Use React Native Testing Library or an isolated emulator fixture to drive the assertions. The helpers also expose browser-specific assertions such as CSS zoom, browser cursor styles, HTML top-layer hit testing, cross-document lifecycle, window tear-off and SSR hydration. These classifications do not remove cases from the web gate or claim that an equivalent native behavior passed.

```sh
node --test packages/com/leonsilicon/rn-resizable-panels/harness/harness.node-test.mjs
```

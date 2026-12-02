# @-/com.leonsilicon.rn-resizable-panels.native.workspace

## Native Workspace platform boundaries

Workspace keeps the pinned serializable model, update and cancellation callbacks, and model methods. Native `elementRef` resolves to the root React Native View. Pass View styles, including style arrays, to `style` and `styles`. In `renderTab`, spread the provided props on a Pressable and forward its ref. Supply Text for text content in custom renderers. Tab and floating tabset content use measured native panels. A stable content layer keeps a tab's React state when it moves between tabsets in the same workspace.

Generated model node IDs retain the upstream hexadecimal representation on Hermes runtimes that lack Web Crypto.

The native `usePopoutWindows` entry opens an in-app surface at the supplied size and position. Render the result of its `render` method in a positioned ancestor alongside the main workspace. Its `screenX` and `screenY` offset the surface inside that ancestor in layout points. `onOpen` and `render` receive a `PopoutWindow` with `id`, a `surface` View ref, and `close()`. Closing from the surface uses the same `onClose` docking behavior. `getState()` saves the current model and surface rectangle. `closeAll()`, closing an empty popout, and unmount preserve the upstream close behavior.

Browser Window objects, DOM portals, CSS stylesheet copying, browser window coordinates, and cross-application HTML drag events belong to the web entry. The web popout contract still uses `window`, `container`, and separate browser documents. The native surface follows the host app's lifecycle, z-order, and clipping. Render it in an ancestor large enough to display the requested bounds. Native styling comes from the View tree. `serverRenderTabContent` applies to web hydration.

Native drag groups transfer tabs between mounted Workspaces in the same React Native runtime. A drag started inside the workspace can use its touch responder. A source outside the workspace can supply `subscribe({ move, release, cancel })` on the native gesture argument to `startExternalDrag` and forward its own responder events. Supply a `tab` to the options or app-provided typed drag `data` for `acceptExternalDrop`. An app-level Operating System drag session needs an integration that supplies this data and the gesture events. The native tear-off callback uses positions in the host view's input coordinate system.

Touch and accessibility actions trigger native selection and movement. The browser's keyboard shortcuts continue to run in the web entry. Native adjustable separators expose accessibility increments and decrements. Native tabs expose close, reorder, move, drop, and cancel accessibility actions.

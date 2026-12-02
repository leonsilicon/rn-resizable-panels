# @-/com.leonsilicon.rn-resizable-panels.native.flex

React Native renders groups, panels, separators and previews as Views. Group,
Panel and Separator accept native View props, refs and style arrays. Panel style
applies to the inner content View. The outer View participates in group sizing,
while scrollable panel content can use React Native's ScrollView.

Sizing and imperative APIs use the upstream constraints and percentage rules.
Numbers and `px` values express logical points. Percentages use the space
available to the panels after padding, gaps and measurable intervening content.
Viewport units use React Native's window dimensions. Native font-relative
constraints use 14 points per `em` and 16 points per `rem`.

The native regression suite installs a packed artifact and resolves the
`react-native` entry. Its host fixture delivers measured layout, responder, key
and accessibility events while the package runs its real state and layout code.

```sh
RN_PANELS_PACK_PATH=/absolute/path/to/rn-resizable-panels-4.27.0.tgz \
  pnpm --filter @-/com.leonsilicon.rn-resizable-panels.native.flex test
```

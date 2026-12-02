# @-/com.leonsilicon.rn-resizable-panels.native.grid

The Grid, Cell, and Gridline render React Native Views. The Grid measures its content box, gaps, and native gridline gutters, then positions cells and gridlines in the measured track geometry. It uses the pinned resize engine and layout strategy for implicit cell boundaries, intersecting gridlines, track constraints, snap behavior, and imperative ref methods. Use `testID` for a native test selector and `style` for View styles. Wrap cell content in a ScrollView for scrolling.

`useDefaultGridLayout` accepts the upstream synchronous storage adapter contract. The default native storage lasts for the React Native JavaScript runtime. Supply an app storage adapter if a saved layout must survive app restarts. Gridlines use native adjustable accessibility actions.

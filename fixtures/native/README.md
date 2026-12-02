# Native Flex, Grid, and Workspace fixture

This Expo app imports the contents of the package tarball via the public `rn-resizable-panels` entry. Prepare a fresh directory so Expo's generated iOS project and package installation stay outside the source checkout.

```sh
pnpm port:build
fixture=$(mktemp -d)
cp fixtures/native/{App.tsx,app.json,index.js,package.json,with-ios-scene.cjs} "$fixture/"
pnpm -C npm/rn-resizable-panels pack --pack-destination "$fixture"
cd "$fixture"
npm install
stim ios --slot grid-workspace
```

The fixture's Expo config plugin gives the generated iOS app a UIKit scene on iOS 27.

Use the simulator and agent-device state directory reported by Stim. Record the accessibility tree with `agent-device snapshot -i --actions` and use a coordinate swipe or `agent-device gesture drag` for native touch interactions. The scene updates observable labels from the actual package callbacks.

After opening `com.leonsilicon.resizable-panels-qa` with agent-device on the simulator Stim reported, run `node fixtures/native/check-ios.mjs` from the fork. The script checks Flex drag and layout restoration, Grid intersection drag, layout restore, spanning cells, state-preserving docking, reordering, split resize, floating move and resize, and native popout close-to-dock. Set `RN_PANELS_QA_REPORT` to write the resulting accessibility snapshots to a JSON file.

| Pinned scenario                                               | Native assertion                                                                                                                                                                        |
| ------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Flex group resize and layout persistence                      | Drag the divider, observe a live layout change and user completion callback, then remount the Group and confirm that the persisted percentages are restored.                            |
| Grid integration, initial row sizes and column snap           | Rows start at 50/50 and the columns snap to 35/65. The bottom cell spans both columns.                                                                                                  |
| Grid integration, column and row resize                       | Drag the upper vertical gridline and the horizontal gridline separately. Their corresponding track percentages change and the completion label reports a user resize.                   |
| Grid integration, intersecting gridlines                      | Drag where the explicit handles meet. Both sets of percentages change.                                                                                                                  |
| Grid integration, spanning cells                              | Hide the gridlines. Drag along the expected column boundary inside the spanning bottom cell, then along the same boundary in the top row. Only the top-row gesture changes the columns. |
| Grid unit, on-release snap and persistence                    | Enable release snap, drag the column gridline near 35% or 65%, then choose **Restore grid**. The released, snapped percentages remain.                                                  |
| Grid unit, track handle                                       | Choose **Collapse or expand sidebar** twice. The sidebar uses its collapsed size and returns to the prior layout.                                                                       |
| Workspace integration, moves a tab without remounting content | Increment Alpha's counter, drag Alpha to the center of the right panel, and confirm `Alpha in right`, the existing count, and a `move user` callback.                                   |
| Workspace integration, reorders tabs                          | In a reset Workspace, drag Beta before Alpha in the left tab list. Inspect tab order and selected state in the accessibility tree.                                                      |
| Workspace integration, floating tabsets                       | Float Alpha, drag its toolbar handle to move it, then drag a corner to resize it. Check the `move user` and `resize user` callbacks, then drag its tab back into a docked tabset.       |
| Workspace integration, split resize                           | Drag the divider. Check that both panel regions change size and that the model reports `resize user` when released.                                                                     |

The accessibility equivalents include adjustable Gridlines and Workspace separators, selected tabs, close/collapse/maximize buttons, and named tab accessibility actions for moving and reordering. Invoke actions through the simulator accessibility tree when the runner supports them.

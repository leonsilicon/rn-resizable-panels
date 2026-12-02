# rn-resizable-panels

React and React Native resizable panel groups, grids and workspaces. The web
entry preserves the [react-resizable-panels API](https://github.com/bvaughn/react-resizable-panels/tree/afcd60a8f3e0b96acb046a5a11a40f8e0e028911#readme)
from version 4.27.0.

## React Native example

```tsx
import { Text } from "react-native";
import { Group, Panel, Separator } from "rn-resizable-panels";

export function SplitView() {
  return (
    <Group orientation="horizontal">
      <Panel defaultSize="40%">
        <Text>First panel</Text>
      </Panel>
      <Separator />
      <Panel>
        <Text>Second panel</Text>
      </Panel>
    </Group>
  );
}
```

Metro selects the React Native entry. TypeScript projects using bundler
resolution can add `"react-native"` to `compilerOptions.customConditions`
to select the matching declaration files. Web applications need React and
React DOM. Native applications need React and React Native.

This package is a fork of Brian Vaughn's MIT-licensed
[react-resizable-panels](https://github.com/bvaughn/react-resizable-panels).
The tarball includes the upstream license and `dist/provenance.json`.

import { Pressable, Text, View } from "react-native";
import type { ReactNode } from "react";
import type { PopoutWindow, PopoutWindowRect } from "../workspace/types";

let nextLayer = 100;

export function NativePopoutSurface({
  children,
  popout,
  rect
}: {
  children: ReactNode;
  popout: PopoutWindow;
  rect: PopoutWindowRect;
}) {
  return (
    <View
      accessibilityLabel="Workspace popout"
      ref={popout.surface}
      testID={popout.id}
      style={{
        position: "absolute",
        left: rect.screenX,
        top: rect.screenY,
        width: rect.width,
        height: rect.height,
        zIndex: nextLayer
      }}
    >
      <Pressable
        accessibilityLabel="Close workspace popout"
        accessibilityRole="button"
        onPress={popout.close}
      >
        <Text>×</Text>
      </Pressable>
      <View style={{ flex: 1 }}>{children}</View>
    </View>
  );
}

import type { NativeLayoutElement, NativeViewAttributes } from "./layout";
import {
  getMountedAxisState,
  getRegisteredAxis
} from "../global/mutable-state/axes";
import { onDocumentKeyDown } from "../global/event-handlers/onDocumentKeyDown";

type KeyEvent = {
  nativeEvent: { key: string; shiftKey?: boolean };
  isDefaultPrevented?: () => boolean;
  preventDefault?: () => void;
};

export type SeparatorAttributes = NativeViewAttributes & {
  onKeyDown?: (event: KeyEvent) => void;
};

export function getNativeSeparatorProps({
  attributes,
  axisId,
  element,
  disabled,
  focusable,
  values
}: {
  attributes?: SeparatorAttributes | undefined;
  axisId: string;
  element: () => NativeLayoutElement | null;
  disabled: boolean | undefined;
  focusable: boolean;
  values: {
    valueMin?: number | undefined;
    valueMax?: number | undefined;
    valueNow?: number | undefined;
  };
}) {
  const {
    accessibilityActions,
    accessibilityState,
    accessibilityValue,
    onAccessibilityAction,
    onAccessibilityTap,
    onKeyDown,
    ...rest
  } = attributes ?? {};
  const defaults = [
    { name: "increment" },
    { name: "decrement" },
    { name: "activate" }
  ];

  function keyDown(key: string, shiftKey = false, preventDefault = () => {}) {
    const host = element();
    const axis = getRegisteredAxis(axisId);
    const state = getMountedAxisState(axisId);
    const separator = axis?.separators.find(({ element }) => element === host);
    if (
      disabled ||
      !host ||
      !axis ||
      !state ||
      state.defaultLayoutDeferred ||
      !separator ||
      !state.separatorToItems.has(separator)
    )
      return;
    onDocumentKeyDown({
      currentTarget: host,
      defaultPrevented: false,
      key,
      shiftKey,
      preventDefault
    });
  }

  function adjust(actionName: string) {
    const axis = getRegisteredAxis(axisId);
    if (actionName === "activate") keyDown("Enter");
    else if (actionName === "increment")
      keyDown(axis?.orientation === "vertical" ? "ArrowDown" : "ArrowRight");
    else if (actionName === "decrement")
      keyDown(axis?.orientation === "vertical" ? "ArrowUp" : "ArrowLeft");
  }

  return {
    ...rest,
    accessible: rest.accessible ?? true,
    accessibilityRole: "adjustable" as const,
    accessibilityActions: [
      ...(accessibilityActions ?? []),
      ...defaults.filter(
        ({ name }) =>
          !accessibilityActions?.some((action) => action.name === name)
      )
    ],
    accessibilityState: { ...accessibilityState, disabled: !!disabled },
    accessibilityValue: {
      ...accessibilityValue,
      ...(values.valueMin !== undefined && { min: values.valueMin }),
      ...(values.valueMax !== undefined && { max: values.valueMax }),
      ...(values.valueNow !== undefined && { now: values.valueNow })
    },
    focusable,
    onAccessibilityAction: ((event) => {
      onAccessibilityAction?.(event);
      if (!event.isDefaultPrevented?.()) adjust(event.nativeEvent.actionName);
    }) satisfies NonNullable<NativeViewAttributes["onAccessibilityAction"]>,
    onAccessibilityTap: () => {
      onAccessibilityTap?.();
      adjust("activate");
    },
    onKeyDown(event: KeyEvent) {
      onKeyDown?.(event);
      if (!event.isDefaultPrevented?.()) {
        keyDown(event.nativeEvent.key, event.nativeEvent.shiftKey, () =>
          event.preventDefault?.()
        );
      }
    }
  };
}

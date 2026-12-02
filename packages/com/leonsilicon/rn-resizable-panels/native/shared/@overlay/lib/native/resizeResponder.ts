import { useEffect, useRef, type RefObject } from "react";
import {
  AppState,
  type GestureResponderEvent,
  type ViewProps
} from "react-native";
import { calculateHitRegions } from "../global/dom/calculateHitRegions";
import { getMountedAxes } from "../global/mutable-state/axes";
import {
  getInteractionState,
  updateInteractionState
} from "../global/mutable-state/interactions";
import type { HitRegion, Layout, RegisteredResizeAxis } from "../global/types";
import { abortActivePointerResize } from "../global/utils/abortActivePointerResize";
import { calculateResizePreviews } from "../global/utils/calculateResizePreviews";
import { completeActivePointerResize } from "../global/utils/completeActivePointerResize";
import { findClosestHitRegion } from "../global/utils/findClosestHitRegion";
import { getImperativeItemMethods } from "../global/utils/getImperativeItemMethods";
import { updateActiveHitRegions } from "../global/utils/updateActiveHitRegion";
import type { Point } from "../types";
import { getNativeRect, type NativeLayoutElement } from "./layout";
import { recordNativePointerType } from "./input";

function readPointer(event: GestureResponderEvent, fallback: string) {
  const nativeEvent =
    event.nativeEvent as GestureResponderEvent["nativeEvent"] & {
      pointerType?: string;
      button?: number;
    };
  const {
    identifier,
    pageX,
    pageY,
    pointerType = fallback,
    button = 0
  } = nativeEvent;
  return {
    pointerId: Number(identifier),
    pointerType,
    x: pageX,
    y: pageY,
    button
  };
}

function findRegions(
  axisIds: readonly string[],
  point: Point,
  pointerType: string
) {
  const regions: HitRegion[] = [];
  getMountedAxes().forEach((state, axis) => {
    if (
      axis.disabled ||
      state.defaultLayoutDeferred ||
      !axisIds.includes(axis.id)
    )
      return;
    const minimumSize =
      pointerType === "touch"
        ? axis.resizeTargetMinimumSize.coarse
        : axis.resizeTargetMinimumSize.fine;
    const closest = findClosestHitRegion(
      axis.orientation,
      calculateHitRegions({
        axis,
        includeDisabled: false,
        expandHitTargets: false
      }),
      point
    );
    if (!closest) return;
    const { distance, hitRegion } = closest;
    if (
      distance.x <= Math.max(0, (minimumSize - hitRegion.rect.width) / 2) &&
      distance.y <= Math.max(0, (minimumSize - hitRegion.rect.height) / 2)
    ) {
      regions.push(hitRegion);
    }
  });
  return regions;
}

export function useNativeResizeResponder(
  axisIds: readonly string[],
  elementRef: RefObject<NativeLayoutElement | null>,
  handlers?: ViewProps
): Pick<
  ViewProps,
  | "onStartShouldSetResponder"
  | "onStartShouldSetResponderCapture"
  | "onResponderGrant"
  | "onResponderMove"
  | "onResponderRelease"
  | "onResponderTerminate"
  | "onResponderTerminationRequest"
  | "onPointerDown"
  | "onPointerMove"
  | "onPointerLeave"
> {
  // A scope token keeps overlapping native responder streams independent.
  const { current: owner } = useRef({});
  const pointerTypeRef = useRef("touch");
  const lastPoint = useRef<Point | null>(null);
  const lastTap = useRef<{
    axis: RegisteredResizeAxis;
    separatorId: string;
    time: number;
  } | null>(null);

  function resetGesture() {
    lastPoint.current = null;
    abortActivePointerResize(owner);
  }

  useEffect(() => {
    const subscription = AppState.addEventListener("change", (state) => {
      if (state !== "active") {
        lastPoint.current = null;
        lastTap.current = null;
        abortActivePointerResize(owner);
      }
    });
    return () => {
      subscription.remove();
      abortActivePointerResize(owner);
    };
  }, [owner]);

  function isAvailable(event: GestureResponderEvent) {
    const { x, y, pointerType, button } = readPointer(
      event,
      pointerTypeRef.current
    );
    if (
      !elementRef.current ||
      event.isDefaultPrevented?.() ||
      getInteractionState().state === "active" ||
      button > 0
    )
      return [];
    const bounds = getNativeRect(elementRef.current);
    if (
      x < bounds.left ||
      x > bounds.right ||
      y < bounds.top ||
      y > bounds.bottom
    )
      return [];
    return findRegions(axisIds, { x, y }, pointerType);
  }

  function toMovement(event: GestureResponderEvent) {
    const pointer = readPointer(event, pointerTypeRef.current);
    const previous = lastPoint.current ?? pointer;
    const movement = {
      clientX: pointer.x,
      clientY: pointer.y,
      movementX: pointer.x - previous.x,
      movementY: pointer.y - previous.y,
      pointerId: pointer.pointerId,
      pointerType: pointer.pointerType
    };
    lastPoint.current = pointer;
    return movement;
  }

  return {
    onStartShouldSetResponderCapture(event) {
      return (
        isAvailable(event).length > 0 ||
        (handlers?.onStartShouldSetResponderCapture?.(event) ?? false)
      );
    },
    onStartShouldSetResponder(event) {
      return (
        isAvailable(event).length > 0 ||
        (handlers?.onStartShouldSetResponder?.(event) ?? false)
      );
    },
    onResponderGrant(event) {
      handlers?.onResponderGrant?.(event);
      const hitRegions = isAvailable(event);
      if (hitRegions.length === 0) return;
      const { x, y, pointerId, pointerType } = readPointer(
        event,
        pointerTypeRef.current
      );
      recordNativePointerType(pointerType);
      const mounted = getMountedAxes();
      const initialLayoutMap = new Map<RegisteredResizeAxis, Layout>();
      hitRegions.forEach(({ axis }) => {
        const current = mounted.get(axis);
        if (current) initialLayoutMap.set(axis, current.layout);
      });
      lastPoint.current = { x, y };
      updateInteractionState({
        cursorFlags: 0,
        didPointerMove: false,
        hitRegions,
        initialLayoutMap,
        ownerDocument: owner,
        pointerDownAtPoint: { x, y },
        pointerId,
        pointerType,
        previewLayoutMap: new Map(initialLayoutMap),
        previews: [...initialLayoutMap.keys()].flatMap((axis) =>
          axis.resizePreviewMode === "separator"
            ? calculateResizePreviews(axis, hitRegions)
            : []
        ),
        state: "active"
      });
    },
    onResponderMove(event) {
      handlers?.onResponderMove?.(event);
      const current = getInteractionState();
      if (
        current.state !== "active" ||
        current.ownerDocument !== owner ||
        current.pointerId !==
          readPointer(event, pointerTypeRef.current).pointerId
      )
        return;
      const movement = toMovement(event);
      updateActiveHitRegions({
        commit: false,
        event: movement,
        hitRegions: current.hitRegions,
        initialLayoutMap: current.initialLayoutMap,
        mountedAxes: getMountedAxes(),
        pointerDownAtPoint: current.pointerDownAtPoint,
        prevCursorFlags: current.cursorFlags
      });
    },
    onResponderRelease(event) {
      handlers?.onResponderRelease?.(event);
      const current = getInteractionState();
      if (current.state !== "active" || current.ownerDocument !== owner) return;
      const movement = toMovement(event);
      if (movement.pointerId !== current.pointerId) {
        // The last touch can be different if the original finger lifted first.
        resetGesture();
        return;
      }
      lastPoint.current = null;
      completeActivePointerResize(owner, movement);
      if (
        current.didPointerMove ||
        movement.clientX !== current.pointerDownAtPoint.x ||
        movement.clientY !== current.pointerDownAtPoint.y
      ) {
        lastTap.current = null;
        return;
      }
      const region = current.hitRegions.find(({ separator }) => separator);
      if (!region?.separator || region.separator.disableDoubleClick) return;
      const { axis, separator } = region;
      const now = event.nativeEvent.timestamp || Date.now();
      const previous = lastTap.current;
      if (
        previous?.axis === axis &&
        previous.separatorId === separator.id &&
        now - previous.time < 350
      ) {
        lastTap.current = null;
        const item = region.items.find(
          ({ constraintProps }) => constraintProps.defaultSize !== undefined
        );
        if (item && getMountedAxes().has(axis)) {
          getImperativeItemMethods({
            axisId: axis.id,
            isUserInteraction: true,
            itemId: item.id
          }).resize(item.constraintProps.defaultSize!);
        }
      } else {
        lastTap.current = { axis, separatorId: separator.id, time: now };
      }
    },
    onResponderTerminate(event) {
      resetGesture();
      lastTap.current = null;
      handlers?.onResponderTerminate?.(event);
    },
    onResponderTerminationRequest(event) {
      const current = getInteractionState();
      const point = lastPoint.current;
      if (
        current.state === "active" &&
        current.ownerDocument === owner &&
        point
      ) {
        const dx = Math.abs(point.x - current.pointerDownAtPoint.x);
        const dy = Math.abs(point.y - current.pointerDownAtPoint.y);
        // An orthogonal scroll can still take the responder before resizing begins.
        if (
          current.hitRegions.some(({ axis }) =>
            axis.orientation === "horizontal"
              ? dx >= 4 && dx >= dy
              : dy >= 4 && dy >= dx
          )
        )
          return false;
      }
      return handlers?.onResponderTerminationRequest?.(event) ?? true;
    },
    onPointerDown(event) {
      pointerTypeRef.current = event.nativeEvent.pointerType;
      recordNativePointerType(pointerTypeRef.current);
      handlers?.onPointerDown?.(event);
    },
    onPointerMove(event) {
      handlers?.onPointerMove?.(event);
      const { pointerType, pageX: x, pageY: y } = event.nativeEvent;
      pointerTypeRef.current = pointerType;
      recordNativePointerType(pointerType);
      const current = getInteractionState();
      if (
        pointerType === "touch" ||
        current.state === "active" ||
        event.isDefaultPrevented?.()
      )
        return;
      const hitRegions = findRegions(axisIds, { x, y }, pointerType);
      if (hitRegions.length > 0) {
        updateInteractionState({
          cursorFlags: 0,
          hitRegions,
          ownerDocument: owner,
          state: "hover"
        });
      } else if (current.state === "hover" && current.ownerDocument === owner) {
        updateInteractionState({ cursorFlags: 0, state: "inactive" });
      }
    },
    onPointerLeave(event) {
      handlers?.onPointerLeave?.(event);
      const current = getInteractionState();
      if (current.state === "hover" && current.ownerDocument === owner) {
        updateInteractionState({ cursorFlags: 0, state: "inactive" });
      }
    }
  };
}

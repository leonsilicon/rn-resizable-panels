import {
  createElement,
  useImperativeHandle,
  useLayoutEffect,
  useRef
} from "react";

const mounted = new Map();

export function View({ ref, testID, children, ...props }) {
  const layout = useRef();
  const host = useRef({});
  host.current.measure = (callback) => {
    const frame = layout.current;
    if (frame)
      callback(
        frame.x,
        frame.y,
        frame.width,
        frame.height,
        frame.pageX,
        frame.pageY
      );
  };
  host.current.focus = () => {};
  useImperativeHandle(ref, () => host.current, []);
  useLayoutEffect(() => {
    if (!testID) return;
    const view = { props, host: host.current, layout };
    mounted.set(testID, view);
    return () => mounted.delete(testID);
  });
  return createElement("div", { "data-testid": testID }, children);
}

export const Image = View;
export const Pressable = View;
export const ScrollView = View;
export const Text = View;
export const AppState = { addEventListener: () => ({ remove() {} }) };
export const Dimensions = { get: () => ({ width: 900, height: 640 }) };
export const useWindowDimensions = () => Dimensions.get();
export const I18nManager = { isRTL: false };
export const StyleSheet = {
  create: (styles) => styles,
  absoluteFillObject: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0
  },
  flatten(style) {
    return Array.isArray(style)
      ? Object.assign({}, ...style.map(StyleSheet.flatten))
      : style;
  }
};

export function view(id) {
  const result = mounted.get(id);
  if (!result) throw new Error(`No mounted native host with testID "${id}"`);
  return result;
}

export function layout(id, x, y, width, height, origin = { x: 0, y: 0 }) {
  const current = view(id);
  const frame = { x, y, width, height };
  current.layout.current = {
    ...frame,
    pageX: origin.x + x,
    pageY: origin.y + y
  };
  current.props.onLayout({ nativeEvent: { layout: frame } });
}

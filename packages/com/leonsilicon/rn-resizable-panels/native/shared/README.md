# @-/com.leonsilicon.rn-resizable-panels.native.shared

The build applies the shared JSSG targets to the pinned upstream source. Group,
Grid and Workspace keep the upstream axis store, constraint solver, snap
calculations, preview state, and callback batching.

- `useNativeLayoutRef` attaches an actual React Native View ref and collects its
  layout in logical points. Its returned `onLayout` handler must run for each
  native layout event. `getNativeLayout` reads fractional local dimensions.
  `getNativeRect` accounts for current screen geometry through the View's Fabric
  measurement API and uses cached native measurements when needed.
- Each native axis provides a `layoutStrategy` for available space, hit regions
  and individual sizes. `useNativeResizeResponder` binds the resulting axis IDs
  to the parent View's responder events. It commits the last preview if the
  system terminates the responder or the app leaves the foreground.
- Separators expose the native adjustable role and range. Their increment,
  decrement and activation actions use the same resize steps, snapping and
  collapse behavior as the keyboard handler. Hosts that deliver key events can
  use the separator's key handler for arrows, Home, End, Enter, and focus cycling.
- Pointer targets default to the touch size until a native pointer event
  identifies the input. Touch uses the coarse minimum. Mouse and pen use the
  fine minimum.
- Native storage follows the upstream synchronous `getItem` and `setItem`
  contract. The default adapter lasts for the JS runtime. Supply a synchronous
  persistent adapter to restore layouts across app launches.

// Mock react-native-reanimated so that modules importing it — e.g.
// components/toast.tsx, pulled in transitively via util/util.tsx — can be
// loaded in the jest environment, which has no native Worklets runtime.
//
// The library's own `react-native-reanimated/mock` still transitively requires
// the native worklets module and throws at import time, so we provide a small
// self-contained mock covering the surface the app actually uses.
const { jest } = require('@jest/globals');

jest.mock('react-native-reanimated', () => {
  const React = require('react');
  const { View, Text, ScrollView, Image, FlatList } = require('react-native');

  const identity = (v) => v;
  const noop = () => {};

  const sharedValue = (initial) => {
    const sv = {
      value: initial,
      get: () => sv.value,
      set: (v) => { sv.value = typeof v === 'function' ? v(sv.value) : v; },
    };
    return sv;
  };

  const layoutAnimation = {
    delay: () => layoutAnimation,
    duration: () => layoutAnimation,
  };

  const createAnimatedComponent = (Component) =>
    React.forwardRef((props, ref) =>
      React.createElement(Component, { ...props, ref }),
    );

  const Animated = {
    View,
    Text,
    ScrollView,
    Image,
    FlatList,
    createAnimatedComponent,
  };

  return {
    __esModule: true,
    default: Animated,
    ...Animated,
    useSharedValue: sharedValue,
    useDerivedValue: (fn) => ({ value: fn() }),
    useAnimatedStyle: (fn) => fn(),
    useAnimatedRef: () => React.createRef(),
    useAnimatedScrollHandler: () => noop,
    useEvent: () => noop,
    withTiming: identity,
    withSpring: identity,
    withDelay: (_delay, value) => value,
    withSequence: (...values) => values[values.length - 1],
    withRepeat: identity,
    FadeIn: layoutAnimation,
    FadeInDown: layoutAnimation,
    cancelAnimation: noop,
    runOnJS: (fn) => fn,
    runOnUI: (fn) => fn,
    measure: noop,
    scrollTo: noop,
    interpolate: identity,
    interpolateColor: identity,
    makeMutable: sharedValue,
    Extrapolation: { CLAMP: 'clamp', EXTEND: 'extend', IDENTITY: 'identity' },
    Easing: new Proxy({}, { get: () => identity }),
  };
});

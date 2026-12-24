import { View } from "react-native";

/**
 * `react-native-reanimated` for the Arnold screen's and the rest timer's
 * tests: plain values, no animation. A shared value is read and written with
 * `.get()` / `.set()`, as the app does, or through `.value`.
 */
const sharedValue = <T>(initial: T) => {
  let current = initial;

  return {
    get: () => current,
    set: (value: T) => {
      current = value;
    },
    get value() {
      return current;
    },
    set value(value: T) {
      current = value;
    },
  };
};

const transition = { duration: () => transition };

export const createAnimatedComponent = <T>(component: T) => component;

export default { createAnimatedComponent, View };

export const FadeIn = transition;
export const FadeInDown = transition;
export const FadeOut = transition;
export const FadeOutDown = transition;
export const runOnJS = <T>(fn: T) => fn;
export const useAnimatedProps = () => ({});
export const useAnimatedStyle = () => ({});
export const useReducedMotion = () => false;
export const useDerivedValue = <T>(worklet: () => T) => sharedValue(worklet());
export const useSharedValue = sharedValue;
export const withTiming = <T>(value: T) => value;

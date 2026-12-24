import { useMemo } from "react";
import type { ViewStyle } from "react-native";
import { useResolveClassNames } from "uniwind";

/**
 * The Screen background: a vertical gradient from
 * `--color-background-gradient-from` at the top to
 * `--color-background-gradient-to` at the bottom, drawn natively (React
 * Native's `linear-gradient` background image, the same key uniwind's gradient
 * classes write). Each `Stack` layout hands it to `screenOptions` as
 * `contentStyle`, so every Screen it pushes paints its own gradient over the
 * navigation theme's solid `background`, which stays where the gradient can't
 * go: headers, form sheets and the stack's container. The gradient's top is
 * that same `background`, so the two meet without a seam.
 *
 * The colors are read through their classes, not `useCSSVariable`: Tailwind
 * only emits a theme variable some class uses, so naming the classes here is
 * what keeps both tokens in the app's stylesheet.
 */
export const useScreenBackground = (): ViewStyle => {
  const { from, to } = useScreenBackgroundColors();

  return useMemo(
    () => ({
      experimental_backgroundImage: `linear-gradient(to bottom, ${String(from)}, ${String(to)})`,
    }),
    [from, to]
  );
};

/**
 * The Screen background's two colors, its top and its bottom, for something
 * drawn over it that has to end in its color at a given height.
 */
export const useScreenBackgroundColors = () => {
  const { backgroundColor: from } = useResolveClassNames(
    "bg-background-gradient-from"
  );

  const { backgroundColor: to } = useResolveClassNames(
    "bg-background-gradient-to"
  );

  return { from: String(from), to: String(to) };
};

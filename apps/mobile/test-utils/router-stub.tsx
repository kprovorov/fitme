/**
 * Stand-ins for expo-router's stack under Jest: the screen a test renders,
 * with the routes it pushes mounted over it (a pushed route the test names
 * in `<PushedRoutes>`; any other push is only recorded), and a header showing
 * each screen's title, its left and right items (a menu as its own button
 * plus each of its items as a `menuitem`), and its search bar
 * (`stack-screen-stub.tsx`'s). Wire it up in the test's mock:
 *
 *   jest.mock("expo-router", () => {
 *     const stub = jest.requireActual<typeof import("~/test-utils/router-stub")>(
 *       "~/test-utils/router-stub"
 *     );
 *     return {
 *       Stack: { Screen: stub.StackScreenStub },
 *       useLocalSearchParams: () => stub.useStubParams(mockParams.current),
 *       useRouter: () => stub.stubRouter,
 *       …
 *     };
 *   });
 *
 * and call `resetStubRouter()` before each test.
 */
import {
  cloneElement,
  createContext,
  Fragment,
  useContext,
  useEffect,
  useRef,
  useSyncExternalStore,
} from "react";
import type { ComponentType, ReactElement, ReactNode, Ref } from "react";
import { Pressable, Text } from "react-native";
import type { PressableProps } from "react-native";
import type { SearchBarCommands, SearchBarProps } from "react-native-screens";
import { z } from "zod";

import { SearchBar } from "~/test-utils/stack-screen-stub";

type Params = Record<string, string>;

type Href =
  | string
  | { params?: Record<string, string | undefined>; pathname: string };

const hrefSchema = z.union([
  z.string().transform((pathname) => ({ params: {}, pathname })),
  z.object({
    params: z.record(z.string(), z.string().optional()).default({}),
    pathname: z.string(),
  }),
]);

interface PushedRoute {
  key: number;
  params: Params;
  pathname: string;
}

const listeners = new Set<() => void>();
let routes: PushedRoute[] = [];
let nextKey = 0;
let dismissedTo: string | null = null;

const setRoutes = (next: PushedRoute[]) => {
  routes = next;

  for (const listener of listeners) {
    listener();
  }
};

const toRoute = (href: Href): PushedRoute => {
  const { params: inputParams, pathname } = hrefSchema.parse(href);
  nextKey += 1;

  const params: Params = {};

  for (const [name, value] of Object.entries(inputParams)) {
    if (value !== undefined) {
      params[name] = value;
    }
  }

  return { key: nextKey, params, pathname };
};

/**
 * Each pushed route's `usePreventRemove` guard, by route key: while it
 * prevents, `back` and `dismissTo` call its callback instead of popping the
 * route, and the callback's `repeat` pops it.
 */
const removeGuards = new Map<
  number,
  {
    readonly callback?: (options: {
      data: { action: { type: string } };
      repeat: () => void;
    }) => void;
    readonly prevent: boolean;
  }
>();

const popTop = () => setRoutes(routes.slice(0, -1));

/**
 * Dismisses the routes, topmost first: one whose guard prevents it stops the
 * dismissal, and its callback's `repeat` carries on past it.
 */
const dismissPast = (
  remaining: readonly PushedRoute[],
  dismiss: () => void
): void => {
  const index = remaining.findIndex(
    ({ key }) => removeGuards.get(key)?.prevent
  );

  if (index === -1) {
    dismiss();

    return;
  }

  removeGuards.get(remaining[index]?.key ?? -1)?.callback?.({
    data: { action: { type: "POP_TO" } },
    repeat: () => dismissPast(remaining.slice(index + 1), dismiss),
  });
};

/** `useRouter()`'s answer: pushes and pops the routes over the screen. */
export const stubRouter = {
  back: () => {
    const top = routes.at(-1);
    const guard = top ? removeGuards.get(top.key) : undefined;

    if (guard?.prevent) {
      guard.callback?.({
        data: { action: { type: "GO_BACK" } },
        repeat: popTop,
      });

      return;
    }

    popTop();
  },
  dismiss: (count = 1) => setRoutes(routes.slice(0, -count)),
  dismissTo: (href: Href) => {
    dismissPast(routes.toReversed(), () => {
      dismissedTo = hrefSchema.parse(href).pathname;
      setRoutes([]);
    });
  },
  push: (href: Href) => setRoutes([...routes, toRoute(href)]),
  replace: (href: Href) => setRoutes([...routes.slice(0, -1), toRoute(href)]),
};

/** Every route pushed and not popped yet, oldest first. */
export const pushedRoutes = () => routes;

/** The route the last `router.dismissTo` went to, or `null` for none. */
export const dismissedToRoute = () => dismissedTo;

export const resetStubRouter = () => {
  dismissedTo = null;
  removeGuards.clear();
  setRoutes([]);
};

const subscribe = (listener: () => void) => {
  listeners.add(listener);

  return () => {
    listeners.delete(listener);
  };
};

/**
 * `<Link asChild href=…>`: the child it wraps, pressing it pushing that
 * route, as the real one does. A route the test names in `<PushedRoutes>`
 * is then mounted over the screen.
 */
export const LinkStub = ({
  children,
  href,
}: {
  asChild?: boolean;
  children: ReactElement<{ onPress?: () => void }>;
  href: Href;
}) => cloneElement(children, { onPress: () => stubRouter.push(href) });

const RouteParams = createContext<Params | null>(null);

const RouteKey = createContext<number | null>(null);

/**
 * `usePreventRemove` for a pushed route: while `prevent` is true, the stub's
 * `back` (a back button, a swipe) runs `onBeforeRemove` instead of popping it, as
 * the native stack does. On the screen the test rendered it does nothing.
 */
export const usePreventRemoveStub = (
  prevent: boolean,
  onBeforeRemove?: (options: {
    data: { action: { type: string } };
    repeat: () => void;
  }) => void
) => {
  const key = useContext(RouteKey);
  const latest = useRef(onBeforeRemove);

  useEffect(() => {
    latest.current = onBeforeRemove;
  });

  useEffect(() => {
    if (key === null) {
      return;
    }

    removeGuards.set(key, {
      callback: (options) => latest.current?.(options),
      prevent,
    });

    return () => {
      removeGuards.delete(key);
    };
  }, [key, prevent]);

  return () => {
    if (key !== null) {
      removeGuards.delete(key);
    }
  };
};

/** A pushed route's params, or `base` for the screen the test rendered. */
export const useStubParams = (base: Params) => useContext(RouteParams) ?? base;

/** Mounts each pushed route named in `screens` (by pathname) with its params. */
export const PushedRoutes = ({
  screens,
}: {
  screens: Record<string, ComponentType>;
}) => {
  const pushed = useSyncExternalStore(subscribe, pushedRoutes);

  return pushed.map((route) => {
    const Screen = screens[route.pathname];

    return Screen ? (
      <RouteKey.Provider key={route.key} value={route.key}>
        <RouteParams.Provider value={route.params}>
          <Screen />
        </RouteParams.Provider>
      </RouteKey.Provider>
    ) : null;
  });
};

interface HeaderItem {
  accessibilityLabel?: string;
  /** A custom item's element (`type: "custom"`), rendered as it is. */
  element?: ReactElement;
  /** A disabled item is rendered disabled, so pressing it does nothing. */
  disabled?: boolean;
  label?: string;
  /** The label's color, kept on the button for a test to read. */
  labelStyle?: { color?: string };
  /** A menu item: its own button opens the menu, as the native one does. */
  menu?: { items: HeaderItem[] };
  onPress?: () => void;
  /** The item's tint, kept on the button for a test to read. */
  tintColor?: string;
  /** `prominent` for the Screen's one action, kept for a test to read. */
  variant?: "plain" | "done" | "prominent";
}

/**
 * `Pressable` taking the item's colors as props it hands to its host view,
 * where a test reads them (`getByLabelText("Save").props.tintColor`).
 */
// SAFETY: Pressable spreads every prop it doesn't know onto its host View, so these reach the rendered tree untouched.
const ReadablePressable = Pressable as ComponentType<
  PressableProps & { labelColor?: string; tintColor?: string; variant?: string }
>;

const HeaderButton = ({
  item,
  role = "button",
}: {
  item: HeaderItem;
  role?: "button" | "menuitem";
}) => {
  const { onPress: handlePress } = item;

  return (
    <ReadablePressable
      accessibilityLabel={item.accessibilityLabel ?? item.label}
      accessibilityRole={role}
      disabled={item.disabled}
      labelColor={item.labelStyle?.color}
      onPress={handlePress}
      tintColor={item.tintColor}
      variant={item.variant}
    />
  );
};

/**
 * A header menu: its own button, named by its label, and each of its items
 * as a `menuitem` named by its label, as the native menu shows them once
 * it's open. A test presses the item it wants.
 */
const HeaderMenu = ({ item }: { item: HeaderItem }) => (
  <>
    <HeaderButton item={{ ...item, onPress: undefined }} />
    {item.menu?.items.map((entry) => (
      <HeaderButton item={entry} key={entry.label} role="menuitem" />
    ))}
  </>
);

/** A custom item has no label: a screen's header holds one at most. */
const CUSTOM_ITEM_KEY = "custom";

const HeaderItems = ({ items }: { items: HeaderItem[] }) =>
  items.map((item) => {
    if (item.element) {
      return <Fragment key={CUSTOM_ITEM_KEY}>{item.element}</Fragment>;
    }

    return item.menu ? (
      <HeaderMenu item={item} key={item.label} />
    ) : (
      <HeaderButton item={item} key={item.label} />
    );
  });

/**
 * `<Stack.Screen>`: its title as a header, its left and right items as
 * buttons, its `headerLeft` (what Android's native stack draws in place of
 * the items) as given, and its search bar.
 */
export const StackScreenStub = ({
  options,
}: {
  options?: {
    headerLeft?: () => ReactNode;
    headerSearchBarOptions?: SearchBarProps & { ref?: Ref<SearchBarCommands> };
    title?: string;
    unstable_headerLeftItems?: () => HeaderItem[];
    unstable_headerRightItems?: () => HeaderItem[];
  };
}) => (
  <>
    {options?.headerLeft?.()}
    <HeaderItems items={options?.unstable_headerLeftItems?.() ?? []} />
    {options?.title ? (
      <Text accessibilityRole="header">{options.title}</Text>
    ) : null}
    <HeaderItems items={options?.unstable_headerRightItems?.() ?? []} />
    {options?.headerSearchBarOptions ? (
      <SearchBar options={options.headerSearchBarOptions} />
    ) : null}
  </>
);

/**
 * The real expo-router `Stack` for a test on the real router, whose screens'
 * native headers are drawn as plain views (`StackScreenStub`). A layout's own
 * `Stack.Screen` children only carry native options (a sheet's detents),
 * which nothing draws under Jest, so they're left out.
 */
export const stackWithStubHeaders = <Props extends { children?: ReactNode }>(
  RealStack: ComponentType<Props>
) => {
  const TestStack = (props: Props) => <RealStack {...props}>{null}</RealStack>;

  TestStack.Screen = StackScreenStub;

  return TestStack;
};

/**
 * The capture build's runtime (ADR 0031): what `~/lib/capture` is in a bundle
 * made with `FITME_CAPTURE=1` (`metro/capture.mjs`). The root layout imports
 * it first, so as it loads, before any other module of the app reads them,
 * it
 *
 * - empties the device's storage: every MMKV key (the Exercise caches, the
 *   saved Arnold Conversation, the model list) and everything in the
 *   documents and caches directories (the Conversation's photos), each name
 *   reported to the fixture server, never a value;
 * - lets the app talk to the fixture server alone: a request anywhere else
 *   is refused and reported, so the runner fails the capture.
 *
 * Then `CaptureGate` reads the Scene's startup record from the server and,
 * before anything under it renders, starts the clock at the Scene's instant
 * (and arms its hold, if it has one),
 * signs the made-up User in (the fake Clerk User), sets their Subscription
 * (the fake RevenueCat customer), empties the image caches and reports the
 * language and region it launched in. Once the app's
 * navigator is up, it opens the Scene's route. A startup that fails shows its
 * reason and reports it.
 */
import { Directory, Paths } from "expo-file-system";
import { Image } from "expo-image";
import { getCalendars, getLocales } from "expo-localization";
import { router, useRootNavigationState } from "expo-router";
import type { Href } from "expo-router";
import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { Text, View } from "react-native";
import { z } from "zod";

import { i18n } from "~/lib/i18n";
import { storage } from "~/lib/mmkv";
import { fakeClerk } from "~/test-utils/fake-clerk";
import { fakeRevenueCat } from "~/test-utils/fake-revenuecat";

import {
  CAPTURE_ORIGIN,
  CAPTURE_PATHS,
  captureStartupSchema,
} from "../contract";
import type { CaptureStartup } from "../contract";
import { startClockAt } from "./clock";
import { armClockHold, noteAnswered } from "./clock-hold";
import { realFetch, report, reportQuietly } from "./report";
import { setCaptureStartup } from "./startup";

/*
 * The device's storage, emptied as this module loads.
 */

/**
 * MMKV's own directory in the documents directory, which it already has open
 * (`~/lib/mmkv`): `clearAll` empties it, while deleting its files under it
 * would leave it writing to files that are gone.
 */
const MMKV_DIRECTORY = "mmkv";

/** Every entry of a directory but MMKV's, by name, after deleting them. */
const emptyDirectory = (directory: Directory): string[] => {
  if (!directory.exists) {
    return [];
  }

  return directory.list().flatMap((entry) => {
    if (entry.name === MMKV_DIRECTORY) {
      return [];
    }

    entry.delete();

    return [entry.name];
  });
};

const storageKeys = storage.getAllKeys();

storage.clearAll();

const documents = [
  ...emptyDirectory(new Directory(Paths.document)),
  ...emptyDirectory(new Directory(Paths.cache)),
];

/*
 * The network guard: only the fixture server.
 */

/** A request's URL, whatever `fetch` was handed. */
const requestUrlSchema = z.union([
  z.string(),
  z.instanceof(URL).transform((url) => url.href),
  z.object({ url: z.string() }).transform((request) => request.url),
]);

/** Where a request goes, without its query, which can carry what was typed. */
const destination = (url: string) => {
  try {
    const { origin, pathname } = new URL(url);

    return { origin, shown: `${origin}${pathname}` };
  } catch {
    return { origin: "", shown: "an unreadable URL" };
  }
};

/** Refuses a request off this machine, reporting where it was going. */
const refuseOffMachine = (url: string) => {
  const { origin, shown } = destination(url);

  if (origin === CAPTURE_ORIGIN) {
    return;
  }

  console.error(`capture: refused a request to ${shown}`);
  void reportQuietly({ kind: "blocked", url: shown });

  throw new TypeError(`The capture build only reaches ${CAPTURE_ORIGIN}`);
};

/** A request's method, whatever `fetch` was handed: `GET` unless it says. */
const requestMethodSchema = z
  .object({ method: z.string() })
  .transform(({ method }) => method)
  .catch("GET");

globalThis.fetch = (async (input, init) => {
  const url = requestUrlSchema.parse(input);
  refuseOffMachine(url);

  const response = await realFetch(input, init);

  // A Scene's clock may hold still once one of these is answered.
  noteAnswered({
    method: init?.method ?? requestMethodSchema.parse(input),
    ok: response.ok,
    url,
  });

  return response;
}) satisfies typeof fetch;

/** `XMLHttpRequest`, refusing to open a request off this machine. */
class GuardedXMLHttpRequest extends XMLHttpRequest {
  override open(
    method: string,
    url: string | URL,
    async = true,
    username?: string | null,
    password?: string | null
  ) {
    refuseOffMachine(requestUrlSchema.parse(url));
    super.open(method, url, async, username, password);
  }
}

globalThis.XMLHttpRequest = GuardedXMLHttpRequest;

/*
 * The startup record.
 */

const readStartup = async (): Promise<CaptureStartup> => {
  const response = await realFetch(`${CAPTURE_ORIGIN}${CAPTURE_PATHS.startup}`);

  if (!response.ok) {
    throw new Error(`No Scene to start (${response.status})`);
  }

  return captureStartupSchema.parse(await response.json());
};

/** Starts the Scene: its clock, User, Subscription and empty image caches. */
const startScene = async (scene: CaptureStartup) => {
  startClockAt(Date.parse(scene.now));
  armClockHold(scene.clockHold);

  fakeClerk.setUser({
    createdAt: new Date(scene.user.createdAt),
    emailAddresses: [scene.user.email],
    firstName: scene.user.firstName,
    imageUrl: scene.user.imageUrl,
    lastName: scene.user.lastName,
  });

  if (scene.pro === "free") {
    fakeRevenueCat.setFree();
  } else {
    fakeRevenueCat.setPro(scene.pro);
  }

  await Promise.all([Image.clearDiskCache(), Image.clearMemoryCache()]);
  await report({
    documents,
    kind: "cleared",
    launch: scene.launch,
    storageKeys,
  });

  // The language and region iOS launched the app in, and the App language
  // it resolved, for the runner to check against the capture's.
  const [locale] = getLocales();
  const [calendar] = getCalendars();

  await report({
    appLanguage: i18n.language,
    kind: "locale",
    languageTag: locale?.languageTag ?? "",
    launch: scene.launch,
    regionCode: locale?.regionCode ?? null,
    uses24hourClock: calendar?.uses24hourClock ?? null,
  });

  setCaptureStartup(scene);
};

type GateState =
  | { readonly kind: "failed"; readonly message: string }
  | { readonly kind: "ready"; readonly route: string }
  | { readonly kind: "starting" };

/** Opens the Scene's route once the app's navigator is up. */
const useSceneRoute = (route: string | null) => {
  const navigatorKey = useRootNavigationState()?.key;
  const opened = useRef(false);

  useEffect(() => {
    if (opened.current || !navigatorKey || route === null) {
      return;
    }

    opened.current = true;

    if (route !== "/") {
      // SAFETY: the fixture's schema only checks that the route starts with a
      // slash, but a Scene names one of the app's own routes; a wrong one
      // shows the not-found screen, which fails the capture.
      router.push(route as Href);
    }
  }, [navigatorKey, route]);
};

/**
 * Renders nothing until the Scene has started, then the app, opening the
 * Scene's route. A startup that fails shows why, for the capture to fail on.
 */
export const CaptureGate = ({ children }: { readonly children: ReactNode }) => {
  const [state, setState] = useState<GateState>({ kind: "starting" });

  useEffect(() => {
    const start = async () => {
      try {
        const scene = await readStartup();
        await startScene(scene);
        setState({ kind: "ready", route: scene.route });
      } catch (error) {
        const message =
          error instanceof Error ? error.message : "The Scene didn't start";

        void reportQuietly({ kind: "failure", message });
        setState({ kind: "failed", message });
      }
    };

    void start();
  }, []);

  useSceneRoute(state.kind === "ready" ? state.route : null);

  if (state.kind === "failed") {
    return (
      <View className="bg-background p-md flex-1 items-center justify-center">
        <Text className="text-destructive text-body" testID="capture-failure">
          {state.message}
        </Text>
      </View>
    );
  }

  return state.kind === "ready" ? children : null;
};

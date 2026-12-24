/**
 * The Workout tab Scene on the real Workout tab, over the Scene's own rows
 * and its real content in the fake Public API: every element its expectation
 * names shows, read as VoiceOver reads it, in English and Ukrainian. So a
 * change to what the tab says can't leave the Scene waiting for the old words.
 */
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  jest,
} from "@jest/globals";
import { QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react-native";
import type { ReactNode } from "react";

import HomeScreen from "~/app/(tabs)/(home)/index";
import { startClockAt } from "~/capture/app/clock";
import { scene } from "~/capture/server/scenes/workout-tab";
import { storage } from "~/lib/mmkv";
import { setDeviceLanguages } from "~/test-utils/device-locales";
import { serveExercises } from "~/test-utils/fake-exercises";
import { backend, FAKE_PUBLIC_API_URL } from "~/test-utils/fake-public-api";
import { InAppLanguage } from "~/test-utils/in-app-language";
import { loadMarketingContent } from "~/test-utils/marketing-content";
import { createTestQueryClient, settle } from "~/test-utils/query-client";
import {
  planExercises,
  planSlugsOf,
  planSnapshot,
} from "~/test-utils/workout-tab-content";

jest.mock("react-native-purchases-ui", () => ({
  __esModule: true,
  default: { presentPaywall: () => Promise.resolve() },
}));

jest.mock("expo-router", () => ({
  Link: ({ children }: { children: ReactNode }) => children,
  Stack: { Screen: () => null },
  useNavigation: () => ({}),
  useRouter: () => ({ navigate: jest.fn(), push: jest.fn() }),
}));

jest.mock("@clerk/expo", () => ({
  useUser: () => ({ isLoaded: true, user: { id: "user-1" } }),
}));

jest.mock("react-native-purchases", () => ({
  __esModule: true,
  default: { invalidateCustomerInfoCache: () => Promise.resolve() },
}));

// The real Clerk SDK opens a MessagePort at import that keeps Jest alive.
jest.mock("~/lib/clerk", () => ({
  getCurrentUserId: jest.requireActual<
    typeof import("~/test-utils/signed-in-user")
  >("~/test-utils/signed-in-user").getCurrentUserId,
}));

jest.mock("~/hooks/revenueCat", () => ({
  useIsProQuery: () => ({ data: true }),
}));

jest.mock("~/components/exercises/exercise-image", () => () => null);

jest.mock("~/components/symbol-image", () => ({ SymbolImage: () => null }));

jest.mock("~/components/ui/button", () =>
  jest.requireActual("~/test-utils/button-stub")
);

const content = loadMarketingContent(["workout-tab"]);

beforeEach(() => {
  // As the fixture server does before a Scene: nothing of the last one.
  backend.reset();
  storage.clearAll();
});

afterEach(() => {
  // The Scene's clock was the test's: the next test's starts afresh.
  startClockAt(Date.now());
});

describe.each(["en", "uk"] as const)(
  "the Workout tab Scene in %s",
  (appLanguage) => {
    it("shows every element the Scene expects", async () => {
      const { content: loaded, folder } = content.of(
        "workout-tab",
        appLanguage
      );

      const slugs = planSlugsOf(loaded);
      const snapshot = planSnapshot(slugs);
      setDeviceLanguages([folder]);

      const { expect: expectation, startup } = scene.prepare({
        backend,
        capture: { appLanguage, folder },
        content: () => loaded,
        library: () => snapshot,
        origin: FAKE_PUBLIC_API_URL,
        serveConversation: () => {
          throw new Error("The Workout tab Scene replays no Conversation");
        },
        serveExercises,
        serveLibrary: () => {
          serveExercises(planExercises(slugs));
        },
      });

      startClockAt(Date.parse(startup.now));
      const queryClient = createTestQueryClient();
      await render(
        <QueryClientProvider client={queryClient}>
          <InAppLanguage>
            <HomeScreen />
          </InAppLanguage>
        </QueryClientProvider>
      );
      await settle(queryClient);

      expect(expectation?.visible).toHaveLength(7);

      for (const { id, label = "" } of expectation?.visible ?? []) {
        expect({
          id,
          shown:
            screen.queryAllByLabelText(label).length +
              screen.queryAllByText(label).length >
            0,
        }).toEqual({ id, shown: true });
      }
    });
  }
);

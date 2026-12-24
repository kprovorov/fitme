/**
 * Units for a User without a Profile (FIT-1309): with nothing to switch yet,
 * Profile's Units row and the Units screen lead to Edit Profile, where saving
 * creates the Profile. Mounts the real Profile and Units screens on the real
 * expo-router over the fake Public API, Clerk User and RevenueCat customer,
 * with Edit Profile as a stand-in route (it isn't changed here) and the
 * SwiftUI-backed primitives swapped for plain stand-ins.
 */
import { beforeEach, describe, expect, it, jest } from "@jest/globals";
import { QueryClientProvider } from "@tanstack/react-query";
import type { QueryClient } from "@tanstack/react-query";
import { act, fireEvent, screen } from "@testing-library/react-native";
import { router, usePathname } from "expo-router";
import type { Href } from "expo-router";
import { useCallback, useEffect } from "react";
import { Pressable, Text } from "react-native";

import MeasurementSystemScreen from "~/app/measurement-system";
import ProfileScreen from "~/app/profile";
import { fakeClerk } from "~/test-utils/fake-clerk";
import {
  backend,
  FAKE_USER_ID,
  fakePublicApi,
} from "~/test-utils/fake-public-api";
import { InAppLanguage } from "~/test-utils/in-app-language";
import { createTestQueryClient, settle } from "~/test-utils/query-client";
import { renderRouter } from "~/test-utils/render-router";

// The real router; only a screen's native header is drawn as plain buttons.
jest.mock("expo-router", () => {
  const actual =
    jest.requireActual<typeof import("expo-router")>("expo-router");

  const { StackScreenStub } = jest.requireActual<
    typeof import("~/test-utils/router-stub")
  >("~/test-utils/router-stub");

  return { ...actual, Stack: { Screen: StackScreenStub } };
});

// There is no app manifest under Jest to read the scheme from.
jest.mock("expo-linking", () => ({
  ...jest.requireActual<typeof import("expo-linking")>("expo-linking"),
  createURL: (path: string) => `fitme://${path}`,
}));

jest.mock(
  "@clerk/expo",
  () =>
    jest.requireActual<typeof import("~/test-utils/fake-clerk")>(
      "~/test-utils/fake-clerk"
    ).clerkModule
);

jest.mock(
  "react-native-purchases",
  () =>
    jest.requireActual<typeof import("~/test-utils/fake-revenuecat")>(
      "~/test-utils/fake-revenuecat"
    ).purchasesModule
);

jest.mock("react-native-purchases-ui", () => ({
  __esModule: true,
  default: { presentPaywall: jest.fn() },
}));

jest.mock("expo-application", () => ({
  nativeApplicationVersion: "1.4.0",
  nativeBuildVersion: "212",
}));

jest.mock("@sentry/react-native", () => ({
  captureException: jest.fn(),
  setUser: jest.fn(),
}));

jest.mock("~/components/ui/button", () =>
  jest.requireActual("~/test-utils/button-stub")
);

// Top-level (and `mock`-prefixed, so the factory may use it) because the
// React Compiler rewrites components declared inside a `jest.mock` factory.
const MockOption = ({
  label,
  onValueChange,
  value,
}: {
  label: string;
  onValueChange: (value: string) => void;
  value: string;
}) => {
  const handlePress = useCallback(
    () => onValueChange(value),
    [onValueChange, value]
  );

  return (
    <Pressable onPress={handlePress} testID={`option-${value}`}>
      <Text>{label}</Text>
    </Pressable>
  );
};

// The native picker can't mount under Jest: a stand-in showing its value.
jest.mock("~/components/ui/radio-group", () => {
  const { Text: MockText, View: MockView } =
    jest.requireActual<typeof import("react-native")>("react-native");

  return {
    RadioGroup: ({
      onValueChange,
      options,
      value,
    }: {
      onValueChange: (value: string) => void;
      options: { label: string; value: string }[];
      value: string;
    }) => (
      <MockView testID="picker">
        <MockText testID="picker-value">{value}</MockText>
        {options.map((option) => (
          <MockOption
            key={option.value}
            label={option.label}
            onValueChange={onValueChange}
            value={option.value}
          />
        ))}
      </MockView>
    ),
  };
});

jest.mock("~/components/ui/alert-dialog", () => ({
  AlertDialog: () => null,
}));

const PROFILE_GET = "GET /v1/profile";

const UNITS = "Units";

const LOAD_ERROR =
  "Couldn't load your measurement system. Please check your connection and try again.";

// Each test mounts whole screens and steps through several requests.
jest.setTimeout(30_000);

let queryClient: QueryClient;
let pathname: string;

const EditProfileStub = () => <Text>Edit Profile screen</Text>;

const Layout = () => {
  const shown = usePathname();

  useEffect(() => {
    pathname = shown;
  }, [shown]);

  const { Stack } =
    jest.requireActual<typeof import("expo-router")>("expo-router");

  return (
    <QueryClientProvider client={queryClient}>
      <InAppLanguage>
        <Stack screenOptions={{ headerShown: false }} />
      </InAppLanguage>
    </QueryClientProvider>
  );
};

const go = async (navigate: () => void) => {
  await act(async () => {
    navigate();
    await Promise.resolve();
  });
  await settle(queryClient);
};

/** Opens the app on `path`, then pushes the others over it. */
const open = async (path: string, ...pushed: Href[]) => {
  queryClient = createTestQueryClient();
  await renderRouter(
    {
      _layout: Layout,
      "edit-profile": EditProfileStub,
      index: () => <Text>Home</Text>,
      "measurement-system": MeasurementSystemScreen,
      profile: ProfileScreen,
    },
    path
  );
  await settle(queryClient);

  for (const next of pushed) {
    // oxlint-disable-next-line no-await-in-loop -- Each is pushed over the last.
    await go(() => router.push(next));
  }
};

const tapUnits = async () => {
  await fireEvent.press(screen.getByLabelText(UNITS));
  await settle(queryClient);
};

const back = () => go(() => router.back());

/** Every write sent: no switch is ever attempted without a Profile. */
const writes = () =>
  fakePublicApi.requests.filter(({ route }) => !route.startsWith("GET "));

describe("Units without a Profile", () => {
  beforeEach(() => {
    backend.reset();
    fakeClerk.setUser({
      emailAddresses: ["kirill@example.com"],
      firstName: "Kirill",
    });
  });

  it("opens Edit Profile from Profile, and going back returns to Profile", async () => {
    await open("/profile");

    await tapUnits();

    expect(pathname).toBe("/edit-profile");
    expect(screen.getByText("Edit Profile screen")).toBeTruthy();

    await back();

    expect(pathname).toBe("/profile");
    expect(screen.getByLabelText(UNITS)).toBeTruthy();
    expect(writes()).toEqual([]);
  });

  it("replaces the Units screen with Edit Profile when it's reached another way", async () => {
    await open("/profile", "/measurement-system");

    expect(pathname).toBe("/edit-profile");
    expect(screen.queryByTestId("picker")).toBeNull();

    // Replaced, not pushed over: back never lands on Units again.
    await back();

    expect(pathname).toBe("/profile");
    expect(writes()).toEqual([]);
  });

  it("leads to Edit Profile from a link straight to Units", async () => {
    await open("/measurement-system");

    expect(pathname).toBe("/edit-profile");
    expect(screen.queryByTestId("picker")).toBeNull();
    expect(writes()).toEqual([]);
  });

  it("still leads to Edit Profile when a refresh fails after the read said there's no Profile", async () => {
    await open("/profile");
    fakePublicApi.failNext(PROFILE_GET, { status: 500 });

    await go(() => router.push("/measurement-system"));
    await act(async () => {
      await queryClient.refetchQueries({ queryKey: ["profile"] });
    });
    await settle(queryClient);

    expect(pathname).toBe("/edit-profile");
    expect(screen.queryByTestId("picker")).toBeNull();
  });
});

describe("Units with a Profile made elsewhere", () => {
  beforeEach(() => {
    backend.reset();
    fakeClerk.setUser({
      emailAddresses: ["kirill@example.com"],
      firstName: "Kirill",
    });
  });

  it('waits for the newer read rather than leaving on a stale "no Profile"', async () => {
    await open("/profile");
    // Made on another device after this one read there was none.
    backend.seedProfile(FAKE_USER_ID, { measurement_system: "us" });

    await go(() => router.push("/measurement-system"));

    expect(pathname).toBe("/measurement-system");
    expect(screen.getByTestId("picker-value")).toHaveTextContent("us");
  });
});

describe("Units with a Profile", () => {
  beforeEach(() => {
    backend.reset();
    backend.seedProfile(FAKE_USER_ID, { measurement_system: "metric" });
    fakeClerk.setUser({
      emailAddresses: ["kirill@example.com"],
      firstName: "Kirill",
    });
  });

  it("opens the Units screen as before", async () => {
    await open("/profile");

    await tapUnits();

    expect(pathname).toBe("/measurement-system");
    expect(screen.getByTestId("picker-value")).toHaveTextContent("metric");

    await back();

    expect(pathname).toBe("/profile");
  });
});

describe("Units while the Profile isn't read yet", () => {
  beforeEach(() => {
    backend.reset();
    fakeClerk.setUser({
      emailAddresses: ["kirill@example.com"],
      firstName: "Kirill",
    });
  });

  it("opens the Units screen while loading, and Edit Profile once the read says there's none", async () => {
    const resume = fakePublicApi.pause(PROFILE_GET);
    queryClient = createTestQueryClient();
    await renderRouter(
      {
        _layout: Layout,
        "edit-profile": EditProfileStub,
        index: () => <Text>Home</Text>,
        "measurement-system": MeasurementSystemScreen,
        profile: ProfileScreen,
      },
      "/profile"
    );

    await act(async () => {
      await fireEvent.press(screen.getByLabelText(UNITS));
    });

    expect(pathname).toBe("/measurement-system");
    expect(screen.getByTestId("measurement-system-loading")).toBeTruthy();

    await act(async () => {
      resume();
      await Promise.resolve();
    });
    await settle(queryClient);

    expect(pathname).toBe("/edit-profile");

    await back();

    expect(pathname).toBe("/profile");
  });

  it("shows the load error, never Edit Profile, when the read fails", async () => {
    fakePublicApi.failNext(PROFILE_GET, { status: 500 });
    fakePublicApi.failNext(PROFILE_GET, { status: 500 });
    await open("/profile");

    await tapUnits();

    expect(pathname).toBe("/measurement-system");
    expect(screen.getByText(LOAD_ERROR)).toBeTruthy();

    // Try Again, and the read says there's no Profile.
    await fireEvent.press(screen.getByText("Try Again"));
    await settle(queryClient);

    expect(pathname).toBe("/edit-profile");
  });

  it("gives the wait, never Edit Profile, when the read is rate limited", async () => {
    fakePublicApi.failNext(PROFILE_GET, { retryAfterSeconds: 30, status: 429 });
    fakePublicApi.failNext(PROFILE_GET, { retryAfterSeconds: 30, status: 429 });
    await open("/profile");

    await tapUnits();

    expect(pathname).toBe("/measurement-system");
    expect(
      screen.getByText("Too many requests: please try again in 30 s.")
    ).toBeTruthy();
  });
});

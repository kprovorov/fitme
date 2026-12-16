import { afterEach, describe, expect, it, jest } from "@jest/globals";
import { act, render, screen } from "@testing-library/react-native";
import { AppState } from "react-native";
import type { AppStateStatus } from "react-native";

import ExerciseVideo, {
  EXERCISE_VIDEO,
  EXERCISE_VIDEO_PLACEHOLDER,
} from "~/components/exercises/exercise-video";

type Listener = (payload: { status: string }) => void;

/** A stand-in player: its status, and the listeners `useEvent` adds. */
const mockFakePlayer = () => {
  const listeners = new Set<{ event: string; listener: Listener }>();

  return {
    addListener: (event: string, listener: Listener) => {
      const entry = { event, listener };
      listeners.add(entry);

      return { remove: () => listeners.delete(entry) };
    },
    emitStatus: (status: string) => {
      for (const { event, listener } of listeners) {
        if (event === "statusChange") {
          listener({ status });
        }
      }
    },
    play: jest.fn(),
    status: "loading",
  };
};

let mockPlayer = mockFakePlayer();

jest.mock("expo-video", () => {
  const { View } =
    jest.requireActual<typeof import("react-native")>("react-native");

  // Like the real hook, each player is set up once, not on every render
  const setUp = new WeakSet<ReturnType<typeof mockFakePlayer>>();

  return {
    useVideoPlayer: (
      _url: string,
      setup: (videoPlayer: ReturnType<typeof mockFakePlayer>) => void
    ) => {
      if (!setUp.has(mockPlayer)) {
        setUp.add(mockPlayer);
        setup(mockPlayer);
      }

      return mockPlayer;
    },
    VideoView: View,
  };
});

const URL = "https://example.supabase.co/storage/v1/object/public/a.mp4";

type AppStateListener = (state: AppStateStatus) => void;

/** jest-expo's own `currentState`, put back after each test. */
const realCurrentState = Object.getOwnPropertyDescriptor(
  AppState,
  "currentState"
);

const setCurrentState = (state: AppStateStatus) => {
  Object.defineProperty(AppState, "currentState", {
    configurable: true,
    value: state,
  });
};

/** Stands in the app's state: `move` takes it to another one. */
const fakeAppState = (initial: AppStateStatus) => {
  const listeners = new Set<AppStateListener>();

  setCurrentState(initial);
  jest
    .spyOn(AppState, "addEventListener")
    .mockImplementation((_event, listener: AppStateListener) => {
      listeners.add(listener);

      return { remove: () => listeners.delete(listener) };
    });

  return {
    move: (state: AppStateStatus) => {
      setCurrentState(state);

      for (const listener of listeners) {
        listener(state);
      }
    },
  };
};

afterEach(() => {
  jest.restoreAllMocks();

  if (realCurrentState) {
    Object.defineProperty(AppState, "currentState", realCurrentState);
  }
});

describe("ExerciseVideo", () => {
  it("plays the clip", async () => {
    mockPlayer = mockFakePlayer();
    await render(<ExerciseVideo url={URL} />);

    expect(screen.getByTestId(EXERCISE_VIDEO)).toBeTruthy();
    expect(mockPlayer.play).toHaveBeenCalled();
    expect(
      screen.queryByTestId(EXERCISE_VIDEO_PLACEHOLDER, {
        includeHiddenElements: true,
      })
    ).toBeNull();
  });

  it("shows the dark placeholder, never the player, once the clip fails to load", async () => {
    mockPlayer = mockFakePlayer();
    await render(<ExerciseVideo url={URL} />);

    await act(() => {
      mockPlayer.emitStatus("error");
    });

    expect(screen.queryByTestId(EXERCISE_VIDEO)).toBeNull();
    expect(
      screen.getByTestId(EXERCISE_VIDEO_PLACEHOLDER, {
        includeHiddenElements: true,
      })
    ).toBeTruthy();
  });

  it("shows the placeholder for a player that already failed", async () => {
    mockPlayer = { ...mockFakePlayer(), status: "error" };
    await render(<ExerciseVideo url={URL} />);

    expect(screen.queryByTestId(EXERCISE_VIDEO)).toBeNull();
    expect(
      screen.getByTestId(EXERCISE_VIDEO_PLACEHOLDER, {
        includeHiddenElements: true,
      })
    ).toBeTruthy();
  });

  it("plays the clip again once the app comes back from the background", async () => {
    const appState = fakeAppState("active");
    mockPlayer = mockFakePlayer();
    await render(<ExerciseVideo url={URL} />);
    mockPlayer.play.mockClear();

    await act(() => {
      appState.move("background");
    });
    expect(mockPlayer.play).not.toHaveBeenCalled();

    await act(() => {
      appState.move("active");
    });
    expect(mockPlayer.play).toHaveBeenCalledTimes(1);
  });

  it("plays a clip the player reloaded once it is ready, while the app is active", async () => {
    fakeAppState("active");
    mockPlayer = mockFakePlayer();
    await render(<ExerciseVideo url={URL} />);
    mockPlayer.play.mockClear();

    await act(() => {
      mockPlayer.emitStatus("loading");
    });
    expect(mockPlayer.play).not.toHaveBeenCalled();

    await act(() => {
      mockPlayer.emitStatus("readyToPlay");
    });
    expect(mockPlayer.play).toHaveBeenCalledTimes(1);
  });

  it("leaves a clip that is ready alone while the app is in the background", async () => {
    fakeAppState("background");
    mockPlayer = mockFakePlayer();
    await render(<ExerciseVideo url={URL} />);
    mockPlayer.play.mockClear();

    await act(() => {
      mockPlayer.emitStatus("readyToPlay");
    });
    expect(mockPlayer.play).not.toHaveBeenCalled();
  });

  it("stops listening to the app once the clip goes away", async () => {
    const appState = fakeAppState("active");
    mockPlayer = mockFakePlayer();
    const { unmount } = await render(<ExerciseVideo url={URL} />);
    mockPlayer.play.mockClear();

    await unmount();
    appState.move("active");

    expect(mockPlayer.play).not.toHaveBeenCalled();
  });
});

/**
 * The tab bar in the App language: the real tab layout, with the native tabs
 * as plain views (their labels as text) and Clerk signed in, under the
 * root layout's language sync. The device language comes from the mocked
 * `expo-localization` (`test-utils/device-locales.ts`).
 */
import { describe, expect, it, jest } from "@jest/globals";
import { act, render, screen, within } from "@testing-library/react-native";

import TabLayout from "~/app/(tabs)/_layout";
import { useAppLanguageSync } from "~/lib/i18n";
import { setDeviceLanguages } from "~/test-utils/device-locales";

jest.mock("@clerk/expo", () => ({
  useAuth: () => ({ isLoaded: true, isSignedIn: true }),
}));

jest.mock("expo-router", () => ({
  Redirect: () => null,
}));

// The sheet it opens as onboarding closes has its own tests, on the real
// router (`onboarding-paywall.test.tsx`).
jest.mock("~/hooks/profile-saved", () => ({
  useProfileSavedSheet: () => undefined,
}));

jest.mock("expo-router/native-tabs", () =>
  jest.requireActual("~/test-utils/native-tabs-stub")
);

function App() {
  useAppLanguageSync();

  return <TabLayout />;
}

const TAB = /^tab:/u;
const SYMBOL = /^sf:/u;
const ANY_TEXT = /./u;

/** Each tab in order: its route, its symbol (one for both states) and label. */
const shownTabs = () =>
  screen.getAllByTestId(TAB).map((tab) => ({
    label: within(tab).getByText(ANY_TEXT).props.children,
    route: tab.props.testID.replace(TAB, ""),
    symbol: within(tab).getByTestId(SYMBOL).props.testID.replace(SYMBOL, ""),
  }));

describe("tab bar", () => {
  it("has Figma's four tabs, in order, each with its one symbol", async () => {
    await render(<App />);

    expect(shownTabs()).toEqual([
      { label: "Workout", route: "(home)", symbol: "dumbbell.fill" },
      { label: "History", route: "history", symbol: "book.pages" },
      { label: "Arnold AI", route: "arnold", symbol: "sparkles.2" },
      { label: "Library", route: "library", symbol: "book" },
    ]);
  });

  it("has no Profile tab: Profile is the first tab's header button", async () => {
    await render(<App />);

    expect(screen.queryByText("Profile")).toBeNull();
  });

  it("is in Ukrainian on a Ukrainian device", async () => {
    setDeviceLanguages(["uk-UA"]);
    await render(<App />);

    expect(shownTabs().map(({ label }) => label)).toEqual([
      "Тренування",
      "Історія",
      "Arnold AI",
      "Бібліотека",
    ]);
  });

  it.each([
    ["es-ES", ["Entreno", "Historial", "Arnold AI", "Biblioteca"]],
    ["ca-ES", ["Entrena", "Historial", "Arnold AI", "Biblioteca"]],
    ["fr-FR", ["Entraînement", "Historique", "Arnold IA", "Bibliothèque"]],
    ["de-DE", ["Training", "Verlauf", "Arnold AI", "Bibliothek"]],
    ["it-IT", ["Allenamento", "Cronologia", "Arnold IA", "Libreria"]],
    ["pl-PL", ["Trening", "Historia", "Arnold AI", "Biblioteka"]],
    ["pt-BR", ["Treino", "Histórico", "Arnold AI", "Biblioteca"]],
    ["pt-PT", ["Treino", "Histórico", "Arnold AI", "Biblioteca"]],
    ["zh-Hans-CN", ["训练", "历史", "Arnold AI", "动作库"]],
    ["zh-Hant-TW", ["訓練", "紀錄", "Arnold AI", "動作庫"]],
    ["ja-JP", ["ワークアウト", "履歴", "Arnold AI", "ライブラリ"]],
    ["ko-KR", ["운동", "기록", "Arnold AI", "라이브러리"]],
    ["nl-NL", ["Training", "Geschiedenis", "Arnold AI", "Bibliotheek"]],
  ])("is localized on a %s device", async (language, labels) => {
    setDeviceLanguages([language]);
    await render(<App />);

    expect(shownTabs().map(({ label }) => label)).toEqual(labels);
  });

  it("switches between Chinese scripts while open", async () => {
    setDeviceLanguages(["zh-CN"]);
    await render(<App />);
    expect(screen.getByText("训练")).toBeTruthy();

    await act(() => setDeviceLanguages(["zh-HK"]));
    expect(screen.getByText("訓練")).toBeTruthy();
    expect(screen.queryByText("训练")).toBeNull();

    await act(() => setDeviceLanguages(["zh-Hans-TW"]));
    expect(screen.getByText("训练")).toBeTruthy();
  });

  it("switches between Spanish and Catalan while open", async () => {
    setDeviceLanguages(["es-ES"]);
    await render(<App />);
    expect(screen.getByText("Entreno")).toBeTruthy();

    await act(() => setDeviceLanguages(["ca-ES"]));
    expect(screen.getByText("Entrena")).toBeTruthy();
    expect(screen.queryByText("Entreno")).toBeNull();

    await act(() => setDeviceLanguages(["es-MX"]));
    expect(screen.getByText("Entreno")).toBeTruthy();
    expect(screen.queryByText("Entrena")).toBeNull();
  });

  it("is in English on a device in a language the app doesn't speak", async () => {
    setDeviceLanguages(["ru-RU"]);
    await render(<App />);

    expect(shownTabs().map(({ label }) => label)).toEqual([
      "Workout",
      "History",
      "Arnold AI",
      "Library",
    ]);
  });

  it("takes the first device language the app speaks", async () => {
    setDeviceLanguages(["ru-RU", "uk-UA", "en-US"]);
    await render(<App />);

    expect(screen.getByText("Тренування")).toBeTruthy();
  });

  it("switches language when the device's language changes", async () => {
    await render(<App />);
    expect(screen.getByText("Library")).toBeTruthy();

    await act(() => {
      setDeviceLanguages(["uk"]);
    });
    expect(screen.getByText("Бібліотека")).toBeTruthy();
    expect(screen.queryByText("Library")).toBeNull();

    await act(() => {
      setDeviceLanguages(["sv-SE"]);
    });
    expect(screen.getByText("Library")).toBeTruthy();
  });
});

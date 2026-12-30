/** Lightweight pub/sub store for the composer's text. */
interface TextStore {
  get: () => string;
  set: (value: string) => void;
  subscribe: (listener: () => void) => () => void;
}

export const createTextStore = (): TextStore => {
  let text = "";
  const listeners = new Set<() => void>();

  return {
    get: () => text,
    set: (value: string) => {
      text = value;

      for (const l of listeners) {
        l();
      }
    },
    subscribe: (listener: () => void) => {
      listeners.add(listener);

      return () => listeners.delete(listener);
    },
  };
};

/**
 * A member of a module the capture build swaps out that no Scene may reach
 * (signing in, a purchase): it throws, naming itself, so a Scene that gets
 * there fails visibly instead of calling a live service.
 */
export const unavailable =
  (name: string) =>
  (..._args: unknown[]): never => {
    throw new Error(`${name} isn't available in the capture build`);
  };

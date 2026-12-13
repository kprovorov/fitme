import type { ReactNode } from "react";

/**
 * The capture build's seam (ADR 0031, `capture/README.md`). This is the module
 * every other build ships, and it does nothing: it renders its children. Only
 * a bundle made with `FITME_CAPTURE=1` swaps it for `capture/app/runtime.tsx`
 * (`metro/capture.mjs`), so no launch argument, link or setting reaches the
 * capture controls of a production app: they aren't in its bundle.
 */
export const CaptureGate = ({ children }: { readonly children: ReactNode }) =>
  children;

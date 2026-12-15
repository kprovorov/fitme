"use client";

import type { ComponentProps, MouseEvent } from "react";

import { sendSiteEvent } from "@/lib/analytics";
import type { CreatorApplyLocation } from "@/lib/analytics";
import { creatorApplyUrl } from "@/lib/creators";

type CreatorApplyLinkProps = Omit<ComponentProps<"a">, "href"> & {
  /** Which of the page's Apply buttons this is, for `Creator Apply Clicked`. */
  location: CreatorApplyLocation;
};

/**
 * Every link to WinWinKit's application form: it sends `Creator Apply
 * Clicked` with its `location` and lets the browser follow the link as it is
 * (no `preventDefault`, nothing awaited).
 */
const CreatorApplyLink = ({
  children,
  location,
  onAuxClick,
  onClick,
  ...props
}: CreatorApplyLinkProps) => (
  <a
    {...props}
    href={creatorApplyUrl}
    // A middle click opens it in a new tab and fires no click
    onAuxClick={(event: MouseEvent<HTMLAnchorElement>) => {
      if (event.button === 1) {
        sendSiteEvent("Creator Apply Clicked", { location });
      }

      onAuxClick?.(event);
    }}
    onClick={(event: MouseEvent<HTMLAnchorElement>) => {
      sendSiteEvent("Creator Apply Clicked", { location });
      onClick?.(event);
    }}
  >
    {children}
  </a>
);

export { CreatorApplyLink };

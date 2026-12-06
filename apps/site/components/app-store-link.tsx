"use client";

import type { ComponentProps, MouseEvent } from "react";

import { sendSiteEvent } from "@/lib/analytics";
import type { AppStoreLinkLocation } from "@/lib/analytics";
import { appStoreUrl } from "@/lib/site";

type AppStoreLinkProps = Omit<ComponentProps<"a">, "href"> & {
  /** Which of the site's App Store links this is, for `App Store Clicked`. */
  location: AppStoreLinkLocation;
};

/**
 * Every link on the site to the App Store: it sends `App Store Clicked` with
 * its `location` and lets the browser follow the link as it is (no
 * `preventDefault`, nothing awaited).
 */
const AppStoreLink = ({
  children,
  location,
  onClick,
  ...props
}: AppStoreLinkProps) => (
  <a
    {...props}
    href={appStoreUrl}
    onClick={(event: MouseEvent<HTMLAnchorElement>) => {
      sendSiteEvent("App Store Clicked", { location });
      onClick?.(event);
    }}
  >
    {children}
  </a>
);

export { AppStoreLink };

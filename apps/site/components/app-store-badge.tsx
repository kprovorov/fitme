import Image from "next/image";

import { AppStoreLink } from "@/components/app-store-link";
import type { AppStoreLinkLocation } from "@/lib/analytics";
import { cn } from "@/lib/utils";

interface AppStoreBadgeProps {
  className?: string;
  /** Which of the site's App Store links this is, for `App Store Clicked`. */
  location: AppStoreLinkLocation;
}

const AppStoreBadge = ({ className, location }: AppStoreBadgeProps) => (
  <AppStoreLink
    className={cn(
      "focus-visible:ring-ring focus-visible:ring-offset-background inline-flex shrink-0 rounded-lg focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-hidden",
      className
    )}
    location={location}
  >
    <Image
      alt="Download on the App Store"
      height={48}
      src="/app-store-badge.svg"
      width={144}
    />
  </AppStoreLink>
);

export { AppStoreBadge };

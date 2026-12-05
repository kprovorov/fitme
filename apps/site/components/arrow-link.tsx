import {
  IconArrowRight,
  IconArrowUp,
  IconArrowUpRight,
} from "@tabler/icons-react";
import Link from "next/link";
import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

interface ArrowLinkProps {
  children: ReactNode;
  className?: string;
  /** Opens another site: a new tab, an up-right arrow and a spoken hint. */
  external?: boolean;
  href: string;
}

/** A lime text link ending in an arrow ("Explore Fitme plugins →"). */
const ArrowLink = ({ children, className, external, href }: ArrowLinkProps) => {
  const classes = cn(
    "text-body-emphasized text-primary group focus-visible:ring-ring inline-flex min-h-11 items-center gap-2 rounded-sm focus-visible:ring-2 focus-visible:outline-hidden",
    className
  );

  // A link back up the same page points up; one to another site, up and out.
  let Icon = IconArrowRight;

  if (external) {
    Icon = IconArrowUpRight;
  } else if (href.startsWith("#")) {
    Icon = IconArrowUp;
  }

  const icon = (
    <Icon
      aria-hidden="true"
      className="size-5 transition-transform group-hover:translate-x-0.5 motion-reduce:transition-none"
    />
  );

  if (external) {
    return (
      <a
        className={classes}
        href={href}
        rel="noopener noreferrer"
        target="_blank"
      >
        {children}
        <span className="sr-only"> (opens in a new tab)</span>
        {icon}
      </a>
    );
  }

  return (
    <Link className={classes} href={href}>
      {children}
      {icon}
    </Link>
  );
};

export { ArrowLink };

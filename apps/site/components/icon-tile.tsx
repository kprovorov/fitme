import type { ComponentType, SVGProps } from "react";

import { cn } from "@/lib/utils";

interface IconTileProps {
  className?: string;
  icon: ComponentType<SVGProps<SVGSVGElement>>;
  /** `primary` fills the tile lime, for the one thing a block is about. */
  tone?: "secondary" | "primary";
}

/** A rounded square holding a Tabler icon, as the app's list rows lead with. */
const IconTile = ({
  className,
  icon: Icon,
  tone = "secondary",
}: IconTileProps) => (
  <span
    aria-hidden="true"
    className={cn(
      "inline-flex size-12 shrink-0 items-center justify-center rounded-2xl",
      tone === "primary"
        ? "bg-primary text-primary-foreground"
        : "bg-secondary text-foreground",
      className
    )}
  >
    <Icon className="size-6" />
  </span>
);

export { IconTile };

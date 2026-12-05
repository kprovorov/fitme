import { cva } from "class-variance-authority";
import type { VariantProps } from "class-variance-authority";
import type { ComponentProps } from "react";

import { cn } from "@/lib/utils";

// Figma's `Badge` set (Components page): a pill in `primary`, `secondary`,
// `outline` or `ghost`, its icon leading or trailing.
const badgeVariants = cva(
  "text-subhead inline-flex shrink-0 items-center gap-1 rounded-full whitespace-nowrap [&_svg]:size-4",
  {
    defaultVariants: { variant: "secondary" },
    variants: {
      variant: {
        ghost: "text-muted-foreground px-0",
        outline: "text-muted-foreground border px-2.5 py-0.5",
        primary: "bg-primary text-primary-foreground px-2.5 py-0.5",
        secondary: "bg-secondary text-secondary-foreground px-2.5 py-0.5",
      },
    },
  }
);

type BadgeProps = ComponentProps<"span"> & VariantProps<typeof badgeVariants>;

const Badge = ({ className, variant, ...props }: BadgeProps) => (
  <span className={cn(badgeVariants({ variant }), className)} {...props} />
);

export { Badge };

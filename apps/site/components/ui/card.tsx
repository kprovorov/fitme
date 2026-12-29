import { cva } from "class-variance-authority";
import type { VariantProps } from "class-variance-authority";
import type { ComponentProps } from "react";

import { cn } from "@/lib/utils";

// Figma's `Card` set (Components page): the filled card (no stroke), the
// outlined card and the highlighted card with a lime stroke (the This Week
// card's reached look). `bordered` is the site's own: filled with a thin
// stroke, for one floating over a surface of the same color (the cookie
// banner over the footer). The card owns its padding and the gap between its
// blocks (`size`), and `raised` lifts one floating over
// a screenshot or the page.
const cardVariants = cva("rounded-card flex flex-col", {
  defaultVariants: { raised: false, size: "default", variant: "default" },
  variants: {
    raised: { false: "", true: "shadow-2xl" },
    size: {
      default: "gap-6 p-6 sm:p-8",
      lg: "gap-8 p-6 sm:p-12",
      sm: "gap-3 p-4",
      xs: "gap-3 px-4 py-3 sm:gap-5",
    },
    variant: {
      bordered: "bg-card text-card-foreground border-border border",
      default: "bg-card text-card-foreground",
      highlighted: "bg-card text-card-foreground border-primary border",
      outline: "border-border border bg-transparent",
    },
  },
});

type CardProps = ComponentProps<"div"> & VariantProps<typeof cardVariants>;

const Card = ({ className, raised, size, variant, ...props }: CardProps) => (
  <div
    className={cn(cardVariants({ raised, size, variant }), className)}
    {...props}
  />
);

export { Card };

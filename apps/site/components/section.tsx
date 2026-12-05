import type { ComponentProps, ReactNode } from "react";

import { Container } from "@/components/ui/container";
import { cn } from "@/lib/utils";

interface SectionProps extends ComponentProps<"section"> {
  /** `card` sets the band on the darker card surface, as the next band down. */
  tone?: "background" | "card";
}

/** A full-width band of the page: its own surface, a hairline on top. */
const Section = ({
  children,
  className,
  tone = "background",
  ...props
}: SectionProps) => (
  <section
    className={cn(
      "w-full scroll-mt-16 border-t py-20 sm:py-28",
      tone === "card" ? "bg-card" : "bg-background",
      className
    )}
    {...props}
  >
    <Container>{children}</Container>
  </section>
);

/** The lime label over a heading: a short rule, then the uppercase text. */
const Eyebrow = ({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) => (
  <p
    className={cn(
      "text-footnote-emphasized text-primary flex items-center gap-3 uppercase",
      className
    )}
  >
    <span aria-hidden="true" className="bg-primary h-0.5 w-5 rounded-full" />
    {children}
  </p>
);

interface SectionHeadingProps {
  /** The heading's second line, in lime. */
  accent?: ReactNode;
  as?: "h1" | "h2";
  className?: string;
  description?: ReactNode;
  eyebrow?: ReactNode;
  id?: string;
  /** Keeps the description under the title at every width (a narrow column). */
  stacked?: boolean;
  title: ReactNode;
}

/**
 * A section's heading: the eyebrow, a two-line title whose second line is lime,
 * and the description beside it from `lg` (under it on phones).
 */
const SectionHeading = ({
  accent,
  as: Heading = "h2",
  className,
  description,
  eyebrow,
  id,
  stacked = false,
  title,
}: SectionHeadingProps) => (
  <div
    className={cn(
      "flex flex-col gap-6",
      !stacked && "lg:flex-row lg:items-end lg:justify-between lg:gap-16",
      className
    )}
  >
    <div className="flex max-w-2xl flex-col gap-4">
      {eyebrow ? <Eyebrow>{eyebrow}</Eyebrow> : null}
      <Heading
        className="text-display-2 sm:text-display-1 text-foreground font-bold tracking-tight text-balance"
        id={id}
      >
        {title}
        {accent ? (
          <>
            {" "}
            <span className="text-primary block">{accent}</span>
          </>
        ) : null}
      </Heading>
    </div>
    {description ? (
      <p
        className={cn(
          "text-body text-muted-foreground max-w-96 text-pretty",
          !stacked && "lg:text-right"
        )}
      >
        {description}
      </p>
    ) : null}
  </div>
);

export { Eyebrow, Section, SectionHeading };

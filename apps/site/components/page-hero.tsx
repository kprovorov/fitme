import type { ReactNode } from "react";

import { Eyebrow } from "@/components/section";
import { Container } from "@/components/ui/container";

interface PageHeroProps {
  /** The heading's second line, in lime. */
  accent?: ReactNode;
  /** Buttons and badges under the description. */
  actions?: ReactNode;
  /** Beside the heading from `lg` (the MCP and plugins pages' examples). */
  aside?: ReactNode;
  description?: ReactNode;
  eyebrow: ReactNode;
  /** Small print under the actions. */
  note?: ReactNode;
  title: ReactNode;
}

/** The top of every page but the home page: its h1, with a lime glow. */
const PageHero = ({
  accent,
  actions,
  aside,
  description,
  eyebrow,
  note,
  title,
}: PageHeroProps) => (
  <section className="relative w-full overflow-hidden">
    <div
      aria-hidden="true"
      className="bg-primary pointer-events-none absolute -top-40 right-0 aspect-square w-1/2 rounded-full opacity-10 blur-3xl"
    />
    <Container>
      <div className="relative grid grid-cols-1 items-center gap-12 pt-16 pb-20 sm:pt-20 lg:grid-cols-[1.2fr_1fr] lg:gap-16">
        <div className="flex flex-col items-start gap-6">
          <Eyebrow>{eyebrow}</Eyebrow>
          <h1 className="sm:text-display-0 text-balance">
            {title}
            {accent ? (
              <>
                {" "}
                <span className="text-primary block">{accent}</span>
              </>
            ) : null}
          </h1>
          {description ? (
            <p className="text-title-3 text-muted-foreground max-w-xl text-pretty">
              {description}
            </p>
          ) : null}
          {actions ? (
            <div className="flex flex-wrap items-center gap-x-6 gap-y-4">
              {actions}
            </div>
          ) : null}
          {note ? (
            <p className="text-footnote text-muted-foreground">{note}</p>
          ) : null}
        </div>
        {aside}
      </div>
    </Container>
  </section>
);

export { PageHero };

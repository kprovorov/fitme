import { IconChevronRight } from "@tabler/icons-react";
import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

interface AccordionItemProps {
  children: ReactNode;
  className?: string;
  /** Shown after the title, before the chevron (a count, a badge). */
  meta?: ReactNode;
  title: ReactNode;
}

/**
 * Figma's `Accordion` (Components page): a title row with a chevron that turns
 * when open, divided from the next by a hairline. A native `<details>`, so the
 * answer stays in the page for search engines and works without JavaScript.
 */
const AccordionItem = ({
  children,
  className,
  meta,
  title,
}: AccordionItemProps) => (
  <details className={cn("group border-b", className)}>
    <summary className="text-headline focus-visible:ring-ring flex min-h-14 cursor-pointer list-none items-center gap-3 py-4 focus-visible:ring-2 focus-visible:outline-hidden [&::-webkit-details-marker]:hidden">
      <span className="flex-1">{title}</span>
      {meta}
      <IconChevronRight
        aria-hidden="true"
        className="text-muted-foreground size-5 shrink-0 transition-transform group-open:rotate-90 motion-reduce:transition-none"
      />
    </summary>
    <div className="text-body text-muted-foreground pb-5">{children}</div>
  </details>
);

const Accordion = ({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) => <div className={cn("border-t", className)}>{children}</div>;

export { Accordion, AccordionItem };

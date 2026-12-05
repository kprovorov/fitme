import type { ReactNode } from "react";

import { AppStoreBadge } from "@/components/app-store-badge";
import { Container } from "@/components/ui/container";

interface DownloadCtaProps {
  /** Said after the title, on its own line. */
  accent?: ReactNode;
  /** Shown under the App Store button. */
  actions?: ReactNode;
  description: ReactNode;
  eyebrow: string;
  title: ReactNode;
}

/**
 * The closing card a marketing page ends on, the home page's dark full-width
 * card (`.card-dark`, juice.css): the lime tag, the title, the App Store button.
 */
const DownloadCta = ({
  accent,
  actions,
  description,
  eyebrow,
  title,
}: DownloadCtaProps) => (
  <section aria-labelledby="download-heading" className="w-full py-20 sm:py-28">
    <Container>
      <article className="card card-dark card-full gap-6">
        <p className="chapter-tag opacity-100">{eyebrow}</p>
        <h2 className="card-title mb-0 text-balance" id="download-heading">
          {title}
          {accent ? (
            <>
              {" "}
              <span className="block">{accent}</span>
            </>
          ) : null}
        </h2>
        <p className="card-body">{description}</p>
        <div className="flex flex-col items-center gap-3">
          <AppStoreBadge />
          {actions}
        </div>
      </article>
    </Container>
  </section>
);

export { DownloadCta };

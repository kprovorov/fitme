import Image from "next/image";
import type { ReactNode } from "react";

import { AppStoreBadge } from "@/components/app-store-badge";
import { Card } from "@/components/ui/card";
import { Container } from "@/components/ui/container";

interface DownloadCtaProps {
  /** The heading's second line, in lime. */
  accent?: ReactNode;
  /** Shown under the App Store badge (the home page's "Available for iPhone"). */
  actions?: ReactNode;
  description: ReactNode;
  eyebrow: string;
  title: ReactNode;
}

/** The closing card every marketing page ends on: the app and its badge. */
const DownloadCta = ({
  accent,
  actions,
  description,
  eyebrow,
  title,
}: DownloadCtaProps) => (
  <section aria-labelledby="download-heading" className="w-full py-20 sm:py-28">
    <Container>
      <Card
        className="relative items-center overflow-hidden text-center"
        size="lg"
      >
        <div
          aria-hidden="true"
          className="border-primary/10 pointer-events-none absolute -top-1/2 -right-1/4 aspect-square w-3/4 rounded-full border-8"
        />
        <div
          aria-hidden="true"
          className="bg-primary pointer-events-none absolute -bottom-1/2 left-1/2 aspect-square w-1/2 -translate-x-1/2 rounded-full opacity-10 blur-3xl"
        />
        <Image
          alt=""
          className="relative rounded-2xl"
          height={72}
          src="/fitme-icon.jpg"
          width={72}
        />
        <p className="text-footnote-emphasized text-primary relative uppercase">
          {eyebrow}
        </p>
        <h2
          className="text-display-2 sm:text-display-1 relative font-bold tracking-tight text-balance"
          id="download-heading"
        >
          {title}
          {accent ? (
            <>
              {" "}
              <span className="text-primary block">{accent}</span>
            </>
          ) : null}
        </h2>
        <p className="text-body text-muted-foreground relative max-w-112">
          {description}
        </p>
        <div className="relative flex flex-col items-center gap-3">
          <AppStoreBadge location="download_cta" />
          {actions}
        </div>
      </Card>
    </Container>
  </section>
);

export { DownloadCta };

import type { ReactNode } from "react";

import { Prose } from "@/components/prose";
import { Eyebrow } from "@/components/section";
import { Container } from "@/components/ui/container";

interface LegalPageProps {
  children: ReactNode;
  eyebrow: string;
  title: string;
  updated: string;
}

/** A policy page: its eyebrow, title and date, then the text as prose. */
const LegalPage = ({ children, eyebrow, title, updated }: LegalPageProps) => (
  <Container>
    <div className="mx-auto flex max-w-3xl flex-col gap-10 py-16 sm:py-20">
      <header className="flex flex-col gap-5 border-b pb-10">
        <Eyebrow>{eyebrow}</Eyebrow>
        <h1 className="sm:text-display-0 text-balance">{title}</h1>
        <p className="text-subhead text-muted-foreground">{updated}</p>
      </header>
      <Prose className="max-w-none">{children}</Prose>
    </div>
  </Container>
);

export { LegalPage };

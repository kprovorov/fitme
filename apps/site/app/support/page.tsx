import { IconArrowUpRight, IconMail } from "@tabler/icons-react";
import type { Metadata } from "next";
import Link from "next/link";

import { AppStoreBadge } from "@/components/app-store-badge";
import { PageHero } from "@/components/page-hero";
import { Section } from "@/components/section";
import { Card } from "@/components/ui/card";
import { supportEmail } from "@/lib/site";

const description =
  "Get help with Fitme, contact the support team at support@fitmeproject.com, and find official app support, privacy, and terms links.";

export const metadata: Metadata = {
  alternates: { canonical: "/support" },
  description,
  openGraph: { description, title: "Support & Contact", url: "/support" },
  title: "Support & Contact",
};

const usefulLinks = [
  { href: "/privacy", title: "Official Fitme app privacy policy" },
  { href: "/terms", title: "App terms of use" },
  { href: "/#faq", title: "Frequently asked questions" },
];

const SupportPage = () => (
  <>
    <PageHero
      accent="A clearer next step."
      description="Have a question about Fitme or need help with the app? Reach the Fitme team through the official support channels below."
      eyebrow="Fitme / Support"
      title="A little help."
    />
    <Section aria-label="Support channels" className="pt-12 sm:pt-16">
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2" size="lg" variant="highlighted">
          <h2 className="text-title-2-emphasized">Talk to the Fitme team</h2>
          <p className="text-body text-muted-foreground">
            Email the support team with your question. If you’re reporting a
            problem, a short description and your app version can help.
          </p>
          <a
            className="text-headline-emphasized sm:text-title-3-emphasized text-primary focus-visible:ring-ring inline-flex min-w-0 items-center gap-3 self-start rounded-sm focus-visible:ring-2 focus-visible:outline-hidden"
            href={`mailto:${supportEmail}`}
          >
            <IconMail aria-hidden="true" className="size-6 shrink-0" />
            {supportEmail}
          </a>
        </Card>
        <Card size="lg">
          <h2 className="text-title-3-emphasized">Useful links</h2>
          <ul className="flex flex-col">
            {usefulLinks.map((link) => (
              <li className="border-b last:border-b-0" key={link.href}>
                <Link
                  className="text-body hover:text-primary flex min-h-12 items-center justify-between gap-4 transition-colors"
                  href={link.href}
                >
                  {link.title}
                  <IconArrowUpRight
                    aria-hidden="true"
                    className="text-muted-foreground size-5 shrink-0"
                  />
                </Link>
              </li>
            ))}
          </ul>
        </Card>
        <Card className="lg:col-span-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-col gap-1">
            <h2 className="text-title-3-emphasized">
              Find Fitme on the App Store
            </h2>
            <p className="text-body text-muted-foreground">
              Visit the listing for the Fitme iPhone app.
            </p>
          </div>
          <AppStoreBadge location="page_hero" />
        </Card>
      </div>
    </Section>
  </>
);

export default SupportPage;

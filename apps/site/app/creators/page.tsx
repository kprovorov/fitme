import {
  IconArrowUpRight,
  IconCheck,
  IconCoin,
  IconGift,
} from "@tabler/icons-react";
import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";

import { ArrowLink } from "@/components/arrow-link";
import { CreatorApplyLink } from "@/components/creators/apply-link";
import { IconTile } from "@/components/icon-tile";
import { PageHero } from "@/components/page-hero";
import { Section, SectionHeading } from "@/components/section";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Container } from "@/components/ui/container";

const description =
  "Share your Fitme code with your audience and earn 20% of every payment, for as long as the customer keeps paying.";

export const metadata: Metadata = {
  alternates: { canonical: "/creators" },
  description,
  openGraph: {
    description,
    title: "Fitme Creator program",
    url: "/creators",
  },
  title: "Creator program",
};

const steps = [
  {
    description:
      "Tell us who you are and where you post. Fitme reviews each application.",
    title: "Apply",
  },
  {
    description:
      "Once you’re approved, you get your code and your page: a short code you can say out loud, and a link for your bio.",
    title: "Get your code",
  },
  {
    description:
      "Share it in your videos, posts and stories, and say clearly that you earn from it.",
    title: "Share it",
  },
  {
    description:
      "You’re paid every month once your balance reaches $20, by Stripe, Wise or PayPal.",
    title: "Get paid",
  },
];

const fit = [
  "A real public profile",
  "Fitness or health content",
  "No minimum audience",
];

/** The note every Apply button sits beside: applying means the rules. */
const RulesNote = () => (
  <>
    Applying means you accept the{" "}
    <Link
      className="text-primary underline underline-offset-4"
      href="/creators/terms"
    >
      rules for Creators
    </Link>
    .
  </>
);

const ExampleCard = () => (
  <Card raised>
    <p className="text-footnote-emphasized text-muted-foreground uppercase">
      An example
    </p>
    <div className="flex flex-col gap-2">
      <p className="text-body text-muted-foreground">
        Someone uses your code and takes the annual plan.
      </p>
      <p className="text-title-2-emphasized text-balance">
        A $99.99 annual subscription earns you{" "}
        <span className="text-primary">$20</span> in its first year, and $20
        again every year it renews.
      </p>
    </div>
  </Card>
);

interface DealCardProps {
  children: ReactNode;
  icon: typeof IconCoin;
  title: string;
}

const DealCard = ({ children, icon, title }: DealCardProps) => (
  <Card className="h-full" variant="outline">
    <IconTile icon={icon} />
    <div className="flex flex-col gap-2">
      <h3 className="text-title-3-emphasized text-balance">{title}</h3>
      <div className="text-body text-muted-foreground flex flex-col gap-2 text-pretty">
        {children}
      </div>
    </div>
  </Card>
);

/**
 * The Creator program's page (FIT-1219, ADR 0032): what a Creator earns, what
 * their audience gets, how it works, and Apply to WinWinKit's form. Nothing
 * links here and it isn't in the sitemap until the program launches.
 */
const CreatorsPage = () => (
  <>
    <PageHero
      accent="Earn 20% of every payment."
      actions={
        <>
          <Button
            asChild
            icon={IconArrowUpRight}
            iconPosition="trailing"
            size="lg"
          >
            <CreatorApplyLink location="page_hero">Apply</CreatorApplyLink>
          </Button>
          <Button asChild size="lg" variant="secondary">
            <a href="#how-it-works">See the steps</a>
          </Button>
        </>
      }
      aside={<ExampleCard />}
      description="For as long as the customer keeps paying. And people new to Fitme Pro who use your code get their first month of Fitme Pro free on the annual plan."
      eyebrow="Fitme / Creators"
      note={<RulesNote />}
      title="Share your code."
    />

    <Section aria-labelledby="deal-heading" tone="card">
      <div className="flex flex-col gap-12">
        <SectionHeading
          accent="And for your audience."
          eyebrow="01 / The deal"
          id="deal-heading"
          title="Good for you."
        />
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <DealCard icon={IconCoin} title="You earn 20%">
            <p>
              You earn 20% of the full price of every Fitme Pro payment made by
              someone who used your code: the first payment and every renewal,
              monthly or annual.
            </p>
            <p>
              It keeps coming for as long as the customer keeps paying on the
              same Fitme account.
            </p>
          </DealCard>
          <DealCard icon={IconGift} title="Your audience gets a free month">
            <p>
              Your audience gets the first month of Fitme Pro free on the annual
              plan, instead of the usual one-week trial.
            </p>
            <p>
              The free month is for people who have never paid for Fitme Pro and
              haven’t had a free trial of it before.
            </p>
          </DealCard>
        </div>
      </div>
    </Section>

    <Section aria-labelledby="how-heading" id="how-it-works">
      <div className="flex flex-col gap-12">
        <SectionHeading
          eyebrow="02 / How it works"
          id="how-heading"
          title="From applying to getting paid."
        />
        <ol className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-4">
          {steps.map((step, index) => (
            <li key={step.title}>
              <Card className="h-full" variant="outline">
                <span className="bg-primary text-primary-foreground text-mono-footnote-semibold inline-flex size-9 items-center justify-center rounded-full">
                  {String(index + 1).padStart(2, "0")}
                </span>
                <div className="flex flex-col gap-2">
                  <h3 className="text-title-3-emphasized">{step.title}</h3>
                  <p className="text-body text-muted-foreground">
                    {step.description}
                  </p>
                </div>
              </Card>
            </li>
          ))}
        </ol>
      </div>
    </Section>

    <Section aria-labelledby="fit-heading" tone="card">
      <div className="grid grid-cols-1 gap-12 lg:grid-cols-[1fr_1.4fr] lg:gap-20">
        <SectionHeading
          eyebrow="03 / Who it’s for"
          id="fit-heading"
          stacked
          title="Your content counts, not your follower count."
        />
        <Card variant="outline">
          <ul className="flex flex-col gap-4">
            {fit.map((item) => (
              <li className="flex items-center gap-4" key={item}>
                <IconTile icon={IconCheck} tone="primary" />
                <span className="text-title-3-emphasized">{item}</span>
              </li>
            ))}
          </ul>
          <ArrowLink className="self-start" href="/creators/terms">
            Read the rules
          </ArrowLink>
        </Card>
      </div>
    </Section>

    <section aria-labelledby="apply-heading" className="w-full py-20 sm:py-28">
      <Container>
        <Card
          className="relative items-center overflow-hidden text-center"
          size="lg"
        >
          <div
            aria-hidden="true"
            className="bg-primary pointer-events-none absolute -bottom-1/2 left-1/2 aspect-square w-1/2 -translate-x-1/2 rounded-full opacity-10 blur-3xl"
          />
          <p className="text-footnote-emphasized text-primary relative uppercase">
            Fitme / Creators
          </p>
          <h2
            className="text-display-2 sm:text-display-1 relative font-bold tracking-tight text-balance"
            id="apply-heading"
          >
            Ready to share your code?
          </h2>
          <p className="text-body text-muted-foreground relative max-w-112">
            Applying takes one form. Fitme reviews each application.
          </p>
          <div className="relative flex flex-col items-center gap-3">
            <Button
              asChild
              icon={IconArrowUpRight}
              iconPosition="trailing"
              size="lg"
            >
              <CreatorApplyLink location="closing_cta">Apply</CreatorApplyLink>
            </Button>
            <p className="text-footnote text-muted-foreground">
              <RulesNote />
            </p>
          </div>
        </Card>
      </Container>
    </section>
  </>
);

export default CreatorsPage;

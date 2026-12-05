import { IconHistory } from "@tabler/icons-react";
import type { Metadata } from "next";
import Link from "next/link";

import { AppStoreBadge } from "@/components/app-store-badge";
import { ArrowLink } from "@/components/arrow-link";
import { DownloadCta } from "@/components/download-cta";
import { IconTile } from "@/components/icon-tile";
import { PageHero } from "@/components/page-hero";
import { PluginCards } from "@/components/plugin-cards";
import { Section, SectionHeading } from "@/components/section";
import { Accordion, AccordionItem } from "@/components/ui/accordion";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";

const description =
  "Connect Fitme to ChatGPT or Claude to work with your training plans and workout history. Open the official listings, see setup steps, and explore what you can do.";

export const metadata: Metadata = {
  alternates: { canonical: "/plugins" },
  description,
  openGraph: {
    description,
    title: "Fitme Plugins for ChatGPT and Claude | Grok Coming Soon",
    url: "/plugins",
  },
  title: {
    absolute: "Fitme Plugins for ChatGPT and Claude | Grok Coming Soon",
  },
};

const connectSteps = [
  {
    description:
      "Choose ChatGPT or Claude above. Follow that platform’s instructions to add or connect Fitme.",
    title: "Open the listing",
  },
  {
    description:
      "Sign in when prompted and review the access request. The connection uses the records in your Fitme account.",
    title: "Authorize your Fitme account",
  },
  {
    description:
      "Start with a plan or history question. Check the details before asking the assistant to save changes.",
    title: "Ask about your training",
  },
];

const examples = [
  {
    description:
      "Work with your profile, exercise library, and saved plans. Review the proposed routines before saving.",
    prompt: "Create a three-day gym plan using my Fitme profile.",
    title: "Build or adjust a plan",
  },
  {
    description:
      "Record the reps and weight you actually lifted in an active session. Use your account’s units.",
    prompt: "For this planned set, log 10 reps at 40 kg.",
    title: "Log your planned sets",
  },
  {
    description:
      "Look back at the sessions and logged sets you have already saved in Fitme.",
    prompt: "Show my recent squat history.",
    title: "Review an exercise",
  },
];

const ExampleRequest = () => (
  <Card raised>
    <p className="text-footnote-emphasized text-muted-foreground uppercase">
      An example request
    </p>
    <blockquote className="text-title-2-emphasized">
      “Compare my last two bench press workouts.”
    </blockquote>
    <div className="bg-secondary flex items-center gap-4 rounded-2xl p-4">
      <IconTile className="bg-background" icon={IconHistory} />
      <p className="flex flex-col">
        <strong className="text-headline">Your exercise history</strong>
        <span className="text-subhead text-muted-foreground">
          Logged reps and weights from your Fitme account
        </span>
      </p>
    </div>
    <p className="text-footnote text-muted-foreground">
      Your conversation can use your records after you authorize access.
    </p>
  </Card>
);

const PluginsPage = () => (
  <>
    <PageHero
      accent="In ChatGPT and Claude."
      actions={
        <>
          <AppStoreBadge />
          <Button asChild size="lg" variant="secondary">
            <a href="#choose-plugin">Choose your plugin</a>
          </Button>
        </>
      }
      aside={<ExampleRequest />}
      description="Give your AI conversation the context of your actual training. Connect Fitme to work with your plans, log planned sets, and look back at your exercise history."
      eyebrow="Fitme / Plugins"
      note="Already use Fitme? Open a listing below to connect your account."
      title="Your Fitme training."
    />

    <Section aria-labelledby="choose-plugin-heading" id="choose-plugin">
      <div className="flex flex-col gap-12">
        <SectionHeading
          description="ChatGPT and Claude are available now. Each link opens Fitme’s listing on that platform."
          eyebrow="01 / Choose your chat"
          id="choose-plugin-heading"
          title="Where do you want to train?"
        />
        <PluginCards />
        <p className="text-footnote text-muted-foreground max-w-3xl">
          The AI platform may require a supported plan or workspace. Its own
          availability and connection settings apply. Grok is marked Soon and
          has no connection link yet.
        </p>
      </div>
    </Section>

    <Section aria-labelledby="connect-heading" tone="card">
      <div className="flex flex-col gap-12">
        <SectionHeading
          eyebrow="02 / Connect your training"
          id="connect-heading"
          title="From listing to your own workout data."
        />
        <ol className="grid grid-cols-1 gap-4 md:grid-cols-3">
          {connectSteps.map((step, index) => (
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

    <Section aria-labelledby="examples-heading">
      <div className="flex flex-col gap-12">
        <SectionHeading
          eyebrow="03 / Start a conversation"
          id="examples-heading"
          title="Ask with your own training in context."
        />
        <ul className="grid grid-cols-1 gap-4 md:grid-cols-3">
          {examples.map((example) => (
            <li key={example.title}>
              <Card className="h-full">
                <h3 className="text-headline text-muted-foreground">
                  {example.title}
                </h3>
                <blockquote className="text-title-3-emphasized flex-1">
                  “{example.prompt}”
                </blockquote>
                <p className="text-subhead text-muted-foreground">
                  {example.description}
                </p>
              </Card>
            </li>
          ))}
        </ul>
      </div>
    </Section>

    <Section aria-labelledby="access-heading" tone="card">
      <div className="grid grid-cols-1 gap-12 lg:grid-cols-[1fr_1.4fr] lg:gap-20">
        <div className="flex flex-col items-start gap-6">
          <SectionHeading
            eyebrow="Before you connect"
            id="access-heading"
            title="Know what you’re giving access to."
          />
          <p className="text-body text-muted-foreground">
            The connection can read your profile, plans, sessions, and exercise
            history. It can also save changes to plans and workout records when
            you ask it to.
          </p>
          <ArrowLink href="/privacy">Read the privacy policy</ArrowLink>
        </div>
        <Accordion>
          <AccordionItem title="Is this the same as Arnold in the Fitme app?">
            <p>
              No. These connections let you use your Fitme data in ChatGPT or
              Claude. Arnold is Fitme’s separate in-app AI assistant.
            </p>
          </AccordionItem>
          <AccordionItem title="Can I change everything in a workout?">
            <p>
              Planned sets can be logged and removed, but exercises cannot be
              added, replaced, or removed, nor sets added, during an open
              session. The connection cannot edit your profile, access
              personal-record trophies or streaks, or apply post-session plan
              updates.
            </p>
          </AccordionItem>
          <AccordionItem title="What if I want to connect another AI client?">
            <p>
              Fitme also provides an MCP endpoint for compatible clients. See
              the{" "}
              <Link
                className="text-foreground underline underline-offset-4"
                href="/mcp"
              >
                MCP setup guide
              </Link>{" "}
              for authentication, tools, limits, and client-specific
              instructions.
            </p>
          </AccordionItem>
          <AccordionItem title="Can I connect Grok now?">
            <p>
              Not yet. The Grok bot plugin is coming soon. There is no
              installation link available.
            </p>
          </AccordionItem>
        </Accordion>
      </div>
    </Section>

    <DownloadCta
      actions={
        <ArrowLink className="text-background" href="#choose-plugin">
          Back to plugins
        </ArrowLink>
      }
      description="Plan and track on iPhone, then connect your account in ChatGPT or Claude."
      eyebrow="Your plan. Your lifts. Your connection."
      title="Start with Fitme. Keep the conversation going."
    />
  </>
);

export default PluginsPage;

import { IconLock, IconX } from "@tabler/icons-react";
import type { Metadata } from "next";
import Link from "next/link";

import { AppStoreBadge } from "@/components/app-store-badge";
import { ArrowLink } from "@/components/arrow-link";
import { ConnectionDiagram } from "@/components/connection-diagram";
import { DownloadCta } from "@/components/download-cta";
import { IconTile } from "@/components/icon-tile";
import { CodeBlock } from "@/components/mcp/code-block";
import { SetupTabs } from "@/components/mcp/setup-tabs";
import { PageHero } from "@/components/page-hero";
import { Section, SectionHeading } from "@/components/section";
import { Accordion, AccordionItem } from "@/components/ui/accordion";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  mcpBounds,
  mcpChoices,
  mcpClients,
  mcpFlow,
  mcpLimits,
  mcpRules,
  mcpToolCount,
  mcpToolGroups,
} from "@/lib/mcp";

const description = `Connect Claude or another compatible AI client to Fitme. Explore ${mcpToolCount} MCP tools for exercise search, plans, workout logging, notes, and progress, with setup and safety details.`;

const title = "Fitme MCP Server — Connect Your AI to Your Training";

export const metadata: Metadata = {
  alternates: { canonical: "/mcp" },
  description,
  openGraph: { description, title, url: "/mcp" },
  title: { absolute: title },
};

const McpPage = () => (
  <>
    <PageHero
      accent="Connected to your AI."
      actions={
        <>
          <AppStoreBadge location="page_hero" />
          <Button asChild size="lg" variant="secondary">
            <a href="#connect">Connect your client</a>
          </Button>
        </>
      }
      aside={<ConnectionDiagram />}
      description="Bring your own Fitme data into an AI client such as Claude. Search exercises, build plans, log workouts, and review your lifts through the Fitme MCP server."
      eyebrow="Fitme / Model Context Protocol"
      note="An existing Fitme account and a compatible, authorized client are required."
      title="Your training."
    />

    <Section aria-labelledby="connect-heading" id="connect">
      <div className="flex flex-col gap-12">
        <SectionHeading
          description="MCP stands for Model Context Protocol. Fitme’s server gives a compatible AI client tools to read and act on your training data—not just write a workout in chat. Choose your client for setup instructions."
          eyebrow="01 / Connect"
          id="connect-heading"
          title="One sign-in. Your training, in reach."
        />
        <SetupTabs clients={mcpClients} />
        <p className="text-footnote text-muted-foreground max-w-3xl">
          These instructions follow each client’s documented MCP setup, not a
          guarantee of Fitme compatibility. Your client must support remote HTTP
          MCP and OAuth 2.1 sign-in, and be admitted by Clerk. Client versions,
          account plans, and workspace policies can affect access.{" "}
          <Link
            className="text-primary underline underline-offset-4"
            href="/support"
          >
            Need connection help?
          </Link>
        </p>
        <Card variant="highlighted">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
            <IconTile icon={IconLock} tone="primary" />
            <p className="text-body text-muted-foreground">
              <strong className="text-foreground">
                Your account, not someone else’s.
              </strong>{" "}
              Sign-in uses Clerk and OAuth 2.1. Tools never accept a user ID,
              and every read and write goes through database row-level security
              as the signed-in user. The connected AI client receives the data
              its tools return; only authorize a client you trust.
            </p>
          </div>
        </Card>
      </div>
    </Section>

    <Section aria-labelledby="toolkit-heading" id="toolkit" tone="card">
      <div className="grid grid-cols-1 gap-12 lg:grid-cols-[1fr_1.4fr] lg:gap-20">
        <SectionHeading
          description="Browse the catalog, read your profile, manage plans, run workouts, keep notes, and review exercise history. Expand an area for its exact tool names."
          eyebrow="02 / The toolkit"
          stacked
          id="toolkit-heading"
          title={`${mcpToolCount} tools. From first plan to final set.`}
        />
        <div className="flex flex-col gap-6">
          <Accordion>
            {mcpToolGroups.map((group) => (
              <AccordionItem
                key={group.name}
                meta={
                  <Badge>
                    {group.tools.length}{" "}
                    {group.tools.length === 1 ? "tool" : "tools"}
                  </Badge>
                }
                title={group.name}
              >
                <p className="mb-4">{group.description}</p>
                <dl className="flex flex-col gap-3">
                  {group.tools.map((tool) => (
                    <div className="flex flex-col gap-1" key={tool.name}>
                      <dt>
                        <code className="text-mono-subhead-semibold text-primary">
                          {tool.name}
                        </code>
                      </dt>
                      <dd className="text-subhead">{tool.description}</dd>
                    </div>
                  ))}
                </dl>
              </AccordionItem>
            ))}
          </Accordion>
          <p className="text-footnote text-muted-foreground">
            Some tools have new names:{" "}
            <code className="text-mono-footnote">start_workout</code>, for
            example, was{" "}
            <code className="text-mono-footnote">start_workout_session</code>.
            The earlier names still work for now, and ChatGPT may show those
            until it approves the new ones.
          </p>
        </div>
      </div>
    </Section>

    <Section aria-labelledby="flow-heading" id="flow">
      <div className="grid grid-cols-1 items-start gap-12 lg:grid-cols-2 lg:gap-20">
        <div className="flex flex-col gap-8">
          <SectionHeading
            eyebrow="03 / A typical flow"
            id="flow-heading"
            title="A conversation that becomes a plan."
          />
          <figure className="flex flex-col gap-3">
            <blockquote className="text-title-2-emphasized border-primary border-l-2 pl-5">
              “Make me a 4-day muscle-gain plan for the gym, 60 minutes a
              workout.”
            </blockquote>
            <figcaption className="text-footnote text-muted-foreground pl-5">
              Example request—not a live conversation.
            </figcaption>
          </figure>
          <p className="text-body text-muted-foreground">
            The client checks your units, finds library exercises, and saves a
            complete plan with target reps, rest, and weight. The plan becomes
            active and appears in Fitme right away.
          </p>
          <p className="text-body text-muted-foreground">
            When you train, it starts a workout from a routine, logs your actual
            sets, and finishes the workout. That routine moves to the end of the
            rotation. Later, exercise history can help answer “How has my squat
            gone?”
          </p>
        </div>
        <div className="flex flex-col gap-3">
          <CodeBlock
            block="tool_flow"
            code={mcpFlow}
            copyLabel="Copy"
            label="From profile to finished workout"
          />
          <p className="text-footnote text-muted-foreground">
            Use returned routine and set IDs for the next calls. Use library
            slugs for exercises.
          </p>
        </div>
      </div>
    </Section>

    <Section aria-labelledby="rules-heading" id="rules" tone="card">
      <div className="flex flex-col gap-12">
        <SectionHeading
          eyebrow="04 / Working with the tools"
          id="rules-heading"
          title="Clear rules. Fewer surprises."
        />
        <ol className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {mcpRules.map((rule, index) => (
            <li
              className={
                index === mcpRules.length - 1
                  ? "md:col-span-2 lg:col-span-3"
                  : undefined
              }
              key={rule.title}
            >
              <Card className="h-full" variant="outline">
                <span className="text-mono-footnote-semibold text-primary">
                  {String(index + 1).padStart(2, "0")}
                </span>
                <div className="flex flex-col gap-2">
                  <h3 className="text-headline">{rule.title}</h3>
                  <p className="text-subhead text-muted-foreground">
                    {rule.description}
                  </p>
                </div>
              </Card>
            </li>
          ))}
        </ol>
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <Card>
            <h3 className="text-title-3-emphasized">Accepted choices</h3>
            <dl className="flex flex-col gap-4">
              {mcpChoices.map((choice) => (
                <div className="flex flex-col gap-2" key={choice.name}>
                  <dt className="text-subhead text-muted-foreground">
                    {choice.name}
                  </dt>
                  <dd className="flex flex-wrap gap-2">
                    {choice.values.map((value) => (
                      <code
                        className="bg-secondary text-mono-footnote rounded-lg px-2 py-1"
                        key={value}
                      >
                        {value}
                      </code>
                    ))}
                  </dd>
                </div>
              ))}
            </dl>
          </Card>
          <Card>
            <div className="flex flex-col gap-1">
              <h3 className="text-title-3-emphasized">Validation bounds</h3>
              <p className="text-subhead text-muted-foreground">
                These are accepted input ranges, not training recommendations.
              </p>
            </div>
            <dl className="flex flex-col">
              {mcpBounds.map((bound) => (
                <div
                  className="grid grid-cols-1 gap-1 border-b py-3 last:border-b-0 sm:grid-cols-[6rem_1fr] sm:gap-4"
                  key={bound.name}
                >
                  <dt className="text-subhead-emphasized">{bound.name}</dt>
                  <dd className="text-subhead text-muted-foreground">
                    {bound.value}
                  </dd>
                </div>
              ))}
            </dl>
          </Card>
        </div>
      </div>
    </Section>

    <Section aria-labelledby="limits-heading" id="limits">
      <div className="grid grid-cols-1 gap-12 lg:grid-cols-[1fr_1.4fr] lg:gap-20">
        <div className="flex flex-col gap-6">
          <SectionHeading
            eyebrow="05 / Current limits"
            id="limits-heading"
            title="Connected doesn’t mean everything."
          />
          <p className="text-body text-muted-foreground">
            Fitme MCP covers plan management and the planned workout logging
            loop. These app or Public API capabilities do not currently have an
            MCP tool.
          </p>
          <p className="text-body text-muted-foreground">
            It is separate from Arnold, Fitme’s AI. Your external AI client
            chooses how to use the tools; MCP itself is not a coaching
            conversation.
          </p>
        </div>
        <ul className="flex flex-col border-t">
          {mcpLimits.map((limit) => (
            <li className="flex gap-4 border-b py-4" key={limit}>
              <IconX
                aria-hidden="true"
                className="text-muted-foreground mt-0.5 size-5 shrink-0"
              />
              <span className="text-body">{limit}</span>
            </li>
          ))}
        </ul>
      </div>
    </Section>

    <DownloadCta
      accent="Connect when you’re ready."
      actions={<ArrowLink href="#connect">Back to setup</ArrowLink>}
      description="Your plan and workout history live in Fitme. MCP gives your authorized AI client a way to work with them."
      eyebrow="Your plan. Your lifts. Your connection."
      title="Start with Fitme."
    />
  </>
);

export default McpPage;

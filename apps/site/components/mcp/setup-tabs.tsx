"use client";

import { useRef, useState } from "react";
import type { KeyboardEvent } from "react";

import { ArrowLink } from "@/components/arrow-link";
import { Card } from "@/components/ui/card";
import { sendSiteEvent } from "@/lib/analytics";
import type { McpClientSetup } from "@/lib/mcp";
import { cn } from "@/lib/utils";

import { CodeBlock } from "./code-block";

const nextIndex = (key: string, index: number, count: number) => {
  switch (key) {
    case "ArrowRight": {
      return (index + 1) % count;
    }

    case "ArrowLeft": {
      return (index - 1 + count) % count;
    }

    case "Home": {
      return 0;
    }

    case "End": {
      return count - 1;
    }

    default: {
      return null;
    }
  }
};

/**
 * One tab per AI client with its setup steps. Every panel is in the page, the
 * others `hidden`, so the instructions are there for search engines too.
 */
const SetupTabs = ({ clients }: { clients: McpClientSetup[] }) => {
  const [selected, setSelected] = useState(0);
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);

  // Only the visitor's own switch is sent: never the first render, nor a tab
  // already showing.
  const select = (index: number) => {
    const client = clients[index];

    if (index === selected || client === undefined) {
      return;
    }

    setSelected(index);
    sendSiteEvent("MCP Setup Client Selected", { client: client.id });
  };

  const onKeyDown = (event: KeyboardEvent, index: number) => {
    const next = nextIndex(event.key, index, clients.length);

    if (next === null) {
      return;
    }

    event.preventDefault();
    select(next);
    tabs.current[next]?.focus();
  };

  return (
    <div className="flex flex-col gap-6">
      <div
        aria-label="AI client"
        className="bg-card -mx-1 flex gap-1 overflow-x-auto rounded-full border p-1"
        role="tablist"
      >
        {clients.map((client, index) => (
          <button
            aria-controls={`setup-${client.id}`}
            aria-selected={index === selected}
            className={cn(
              "text-subhead-emphasized focus-visible:ring-ring min-h-11 shrink-0 rounded-full px-4 whitespace-nowrap transition-colors focus-visible:ring-2 focus-visible:outline-hidden",
              index === selected
                ? "bg-primary text-primary-foreground"
                : "text-muted-foreground hover:text-foreground"
            )}
            id={`tab-${client.id}`}
            key={client.id}
            onClick={() => select(index)}
            onKeyDown={(event) => onKeyDown(event, index)}
            ref={(node) => {
              tabs.current[index] = node;
            }}
            role="tab"
            tabIndex={index === selected ? 0 : -1}
            type="button"
          >
            {client.name}
          </button>
        ))}
      </div>
      {clients.map((client, index) => (
        <div
          aria-labelledby={`tab-${client.id}`}
          hidden={index !== selected}
          id={`setup-${client.id}`}
          key={client.id}
          role="tabpanel"
        >
          <Card size="lg">
            <div className="flex flex-col gap-2">
              <h3 className="text-title-2-emphasized">{client.title}</h3>
              <p className="text-body text-muted-foreground">{client.intro}</p>
            </div>
            <ol className="flex flex-col gap-3">
              {client.steps.map((step, stepIndex) => (
                <li className="flex gap-4" key={step}>
                  <span className="bg-secondary text-primary text-mono-footnote-semibold inline-flex size-7 shrink-0 items-center justify-center rounded-full">
                    {stepIndex + 1}
                  </span>
                  <span className="text-body">{step}</span>
                </li>
              ))}
            </ol>
            <CodeBlock
              block={client.block}
              client={client.id}
              code={client.code}
              copyLabel={client.copyLabel}
              label={client.codeLabel}
            />
            <p className="text-subhead text-muted-foreground">{client.note}</p>
            <ArrowLink
              external={client.docs.href.startsWith("http")}
              href={client.docs.href}
            >
              {client.docs.title}
            </ArrowLink>
          </Card>
        </div>
      ))}
    </div>
  );
};

export { SetupTabs };

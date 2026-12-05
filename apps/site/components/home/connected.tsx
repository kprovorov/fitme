import { ArrowLink } from "@/components/arrow-link";
import { ConnectionDiagram } from "@/components/connection-diagram";
import { PluginCards } from "@/components/plugin-cards";
import { Section, SectionHeading } from "@/components/section";

/** The ChatGPT and Claude plugins, then the MCP server: Fitme in your AI. */
const Plugins = () => (
  <Section aria-labelledby="plugins-heading" id="plugins">
    <div className="flex flex-col gap-12">
      <SectionHeading
        description="Open Fitme in ChatGPT or Claude. Connect your account to work with your plans, logged sets, and exercise history. Grok is coming soon."
        eyebrow="04 / Plugins"
        id="plugins-heading"
        title="Your training, in the chat you use."
      />
      <PluginCards />
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <p className="text-footnote text-muted-foreground">
          Sign in to Fitme when prompted. Availability depends on your AI
          platform and account.
        </p>
        <ArrowLink href="/plugins">Explore Fitme plugins</ArrowLink>
      </div>
    </div>
  </Section>
);

const Mcp = () => (
  <Section aria-labelledby="mcp-heading" id="mcp" tone="card">
    <div className="grid grid-cols-1 items-center gap-12 lg:grid-cols-2 lg:gap-20">
      <div className="flex flex-col items-start gap-8">
        <SectionHeading
          accent="Your actual training."
          eyebrow="05 / Connected training"
          id="mcp-heading"
          title="Your AI conversation."
        />
        <p className="text-body text-muted-foreground max-w-128">
          Connect an AI client such as Claude to Fitme through MCP. Build and
          adjust plans, log planned sets, and look back at your lifts—all using
          your own Fitme data.
        </p>
        <ArrowLink href="/mcp">Explore Fitme MCP</ArrowLink>
        <p className="text-footnote text-muted-foreground max-w-96">
          Requires a compatible client and Fitme sign-in. Separate from the
          in-app Arnold.
        </p>
      </div>
      <ConnectionDiagram />
    </div>
  </Section>
);

export { Mcp, Plugins };

import { IconArrowUpRight } from "@tabler/icons-react";
import Image from "next/image";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { plugins } from "@/lib/plugins";

/** One card per AI platform Fitme has a plugin for: ChatGPT, Claude, Grok. */
const PluginCards = () => (
  <ul className="grid grid-cols-1 gap-4 md:grid-cols-3">
    {plugins.map((plugin) => (
      <li key={plugin.name}>
        <Card className="h-full">
          <div className="flex items-center justify-between">
            <span className="bg-foreground inline-flex size-12 items-center justify-center rounded-2xl">
              <Image alt="" height={24} src={plugin.icon} width={24} />
            </span>
            {plugin.href ? (
              <Badge variant="primary">Available</Badge>
            ) : (
              <Badge variant="outline">Soon</Badge>
            )}
          </div>
          <div className="flex flex-1 flex-col gap-2">
            <h3 className="text-title-3-emphasized">{plugin.name}</h3>
            <p className="text-body text-muted-foreground">
              {plugin.description}
            </p>
          </div>
          {plugin.href ? (
            <Button
              asChild
              className="self-start"
              icon={IconArrowUpRight}
              iconPosition="trailing"
              size="lg"
              variant="secondary"
            >
              <a href={plugin.href} rel="noopener noreferrer" target="_blank">
                Open {plugin.name}
                <span className="sr-only"> (opens in a new tab)</span>
              </a>
            </Button>
          ) : (
            <p className="text-subhead text-muted-foreground flex min-h-(--size-button-pill-lg) items-center">
              Coming soon
            </p>
          )}
        </Card>
      </li>
    ))}
  </ul>
);

export { PluginCards };

import {
  IconArrowsLeftRight,
  IconBarbell,
  IconMessageCircle,
} from "@tabler/icons-react";

import { IconTile } from "@/components/icon-tile";
import { Card } from "@/components/ui/card";
import { mcpToolCount } from "@/lib/mcp";

/** Your AI client ↔ your Fitme, through the Fitme MCP server. */
const ConnectionDiagram = () => (
  <Card>
    <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-4 text-center">
      <div className="flex flex-col items-center gap-3">
        <IconTile className="size-16" icon={IconMessageCircle} />
        <p className="flex flex-col">
          <strong className="text-headline">Your AI client</strong>
          <span className="text-footnote text-muted-foreground">
            Such as Claude
          </span>
        </p>
      </div>
      <IconArrowsLeftRight
        aria-hidden="true"
        className="text-foreground size-6"
      />
      <div className="flex flex-col items-center gap-3">
        <IconTile className="size-16" icon={IconBarbell} tone="primary" />
        <p className="flex flex-col">
          <strong className="text-headline">Your Fitme</strong>
          <span className="text-footnote text-muted-foreground">
            Plans &amp; workouts
          </span>
        </p>
      </div>
    </div>
    <div className="flex flex-col items-center gap-1 border-y py-4 text-center sm:flex-row sm:justify-between sm:gap-4">
      <span className="text-mono-footnote-semibold text-foreground">
        FITME MCP
      </span>
      <strong className="text-subhead-emphasized">
        {mcpToolCount} tools. One connection.
      </strong>
    </div>
    <p className="text-footnote text-muted-foreground text-center">
      Sign in with Fitme. Act on your own training data.
    </p>
  </Card>
);

export { ConnectionDiagram };

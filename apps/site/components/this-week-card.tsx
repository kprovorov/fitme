import { IconFlame } from "@tabler/icons-react";

import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";

const goal = 3;
const done = 2;

/**
 * Figma's `This Week Card` (Workout Summary section): the week's workouts
 * against the Plan's goal, a pip per workout, and the streak. An illustration
 * of the app beside text that says the same, so screen readers skip it.
 */
const ThisWeekCard = ({ className }: { className?: string }) => (
  <Card aria-hidden="true" className={cn("w-72", className)} raised size="sm">
    <div className="flex items-center justify-between gap-2">
      <span className="text-headline">
        {done} of {goal} workouts
      </span>
      <Badge>
        <IconFlame aria-hidden="true" className="text-primary" />
        3-week streak!
      </Badge>
    </div>
    <div className="flex gap-1.5">
      {Array.from({ length: goal }, (_, index) => (
        <span
          className={cn(
            "h-2 flex-1 rounded-full",
            index < done ? "bg-primary" : "bg-secondary"
          )}
          // biome-ignore lint/suspicious/noArrayIndexKey: the pips are positions, not records
          key={index}
        />
      ))}
    </div>
  </Card>
);

export { ThisWeekCard };

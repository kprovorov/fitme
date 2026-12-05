import {
  IconActivityHeartbeat,
  IconBarbell,
  IconFlame,
} from "@tabler/icons-react";

import { IconTile } from "@/components/icon-tile";
import { Section, SectionHeading } from "@/components/section";
import { Card } from "@/components/ui/card";

const goals = [
  {
    description:
      "Bring structure to your strength training with a personalized routine.",
    icon: IconBarbell,
    tag: "Build",
    title: "Muscle building",
  },
  {
    description:
      "Follow a workout plan tailored to your fitness goal and experience.",
    icon: IconFlame,
    tag: "Move",
    title: "Fat loss",
  },
  {
    description: "Make your gym sessions purposeful with a plan made for you.",
    icon: IconActivityHeartbeat,
    tag: "Train",
    title: "General fitness",
  },
];

const Goals = () => (
  <Section aria-labelledby="goals-heading" id="goals">
    <div className="flex flex-col gap-12">
      <SectionHeading
        accent="start with a plan."
        description={
          <>
            Different goals. The same idea:
            <br /> a routine built around you.
          </>
        }
        eyebrow="06 / Find your direction"
        id="goals-heading"
        title="Whatever your goal,"
      />
      <ul className="grid grid-cols-1 gap-4 md:grid-cols-3">
        {goals.map((goal) => (
          <li key={goal.title}>
            <Card className="h-full">
              <div className="flex items-center justify-between">
                <IconTile icon={goal.icon} />
                <span className="text-footnote-emphasized text-muted-foreground uppercase">
                  {goal.tag}
                </span>
              </div>
              <div className="flex flex-col gap-2">
                <h3 className="text-title-3-emphasized">{goal.title}</h3>
                <p className="text-body text-muted-foreground">
                  {goal.description}
                </p>
              </div>
            </Card>
          </li>
        ))}
      </ul>
      <p className="text-footnote text-muted-foreground">
        Your training journey is personal. Progress and results vary.
      </p>
    </div>
  </Section>
);

export { Goals };

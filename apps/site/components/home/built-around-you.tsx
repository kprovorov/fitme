import {
  IconArrowRight,
  IconCheck,
  IconMessageCircle,
  IconRefresh,
  IconTarget,
} from "@tabler/icons-react";

import { IconTile } from "@/components/icon-tile";
import { Section, SectionHeading } from "@/components/section";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";

const BuiltAroundYou = () => (
  <Section aria-labelledby="features-heading" id="features">
    <div className="flex flex-col gap-12">
      <SectionHeading
        accent="Your plan. Your Arnold."
        description={
          <>
            Structure for your schedule.
            <br /> An AI with your training in context.
          </>
        }
        eyebrow="02 / Built around you"
        id="features-heading"
        title="Not just a plan."
      />
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card size="lg">
          <div className="flex items-center gap-4">
            <IconTile icon={IconTarget} />
            <p className="text-footnote-emphasized text-muted-foreground uppercase">
              Personalized from the start
            </p>
          </div>
          <div className="flex flex-col gap-4">
            <h3 className="text-title-2-emphasized">
              Built for your goals.
              <span className="block">Sized to your schedule.</span>
            </h3>
            <p className="text-body text-muted-foreground">
              Your goals, experience, and available time shape a multi-day plan
              with exercises, sets, reps, target weights, and rest times. Add
              preferences like more focus on abs.
            </p>
          </div>
          <ul className="flex flex-wrap gap-2">
            {["Your goals", "Your experience", "Your schedule"].map((item) => (
              <li key={item}>
                <Badge variant="outline">
                  <IconCheck aria-hidden="true" className="text-primary" />
                  {item}
                </Badge>
              </li>
            ))}
          </ul>
        </Card>

        <Card size="lg" variant="highlighted">
          <div className="flex items-center gap-4">
            <IconTile icon={IconMessageCircle} tone="primary" />
            <p className="text-footnote-emphasized text-muted-foreground uppercase">
              Chat with Arnold
            </p>
          </div>
          <div className="flex flex-col gap-4">
            <h3 className="text-title-2-emphasized">
              Knows your training.
              <span className="block">Can change your plan.</span>
            </h3>
            <p className="text-body text-muted-foreground">
              Arnold, Fitme’s AI, can read your profile, plan, and workout
              history. Ask him to swap an exercise, add a set, adjust weights,
              or write you a new plan.
            </p>
          </div>
          <ol
            aria-label="Ask, chat, adjust"
            className="flex flex-wrap items-center gap-2"
          >
            <li>
              <Badge>Ask</Badge>
            </li>
            <li aria-hidden="true">
              <IconArrowRight className="text-muted-foreground size-4" />
            </li>
            <li>
              <Badge>Chat</Badge>
            </li>
            <li aria-hidden="true">
              <IconArrowRight className="text-muted-foreground size-4" />
            </li>
            <li>
              <Badge variant="primary">Adjust</Badge>
            </li>
            <li aria-hidden="true" className="hidden sm:block">
              <IconRefresh className="text-muted-foreground size-4" />
            </li>
          </ol>
        </Card>
      </div>
    </div>
  </Section>
);

export { BuiltAroundYou };

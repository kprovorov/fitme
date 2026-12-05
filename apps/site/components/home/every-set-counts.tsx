import {
  IconActivityHeartbeat,
  IconClipboardList,
  IconTrophy,
} from "@tabler/icons-react";

import { IconTile } from "@/components/icon-tile";
import { PhoneShot } from "@/components/phone-shot";
import { Section, SectionHeading } from "@/components/section";
import { ThisWeekCard } from "@/components/this-week-card";
import { Card } from "@/components/ui/card";
import sessionShot from "@/public/screens/session-logging.png";

const points = [
  {
    description:
      "Open today’s workout and start the session. Log each set’s reps and weight with your targets and a running timer right there.",
    icon: IconClipboardList,
    title: "Your session, set by set.",
  },
  {
    description:
      "Review your duration, total volume, exercises, and sets. A body map shows the muscles you trained.",
    icon: IconActivityHeartbeat,
    title: "Finish with the full picture.",
  },
  {
    description:
      "Each exercise keeps its own history. Compare your numbers over time and collect a trophy for every new personal best.",
    icon: IconTrophy,
    title: "Your history. Your personal bests.",
  },
];

const EverySetCounts = () => (
  <Section aria-labelledby="every-set-heading" tone="card">
    <div className="grid grid-cols-1 items-center gap-16 lg:grid-cols-2">
      <figure className="flex flex-col items-center gap-6">
        <div className="relative w-full max-w-96">
          <div
            aria-hidden="true"
            className="absolute inset-0 flex items-center justify-center"
          >
            <div className="bg-primary aspect-square w-3/4 rounded-full opacity-10 blur-3xl" />
          </div>
          <div className="relative mx-auto w-3/4">
            <PhoneShot
              alt="Fitme’s workout session: each set with its target, the reps and weight logged so far and the running timer"
              sizes="(min-width: 1024px) 290px, 70vw"
              src={sessionShot}
            />
          </div>
          <Card
            aria-hidden="true"
            className="absolute -top-6 -left-2 hidden max-w-52 sm:-left-16 sm:block"
            raised
            size="sm"
          >
            <p className="text-footnote-emphasized uppercase">
              Your next workout.
              <span className="text-primary block">Your plan, right here.</span>
            </p>
          </Card>
          <ThisWeekCard className="relative mx-auto mt-6 sm:absolute sm:-right-16 sm:-bottom-10 sm:mt-0" />
        </div>
        <figcaption className="text-footnote text-muted-foreground sm:mt-10">
          A look inside a Fitme workout session.
        </figcaption>
      </figure>

      <div className="flex flex-col gap-10">
        <SectionHeading
          accent="See your progress."
          eyebrow="03 / Every set counts"
          id="every-set-heading"
          title="Log the work."
        />
        <p className="text-body text-muted-foreground -mt-4 max-w-128">
          From today’s first set to your next personal best, keep a clear record
          of your training.
        </p>
        <ul className="flex flex-col">
          {points.map((point) => (
            <li
              className="flex gap-5 border-b py-6 first:pt-0 last:border-b-0"
              key={point.title}
            >
              <IconTile icon={point.icon} />
              <div className="flex flex-col gap-1">
                <h3 className="text-headline">{point.title}</h3>
                <p className="text-body text-muted-foreground">
                  {point.description}
                </p>
              </div>
            </li>
          ))}
        </ul>
      </div>
    </div>
  </Section>
);

export { EverySetCounts };

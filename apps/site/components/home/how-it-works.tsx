import {
  IconBarbell,
  IconClipboardList,
  IconMessageCircle,
  IconTarget,
} from "@tabler/icons-react";

import { Section, SectionHeading } from "@/components/section";
import { Card } from "@/components/ui/card";

const steps = [
  {
    description:
      "Share your goal, experience, training days, session length, and any extra focus you want.",
    icon: IconTarget,
    title: "Make it personal",
  },
  {
    description:
      "Arnold builds a multi-day plan with exercises, sets, reps, target weights, and rest times.",
    icon: IconBarbell,
    title: "Get your custom plan",
  },
  {
    description:
      "Start today’s workout. Log reps and weight with your targets and a running timer in view.",
    icon: IconClipboardList,
    title: "Track every set",
  },
  {
    description:
      "See your session summary and personal bests. Ask Arnold to adjust your plan as you go.",
    icon: IconMessageCircle,
    title: "Review. Chat. Adjust.",
  },
];

const HowItWorks = () => (
  <Section aria-labelledby="how-it-works-heading" id="how-it-works">
    <div className="flex flex-col gap-12">
      <SectionHeading
        accent="Four simple steps."
        description={
          <>
            From your first details to your next workout,
            <br className="hidden sm:inline" /> a simple loop that keeps your
            plan personal.
          </>
        }
        eyebrow="01 / How it works"
        id="how-it-works-heading"
        title="Your next chapter."
      />
      <ol className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {steps.map((step, index) => (
          <li key={step.title}>
            <Card className="h-full">
              <div className="flex items-center justify-between">
                <span className="bg-primary text-primary-foreground text-mono-footnote-semibold inline-flex size-9 items-center justify-center rounded-full">
                  {String(index + 1).padStart(2, "0")}
                </span>
                <step.icon
                  aria-hidden="true"
                  className="text-muted-foreground size-6"
                />
              </div>
              <div className="flex flex-col gap-2">
                <h3 className="text-headline">{step.title}</h3>
                <p className="text-subhead text-muted-foreground">
                  {step.description}
                </p>
              </div>
            </Card>
          </li>
        ))}
      </ol>
    </div>
  </Section>
);

export { HowItWorks };

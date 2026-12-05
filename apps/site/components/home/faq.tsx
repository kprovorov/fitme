import { Section, SectionHeading } from "@/components/section";
import { Accordion, AccordionItem } from "@/components/ui/accordion";

const faqs = [
  {
    answer:
      "Fitme is an AI workout planner, tracker, and fitness coach for iPhone. It builds a training plan around you, tracks the reps and weight of every set you log, and gives you Arnold, Fitme’s AI, who knows your plan and history.",
    question: "What does Fitme do?",
  },
  {
    answer:
      "Your goal, experience, training frequency, and session length shape your plan. You can also share preferences, like more focus on abs. Arnold writes a multi-day plan with exercises, sets, reps, target weights, and rest times.",
    question: "What makes my plan personal?",
  },
  {
    answer:
      "Yes. Arnold can read your profile, plan, and workout history. In chat, ask him to swap an exercise, add a set, adjust weights, or write a new plan. He proposes each change, and you save it.",
    question: "Can Arnold change my plan?",
  },
  {
    answer:
      "Finished sessions show duration, total volume, exercises, sets, and the muscles you trained on a body map. New personal bests earn trophies, and each exercise has its own history so you can compare your numbers over time.",
    question: "How can I see my progress?",
  },
];

const Faq = () => (
  <Section aria-labelledby="faq-heading" id="faq">
    <div className="grid grid-cols-1 gap-12 lg:grid-cols-[1fr_1.4fr] lg:gap-20">
      <div className="flex flex-col gap-6">
        <SectionHeading
          accent="before you start."
          eyebrow="07 / Good to know"
          id="faq-heading"
          title="A few things"
        />
        <p className="text-body text-muted-foreground">
          Simple answers for your next step.
        </p>
      </div>
      <Accordion>
        {faqs.map((faq) => (
          <AccordionItem key={faq.question} title={faq.question}>
            <p>{faq.answer}</p>
          </AccordionItem>
        ))}
      </Accordion>
    </div>
  </Section>
);

export { Faq };

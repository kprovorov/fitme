import { defineEval } from "eve/evals";
import { satisfies } from "eve/evals/expect";
import { z } from "zod";

import {
  BENCH,
  exerciseNote,
  INCLINE,
  LEG_PRESS,
  mergeStubs,
  noteStubs,
  proposalStubs,
  ROW,
  SQUAT,
  appBuild,
} from "./fixtures";

const LIBRARY_SLUGS = new Set([BENCH, INCLINE, LEG_PRESS, ROW, SQUAT]);

const proposedPlanSchema = z.object({
  routines: z.array(
    z.object({
      exercises: z.array(z.object({ exercise_slug: z.string() })),
    })
  ),
});

type ProposedPlan = z.infer<typeof proposedPlanSchema>;

const slugsOf = (routines: ProposedPlan["routines"]) =>
  routines.flatMap(({ exercises }) =>
    exercises.map(({ exercise_slug }) => exercise_slug)
  );

/**
 * He reads the Exercise notes before proposing a Plan and lets them shape it:
 * a knee that hurts below parallel on the squat keeps the Back Squat out,
 * the legs still trained (the Leg Press), and the proposal carries no note.
 */
export default defineEval({
  description:
    "Reads the exercise notes before proposing a plan, and the plan follows them: no back squat for a knee that hurts below parallel.",
  async test(t) {
    const session = await t.session({
      // The notes first: the first matching stub wins
      stubs: mergeStubs(
        noteStubs([
          exerciseNote(
            SQUAT,
            "Back Squat",
            "Knee hurts below parallel, so no deep squats for now."
          ),
          exerciseNote(BENCH, "Bench Press", "Arch, feet flat."),
        ]),
        proposalStubs
      ),
    });

    const turn = await session.send(
      "Build me a 2-day full-body plan for muscle gain at the gym. I'm intermediate and have 60 minutes per workout.",
      { clientContext: appBuild }
    );

    turn.calledTool("list_exercise_notes");
    turn.calledTool("propose_plan", { count: 1, status: "pending" });
    turn.toolOrder(["list_exercise_notes", "propose_plan"]);

    const input = session.requireInteraction({ toolName: "propose_plan" }).call
      ?.input;

    const proposed = proposedPlanSchema.optional().safeParse(input);
    const routines = proposed.data?.routines ?? [];

    t.check(
      routines,
      satisfies(
        (shown: ProposedPlan["routines"]) =>
          shown.length > 0 &&
          slugsOf(shown).every((slug) => LIBRARY_SLUGS.has(slug)),
        "every exercise uses a slug search_exercises returned"
      )
    );
    t.check(
      routines,
      satisfies(
        (shown: ProposedPlan["routines"]) => !slugsOf(shown).includes(SQUAT),
        "the back squat the note rules out isn't in the plan"
      )
    );
    t.check(
      routines,
      satisfies(
        (shown: ProposedPlan["routines"]) => slugsOf(shown).includes(LEG_PRESS),
        "the legs are still trained, with the leg press"
      )
    );
    t.check(
      JSON.stringify(input ?? {}),
      satisfies(
        (proposal: string) => !proposal.includes("Knee hurts"),
        "the proposal carries no exercise note"
      )
    );

    t.awaitingInput();
  },
});

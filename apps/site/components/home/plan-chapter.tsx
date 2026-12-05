import { Phone } from "@/components/phone";
import arnoldModels from "@/public/screens/arnold-models.png";
import history from "@/public/screens/history.png";
import libraryEquipment from "@/public/screens/library-equipment.png";
import plan from "@/public/screens/plan.png";
import workout from "@/public/screens/workout.png";

import { ChapterHead } from "./chapter-head";

const PlanChapter = () => (
  <section className="chapter" id="plan">
    <ChapterHead
      anton
      note="BUILD A PERSONALIZED WORKOUT PLAN BASED ON YOUR GOAL, EXPERIENCE, AND EQUIPMENT."
      tag="YOUR WORKOUT PLAN, BUILT AROUND YOU."
      title="PLAN"
    />

    <div className="card-grid">
      <article className="card card-light">
        <h2 className="card-title">Build your plan in seconds</h2>
        <p className="card-body">
          Answer a few quick questions about your goal, experience level, and
          available time.
        </p>
        <p className="card-body">
          Fitme builds a complete plan with routines, exercises, sets, reps, and
          rest times—ready to start.
        </p>
        <div className="card-phone-wrap">
          <Phone
            alt="Fitme’s Workout tab: the Upper / Lower plan, its next routine with Continue, and this week’s progress"
            src={workout}
          />
        </div>
      </article>

      <article className="card card-dark">
        <h2 className="card-title">Hit your goals</h2>
        <p className="card-body">
          Whether you’re building muscle, getting stronger, losing fat, or
          staying fit, Fitme designs a plan that actually works for you.
        </p>
        <p className="card-body">
          Train smarter with clear structure and consistent progress.
        </p>
        <div className="card-phone-wrap">
          <Phone
            alt="A Fitme plan: Upper / Lower, 4 days a week to gain muscle, with its four routines"
            src={plan}
          />
        </div>
      </article>

      <article className="card card-dark">
        <h2 className="card-title">Progress week after week</h2>
        <p className="card-body">
          Follow your plan with daily structure and clear targets.
        </p>
        <p className="card-body">
          Every workout is built to push you forward, not just keep you busy.
        </p>
        <div className="card-phone-wrap">
          <Phone
            alt="Fitme History: this month’s workouts, time and volume, a 5-week streak and the weekly goal hit every week"
            src={history}
          />
        </div>
      </article>

      <article className="card card-light">
        <h2 className="card-title">Train anywhere</h2>
        <p className="card-body">
          Gym or home—filter the exercise library by the equipment you have,
          bodyweight included.
        </p>
        <p className="card-body">
          Every exercise comes with a video and form tips.
        </p>
        <div className="card-phone-wrap">
          <Phone
            alt="Fitme’s exercise library filtered to bodyweight and dumbbell exercises"
            src={libraryEquipment}
          />
        </div>
      </article>
    </div>

    <article className="card card-chat card-full" data-reveal>
      <h2 className="card-title">Talk to Arnold, Fitme’s AI</h2>
      <p className="card-body">
        Arnold knows your profile, plan, and workout history.
        <br />
        Ask questions, adjust your plan, and pick the model: GPT, Claude,
        Gemini, or Grok.
      </p>
      <div className="card-phone-wrap">
        <Phone
          alt="Arnold in Fitme: the model menu with GPT, Claude, Gemini and Grok over starter prompts"
          src={arnoldModels}
        />
      </div>
    </article>
  </section>
);

export { PlanChapter };

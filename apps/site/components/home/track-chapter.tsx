import { Phone } from "@/components/phone";
import exerciseLogging from "@/public/screens/exercise-logging.png";
import thisWeek from "@/public/screens/this-week.png";
import workoutSummaryStats from "@/public/screens/workout-summary-stats.png";

import { ChapterHead } from "./chapter-head";

const TrackChapter = () => (
  <section className="chapter" id="track">
    <ChapterHead
      note="LOG REPS, WEIGHTS, AND REST TIMES WITH EASE. SEE PROGRESS ACROSS SESSIONS AND UNLOCK NEW PERSONAL RECORDS."
      tag="LOG WORKOUTS AND WATCH YOURSELF IMPROVE."
      title="TRACK & OPTIMIZE"
    />

    <div className="card-grid">
      <article className="card card-dark">
        <h2 className="card-title">Track every set</h2>
        <p className="card-body">
          Log reps and weights as you go, with built-in timers and rest
          tracking.
        </p>
        <p className="card-body">
          Stay focused mid-workout with a clean, fast interface built for the
          gym.
        </p>
        <div className="card-phone-wrap">
          <Phone
            alt="Logging a Barbell Curl set in Fitme, last time’s result beside each set"
            src={exerciseLogging}
          />
        </div>
      </article>

      <article className="card card-light">
        <h2 className="card-title">See your progress</h2>
        <p className="card-body">
          After each workout, get a summary of what you lifted, how long you
          trained, and which muscles you hit.
        </p>
        <p className="card-body">
          Earn trophies for new personal records and stay motivated to come back
          stronger.
        </p>
        <div className="card-phone-wrap">
          <Phone
            alt="A finished workout in Fitme: personal records, duration, volume, sets and the muscle map"
            src={workoutSummaryStats}
          />
        </div>
      </article>
    </div>

    <article className="card card-dark card-full" data-reveal>
      <h2 className="card-title">Hit the right muscles every time</h2>
      <p className="card-body">
        See exactly which muscle groups you’ve trained this week on the muscle
        map.
      </p>
      <p className="card-body">
        Keep your weekly goal, streak, volume, and training time in view.
      </p>
      <div className="card-phone-wrap">
        <Phone
          alt="Fitme’s This Week: 3 of 4 workouts, a 5-week streak, volume, time and the muscle map of 10 muscle groups trained"
          src={thisWeek}
        />
      </div>
    </article>
  </section>
);

export { TrackChapter };

import { AppStoreButton } from "@/components/app-store-badge";
import { Phone } from "@/components/phone";
import workoutSummary from "@/public/screens/workout-summary.png";

const Hero = () => (
  <section className="hero" id="download">
    <div aria-hidden="true" className="hero-dots" />
    <div className="hero-inner">
      <h1 className="hero-title">
        <span className="hero-line-mask">
          <span className="hero-line">Your plan. Your lifts.</span>
        </span>
        <span className="hero-line-mask">
          <span className="hero-line hero-line-2">Your Arnold.</span>
        </span>
      </h1>
      <p className="hero-subline">
        An intelligent workout tracker &amp; planner.
        <br />
        Made for iPhone. Made for your goals.
      </p>

      <AppStoreButton />

      <div className="hero-phone-wrap" id="hero-phone">
        <Phone
          alt="Fitme’s Workout Complete screen: four new personal records with trophies after an Upper A workout"
          priority
          src={workoutSummary}
        />
      </div>
    </div>
  </section>
);

export { Hero };

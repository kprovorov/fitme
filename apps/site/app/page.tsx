import { AiChapter } from "@/components/home/ai-chapter";
import { Hero } from "@/components/home/hero";
import { PlanChapter } from "@/components/home/plan-chapter";
import { RevealOnScroll } from "@/components/home/reveal-on-scroll";
import { TrackChapter } from "@/components/home/track-chapter";

const Home = () => (
  <div className="container">
    <Hero />
    <PlanChapter />
    <TrackChapter />
    <AiChapter />
    <RevealOnScroll />
  </div>
);

export default Home;

import { DownloadCta } from "@/components/download-cta";
import { BuiltAroundYou } from "@/components/home/built-around-you";
import { Mcp, Plugins } from "@/components/home/connected";
import { EverySetCounts } from "@/components/home/every-set-counts";
import { Faq } from "@/components/home/faq";
import { Goals } from "@/components/home/goals";
import { Hero } from "@/components/home/hero";
import { HowItWorks } from "@/components/home/how-it-works";

const Home = () => (
  <>
    <Hero />
    <HowItWorks />
    <BuiltAroundYou />
    <EverySetCounts />
    <Plugins />
    <Mcp />
    <Goals />
    <Faq />
    <DownloadCta
      accent="Keep going with Arnold."
      actions={
        <p className="text-footnote text-muted-foreground">
          Available for iPhone
        </p>
      }
      description={
        <>
          A plan built around you. A record of every set.
          <br /> An AI that knows your training.
        </>
      }
      eyebrow="Your next workout is waiting"
      title="Show up with a plan."
    />
  </>
);

export default Home;

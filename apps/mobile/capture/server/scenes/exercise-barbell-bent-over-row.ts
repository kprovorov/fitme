import { clipFrame, exerciseDetailScene } from "../exercise-detail";

/** The Exercise detail of `barbell-bent-over-row`, its clip held with the bar pulled in to the torso. */
export const scene = exerciseDetailScene({
  id: "exercise-barbell-bent-over-row",
  slug: "barbell-bent-over-row",
  videoSeconds: clipFrame(30),
});

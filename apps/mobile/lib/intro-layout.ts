/**
 * How the new onboarding's intro screens (`components/start/intro-screen.tsx`)
 * share their height between the image and the text, so the text is always
 * shown whole and the image is the one thing that gives way.
 */

/** Room kept between the text and the dots, when the text runs long. */
export const TEXT_BOTTOM_GAP = 8;

/**
 * Figma's 58 pt from the image to the title, never less than 24 pt once the
 * image is cut, so its fade doesn't run into the title.
 */
export const IMAGE_TO_TEXT_GAP = 58;
const MIN_IMAGE_TO_TEXT_GAP = 24;

/**
 * Below this the image is left out rather than shown as a sliver of the
 * framed screenshot's status bar and header, and the text is centered in the
 * room instead.
 */
const MIN_IMAGE_HEIGHT = 160;

/**
 * How tall the image's box and its gap to the title are, given the room the
 * scroll view has, what's above the image and how tall the text is: whole
 * when they fit, else both cut by the same share (the gap to no less than its
 * minimum), and none at all once the image would be a sliver, so the text is
 * shown whole before it scrolls.
 */
export const imageLayout = ({
  above,
  imageHeight,
  room,
  textHeight,
}: {
  above: number;
  imageHeight: number;
  room: number;
  textHeight: number;
}) => {
  const free = room - above - textHeight - TEXT_BOTTOM_GAP;
  const share = Math.min(1, free / (imageHeight + IMAGE_TO_TEXT_GAP));
  const gap = Math.max(MIN_IMAGE_TO_TEXT_GAP, IMAGE_TO_TEXT_GAP * share);
  const height = Math.min(imageHeight, free - gap);

  return height < MIN_IMAGE_HEIGHT ? { gap: 0, height: 0 } : { gap, height };
};

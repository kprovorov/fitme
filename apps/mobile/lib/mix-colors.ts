const HEX_COLOR = /^#(?<rgb>[\da-f]{6})$/iu;

const channelsOf = (color: string): number[] | null => {
  const rgb = HEX_COLOR.exec(color)?.groups?.rgb;

  return rgb
    ? [0, 2, 4].map((start) => Number.parseInt(rgb.slice(start, start + 2), 16))
    : null;
};

/**
 * The color `share` of the way from `from` to `to` (0 is `from`, 1 is `to`,
 * clamped), as a 6-digit hex: where a vertical gradient between the two is
 * at that height. Either color not a 6-digit hex answers `to` as it is.
 */
export const mixHexColors = (
  from: string,
  to: string,
  share: number
): string => {
  const start = channelsOf(from);
  const end = channelsOf(to);

  if (!(start && end)) {
    return to;
  }

  const clamped = Math.min(1, Math.max(0, share));

  return `#${start
    .map((channel, index) =>
      Math.round(channel + ((end[index] ?? channel) - channel) * clamped)
        .toString(16)
        .padStart(2, "0")
    )
    .join("")}`;
};

import { encode } from "uqr";

import { cn } from "@/lib/utils";

interface QrCodeProps {
  className?: string;
  /** What it reads as, for screen readers. */
  label: string;
  /** The address the code opens. */
  url: string;
}

/**
 * A QR code for `url`, drawn on the server as one SVG path: dark modules on a
 * light tile, the contrast a phone's camera reads best, whatever the theme.
 */
const QrCode = ({ className, label, url }: QrCodeProps) => {
  // `encode` leaves a one-module quiet zone around the code
  const { data, size } = encode(url, { ecc: "M" });

  const modules = data
    .flatMap((row, y) =>
      row.map((dark, x) => (dark ? `M${x} ${y}h1v1h-1z` : ""))
    )
    .join("");

  return (
    <div
      className={cn("bg-foreground text-background rounded-2xl p-3", className)}
    >
      <svg
        aria-hidden="true"
        className="block size-full"
        shapeRendering="crispEdges"
        viewBox={`0 0 ${size} ${size}`}
      >
        <path d={modules} fill="currentColor" />
      </svg>
      <span className="sr-only">{label}</span>
    </div>
  );
};

export { QrCode };

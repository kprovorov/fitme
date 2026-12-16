import Image from "next/image";
import type { StaticImageData } from "next/image";

import { cn } from "@/lib/utils";

interface PhoneShotProps {
  alt: string;
  className?: string;
  preload?: boolean;
  /** The `sizes` hint for the rendered width; defaults to a feature-row phone. */
  sizes?: string;
  src: StaticImageData;
}

/** A framed iPhone screenshot from `public/screens` (transparent PNG, frame drawn in). */
const PhoneShot = ({
  alt,
  className,
  preload,
  sizes = "(min-width: 1024px) 300px, 260px",
  src,
}: PhoneShotProps) => (
  <Image
    alt={alt}
    className={cn("h-auto w-full select-none", className)}
    draggable={false}
    preload={preload}
    sizes={sizes}
    src={src}
  />
);

export { PhoneShot };

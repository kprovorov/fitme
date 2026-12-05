import Image from "next/image";
import type { StaticImageData } from "next/image";
import type { ReactNode } from "react";

interface PhoneProps {
  /** The capture's description; required with `src`. */
  alt?: string;
  /** Instead of a capture: what the screen shows (a plugin card's chat). */
  children?: ReactNode;
  priority?: boolean;
  src?: StaticImageData;
}

/**
 * Juice's drawn iPhone (`.phone`, juice.css) with a real app capture from
 * `public/screens` filling its screen, the notch drawn over it.
 */
const Phone = ({ alt, children, priority, src }: PhoneProps) => (
  <div className="phone">
    <div className="phone-screen">
      {src ? (
        <Image
          alt={alt ?? ""}
          className="phone-shot"
          draggable={false}
          fill
          placeholder="blur"
          priority={priority}
          sizes="(max-width: 430px) 100vw, (max-width: 800px) 360px, 435px"
          src={src}
        />
      ) : (
        children
      )}
      <div aria-hidden="true" className="phone-notch" />
    </div>
  </div>
);

export { Phone };

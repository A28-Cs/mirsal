/**
 * VioraLogo — the official VIORA brand mark.
 *
 * A symmetrical architectural mark of four vertical blades that converge toward
 * a central pointed apex, with a tall gothic-arch negative space carved out of
 * the bottom centre. The outer pair of blades is shorter, the inner pair taller.
 * Each blade carries a subtle left-light / right-shadow gold gradient that gives
 * the flat shapes a gentle 3D quality. The silhouette reads as a building peak /
 * upward arrow — the smart-apartment identity.
 *
 * Rendered as inline SVG (filled shapes, not a raster PNG) so it scales crisply
 * at any size and matches the official brand sheet: gold #C49A6C on cream
 * #F7F4EF. Pass `color` to recolor it (e.g. white on a dark hero).
 */
import { useId } from 'react';

type VioraLogoProps = {
  /** Pixel size of the square mark. */
  size?: number;
  /**
   * Base fill color. When provided, the mark renders as a flat single-color
   * silhouette (useful on dark/gold backgrounds). When omitted, the rich
   * two-tone gold gradient from the brand sheet is used.
   */
  color?: string;
  className?: string;
};

export function VioraLogo({ size = 48, color, className }: VioraLogoProps) {
  // Stable, collision-free id so multiple instances on one page don't share
  // gradient defs (and so it stays consistent across SSR/hydration).
  const rawId = useId();
  const uid = `viora-${rawId.replace(/:/g, '')}`;
  const light = `url(#${uid}-light)`;
  const dark = `url(#${uid}-dark)`;

  // When a flat color is requested, every blade uses it; otherwise we use the
  // brand gradients (lighter blades on the left, deeper ones on the right).
  const fillLight = color ?? light;
  const fillDark = color ?? dark;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 200 200"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      role="img"
      aria-label="VIORA"
    >
      {color ? null : (
        <defs>
          <linearGradient id={`${uid}-light`} x1="0" y1="0" x2="1" y2="0.4">
            <stop offset="0%" stopColor="#CDA478" />
            <stop offset="100%" stopColor="#A87F50" />
          </linearGradient>
          <linearGradient id={`${uid}-dark`} x1="0" y1="0" x2="1" y2="0.4">
            <stop offset="0%" stopColor="#B98F62" />
            <stop offset="100%" stopColor="#8F6A41" />
          </linearGradient>
        </defs>
      )}

      {/* -- Left outer blade (shorter) -- */}
      <path d="M62 72 L79 63 L79 154 L62 160 Z" fill={fillLight} />

      {/* -- Left inner blade (taller, rising to the central apex) -- */}
      <path d="M83 53 L99 40 L99 112 L92 124 L83 154 Z" fill={fillLight} />

      {/* -- Right inner blade (taller, rising to the central apex) -- */}
      <path d="M101 40 L117 53 L117 154 L108 124 L101 112 Z" fill={fillDark} />

      {/* -- Right outer blade (shorter) -- */}
      <path d="M121 63 L138 72 L138 160 L121 154 Z" fill={fillDark} />
    </svg>
  );
}

export default VioraLogo;

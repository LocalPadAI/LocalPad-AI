import type { ReactNode, Ref } from 'react';

type Props = { className?: string; viewBox: string; fit?: string; svg?: Ref<SVGSVGElement>; children: ReactNode };

/**
 * Thin lines, as an SVG. Graphics chips smooth an SVG with only four samples in each pixel, which
 * breaks a hairline into dashes on an ordinary screen. So below two device pixels per pixel the
 * drawing is laid out at twice its size and shown at half, see threads.css. A path with
 * `vector-effect="non-scaling-stroke"` takes its width from `--hair`, which knows about that.
 */
export function Fine({ className, viewBox, fit = 'none', svg, children }: Props) {
  return (
    <span className={className ? `fine ${className}` : 'fine'} aria-hidden="true">
      <svg ref={svg} viewBox={viewBox} preserveAspectRatio={fit}>{children}</svg>
    </span>
  );
}

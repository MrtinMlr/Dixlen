// Honeycomb hexagon pattern (Vikinger banner background) drawn as an SVG
// <pattern> of pointy-top hexagons. Used as a low-opacity white overlay on
// the violet -> cyan banner gradients.

function hexPath(cx: number, cy: number, r: number): string {
  const w = 0.866 * r;
  const pts: Array<[number, number]> = [
    [cx, cy - r],
    [cx + w, cy - r / 2],
    [cx + w, cy + r / 2],
    [cx, cy + r],
    [cx - w, cy + r / 2],
    [cx - w, cy - r / 2],
  ];
  return (
    "M" +
    pts.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join(" L") +
    " Z"
  );
}

export function HexPattern({
  className = "",
  opacity = 0.12,
  id,
}: {
  className?: string;
  opacity?: number;
  id: string;
}) {
  // Pointy-top honeycomb: columns spaced sqrt(3)*r apart, rows 1.5*r apart,
  // alternating columns offset by half a row. Tile 84x72 with r=24.
  const r = 24;
  const hexes: Array<[number, number]> = [
    [24, 18],
    [24, 54],
    [65.6, 0],
    [65.6, 36],
    [65.6, 72],
  ];
  return (
    <svg
      aria-hidden="true"
      className={`pointer-events-none absolute inset-0 h-full w-full ${className}`}
    >
      <defs>
        <pattern
          id={id}
          width="84"
          height="72"
          patternUnits="userSpaceOnUse"
        >
          <g fill="none" stroke="#ffffff" strokeWidth="1.5" opacity={opacity}>
            {hexes.map(([cx, cy], i) => (
              <path key={i} d={hexPath(cx, cy, r)} />
            ))}
          </g>
        </pattern>
      </defs>
      <rect width="100%" height="100%" fill={`url(#${id})`} />
    </svg>
  );
}

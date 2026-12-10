import {
  BAND_HEIGHT,
  BAND_WIDTH,
  bandPaths,
  CARPET_HEIGHT,
  CARPET_WIDTH,
  carpetPaths,
  type Knot,
} from '@/lib/carpet';

const FILL: Record<Knot, string> = {
  turquoise: 'fill-knot-turquoise',
  orange: 'fill-knot-orange',
  yellow: 'fill-knot-yellow',
  mist: 'fill-knot-mist',
  green: 'fill-knot-green',
  white: 'fill-white',
};

const Knots = ({ paths }: { paths: [Knot, string][] }) =>
  paths.map(([knot, d]) => <path key={knot} d={d} className={FILL[knot]} />);

/** Tam halı: giriş ekranlarının yan alanı. Süstür, ekran okuyucu atlar. */
export function Carpet({ className = '' }: { className?: string }) {
  return (
    <svg
      viewBox={`0 0 ${CARPET_WIDTH} ${CARPET_HEIGHT}`}
      shapeRendering="crispEdges"
      aria-hidden="true"
      className={`weave-in ${className}`}
    >
      <rect width={CARPET_WIDTH} height={CARPET_HEIGHT} className="fill-loom" />
      <Knots paths={carpetPaths} />
    </svg>
  );
}

/** İnce bordür: telefonda ve sayfa üstlerinde. */
export function CarpetBand({ id, className = '' }: { id: string; className?: string }) {
  return (
    <svg
      width="100%"
      height={BAND_HEIGHT * 4}
      shapeRendering="crispEdges"
      aria-hidden="true"
      className={`block bg-loom ${className}`}
    >
      <pattern
        id={id}
        width={BAND_WIDTH}
        height={BAND_HEIGHT}
        patternUnits="userSpaceOnUse"
        patternTransform="scale(4)"
      >
        <Knots paths={bandPaths} />
      </pattern>
      <rect width="100%" height="100%" fill={`url(#${id})`} />
    </svg>
  );
}

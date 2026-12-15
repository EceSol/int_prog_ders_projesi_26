/**
 * Piksel çizimler. Her çizim bir karakter ızgarasıdır: aynı satırdaki art arda kareler tek dikdörtgene birleşir.
 * Renkler sınıfla gelir (fill-current, fill-turquoise …): tema ve açık/koyu kip değişince çizim de değişir.
 * Dinozor bu site için çizildi: sırtında turkuaz pullar var, kafası yuvarlak, kuyruğu yukarı kalkık.
 */

type Paint = Record<string, string>;

function runs(rows: readonly string[], paint: Paint) {
  const rects: { x: number; y: number; w: number; fill: string }[] = [];
  rows.forEach((row, y) => {
    let x = 0;
    while (x < row.length) {
      const char = row[x] as string;
      const fill = paint[char];
      if (!fill) {
        x += 1;
        continue;
      }
      let w = 1;
      while (row[x + w] === char) w += 1;
      rects.push({ x, y, w, fill });
      x += w;
    }
  });
  return rects;
}

function Pixels({ rows, paint, className }: { rows: readonly string[]; paint: Paint; className?: string }) {
  return (
    <g className={className}>
      {runs(rows, paint).map((rect) => (
        <rect
          key={`${rect.x}-${rect.y}`}
          x={rect.x}
          y={rect.y}
          width={rect.w}
          height={1}
          className={rect.fill}
        />
      ))}
    </g>
  );
}

export const DINO_BODY = [
  '...........#######..',
  '..........#o########',
  '..........##########',
  '..........##########',
  '.........s######....',
  '.........#########..',
  '........s#####......',
  '#......s#######.....',
  '#s...s#########.....',
  '##..##########.##...',
  '###########.....#...',
  '.##########.........',
  '..#########.........',
  '...#######..........',
];
export const DINO_LEGS_A = [
  '...##..###..........',
  '...#....##..........',
  '...##...#...........',
  '........##..........',
];
export const DINO_LEGS_B = [
  '...###..##..........',
  '...##....#..........',
  '...#.....##.........',
  '...##...............',
];

const DINO_PAINT: Paint = { '#': 'fill-current', s: 'fill-turquoise', o: 'fill-night' };

/** Koşan dinozor. Bacaklar iki karedir; dino-legs-* sınıfları yalnızca hareket açıkken değişir. */
export function Dino({ className = '', running = false }: { className?: string; running?: boolean }) {
  return (
    <svg viewBox="0 0 20 18" shapeRendering="crispEdges" aria-hidden="true" className={className}>
      <Pixels rows={DINO_BODY} paint={DINO_PAINT} />
      <g transform="translate(0 14)">
        <Pixels rows={DINO_LEGS_A} paint={DINO_PAINT} className={running ? 'dino-legs-a' : undefined} />
        {running && <Pixels rows={DINO_LEGS_B} paint={DINO_PAINT} className="dino-legs-b" />}
      </g>
    </svg>
  );
}

export const CACTUS = [
  '...###...',
  '...###...',
  '#..###...',
  '#..###..#',
  '#..###..#',
  '##.###..#',
  '.#####.##',
  '...#####.',
  '...###...',
  '...###...',
  '...###...',
  '...###...',
];

/** Engel: sıradaki aşama. Rengi çağıran verir (text-obstacle, text-mist …). */
export function Cactus({ className = '' }: { className?: string }) {
  return (
    <svg viewBox="0 0 9 12" shapeRendering="crispEdges" aria-hidden="true" className={className}>
      <Pixels rows={CACTUS} paint={{ '#': 'fill-current' }} />
    </svg>
  );
}

const FLAG = [
  '.######',
  '.#####.',
  '.######',
  '.p.....',
  '.p.....',
  '.p.....',
  '.p.....',
  '.p.....',
  'ppp....',
];

/** Geçilen aşama: dikilmiş bayrak (kontrol noktası). Bayrak fıstık yeşili, direk yazı renginde. */
export function Flag({ className = '' }: { className?: string }) {
  return (
    <svg viewBox="0 0 7 9" shapeRendering="crispEdges" aria-hidden="true" className={className}>
      <Pixels rows={FLAG} paint={{ '#': 'fill-pistachio', p: 'fill-current' }} />
    </svg>
  );
}

/** Teknokent logosundaki renkli piksel kareler: marka yazısının yanında durur. */
export function PixelMark({ className = '' }: { className?: string }) {
  return (
    <svg viewBox="0 0 5 5" shapeRendering="crispEdges" aria-hidden="true" className={className}>
      <rect x={0} y={0} width={2} height={2} className="fill-turquoise" />
      <rect x={3} y={0} width={2} height={2} className="fill-pistachio" />
      <rect x={0} y={3} width={2} height={2} className="fill-orange" />
      <rect x={3} y={3} width={2} height={2} className="fill-current" />
    </svg>
  );
}

const GAMEPAD = [
  '..############..',
  '.##############.',
  '###.##########t#',
  '#.....######t.t#',
  '###.##########t#',
  '####.########o##',
  '################',
  '#####......#####',
  '.###........###.',
];

/** Oyun kumandası: kapak görseli olmayan oyun kartında görünür. */
export function Gamepad({ className = '' }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 9" shapeRendering="crispEdges" aria-hidden="true" className={className}>
      <Pixels rows={GAMEPAD} paint={{ '#': 'fill-current', t: 'fill-turquoise', o: 'fill-orange' }} />
    </svg>
  );
}

const ICONS = {
  arrow: ['#...', '##..', '###.', '####', '###.', '##..', '#...'],
  caret: ['#######', '.#####.', '..###..', '...#...'],
  up: ['...#...', '..###..', '.#####.', '#######'],
  stop: ['#####', '#####', '#####', '#####', '#####'],
  retry: ['..####.', '.#..###', '#....#.', '#......', '#.....#', '.#...#.', '..###..'],
} as const;

/** Düğme ve etiketlerdeki küçük işaretler: sprite'larla aynı piksel ızgarasında, yazı rengiyle çizilir. */
export function Icon({ name, className = '' }: { name: keyof typeof ICONS; className?: string }) {
  const rows = ICONS[name];
  return (
    <svg
      viewBox={`0 0 ${rows[0].length} ${rows.length}`}
      shapeRendering="crispEdges"
      aria-hidden="true"
      className={`inline-block h-[0.75em] w-auto shrink-0 ${className}`}
    >
      <Pixels rows={rows} paint={{ '#': 'fill-current' }} />
    </svg>
  );
}

/** 5×7 piksel rakamlar: yazı tipinin 3 ve 5'i S'ye benziyor, sayaç okunur kalsın diye rakamlar çizilir. */
const DIGITS: Record<string, readonly string[]> = {
  '0': ['.###.', '#...#', '#...#', '#...#', '#...#', '#...#', '.###.'],
  '1': ['..#..', '.##..', '..#..', '..#..', '..#..', '..#..', '.###.'],
  '2': ['.###.', '#...#', '....#', '...#.', '..#..', '.#...', '#####'],
  '3': ['####.', '....#', '....#', '.###.', '....#', '....#', '####.'],
  '4': ['...#.', '..##.', '.#.#.', '#..#.', '#####', '...#.', '...#.'],
  '5': ['#####', '#....', '####.', '....#', '....#', '#...#', '.###.'],
  '6': ['..##.', '.#...', '#....', '####.', '#...#', '#...#', '.###.'],
  '7': ['#####', '....#', '...#.', '..#..', '.#...', '.#...', '.#...'],
  '8': ['.###.', '#...#', '#...#', '.###.', '#...#', '#...#', '.###.'],
  '9': ['.###.', '#...#', '#...#', '.####', '....#', '...#.', '.##..'],
};

export function PixelNumber({ value, className = '' }: { value: string; className?: string }) {
  const glyphs = [...value].map((char) => DIGITS[char] ?? DIGITS['0']!);
  const rows = Array.from({ length: 7 }, (_, row) => glyphs.map((glyph) => glyph[row]).join('.'));
  return (
    <svg
      viewBox={`0 0 ${glyphs.length * 6 - 1} 7`}
      shapeRendering="crispEdges"
      aria-hidden="true"
      className={`block w-auto max-w-full ${className}`}
    >
      <Pixels rows={rows} paint={{ '#': 'fill-current' }} />
    </svg>
  );
}

/**
 * Yağcıbedir halısından esinlenen dokuma. Her kare bir düğümdür; desen resim dosyası değil, hesaptır.
 * Bordürde sekiz köşeli yıldız ve suyolu, göbekte karşılıklı iki uzun boyunlu dinozor var.
 */
export const CARPET_WIDTH = 71;
export const CARPET_HEIGHT = 111;

export type Knot = 'turquoise' | 'orange' | 'yellow' | 'mist' | 'green' | 'white';

const STAR = ['...#...', '.#.#.#.', '..###..', '###.###', '..###..', '.#.#.#.', '...#...'];
const DINO = [
  '.####.......',
  '##.##.......',
  '#####.......',
  '...##.......',
  '...##.......',
  '...###......',
  '...#######..',
  '...########.',
  '...#########',
  '...#######.#',
  '...##..##...',
  '...##..##...',
];

const isStar = (dx: number, dy: number) => STAR[dy + 3]?.[dx + 3] === '#';

function knotAt(x: number, y: number): Knot | undefined {
  // Halının ortası (0, 0); iki yönde de simetrik.
  const [dx, dy] = [x - (CARPET_WIDTH - 1) / 2, y - (CARPET_HEIGHT - 1) / 2];
  const [fromSide, fromEnd] = [Math.min(x, CARPET_WIDTH - 1 - x), Math.min(y, CARPET_HEIGHT - 1 - y)];
  const edge = Math.min(fromSide, fromEnd);
  if (edge === 0 || edge === 15) return 'turquoise';
  if (edge === 1) return undefined;
  if (edge === 6 || edge === 14) return 'yellow';
  if (edge > 15) return fieldKnotAt(dx, dy);

  const isSide = fromSide < fromEnd;
  if (edge < 6) {
    const along = Math.abs(isSide ? dy : dx);
    return edge - 2 === Math.abs((along % 6) - 3) ? 'mist' : undefined;
  }
  // Yıldızlar 10 düğümde bir; köşedeki yıldız iki kenarda da aynı renge düşer.
  const [column, row] = [Math.round((x - 10) / 10), Math.round((y - 10) / 10)];
  const offset = isSide ? y - 10 - row * 10 : x - 10 - column * 10;
  if (isStar(offset, edge - 10)) return (column + row) % 2 === 0 ? 'orange' : 'turquoise';
  return Math.abs(offset) === 5 && edge === 10 ? 'yellow' : undefined;
}

/** Orta alan: köşelerde birer yıldız, ortada altıgen göbek. */
function fieldKnotAt(x: number, y: number): Knot | undefined {
  const [ax, ay] = [Math.abs(x), Math.abs(y)];
  const rim = Math.max(ax - 17, ax + ay - 35);
  if (rim > 0) {
    if (isStar(ax - 13, ay - 33)) return 'orange';
    const isNearStar = Math.abs(ax - 13) < 6 && Math.abs(ay - 33) < 6;
    return rim > 2 && !isNearStar && ax % 4 === 0 && (ax + ay) % 8 === 0 ? 'mist' : undefined;
  }
  if (rim === 0) return 'yellow';
  if (rim === -1) return undefined;
  if (rim === -2) return 'orange';
  if (DINO[y + 6]?.[ax - 2] === '#') return 'white';
  if (isStar(x, ay - 14)) return 'yellow';
  if (isStar(x, ay - 23)) return 'turquoise';
  return 'green';
}

/** Aynı renkteki düğümleri tek SVG yoluna toplar. */
function weave(width: number, height: number, at: (x: number, y: number) => Knot | undefined) {
  const paths = new Map<Knot, string>();
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width;) {
      const knot = at(x, y);
      let end = x + 1;
      while (end < width && at(end, y) === knot) end++;
      if (knot) paths.set(knot, `${paths.get(knot) ?? ''}M${x} ${y}h${end - x}v1H${x}z`);
      x = end;
    }
  }
  return [...paths];
}

export const carpetPaths = weave(CARPET_WIDTH, CARPET_HEIGHT, knotAt);

/** Yan yana tekrarlanan bordür parçası: iki yıldız genişliğinde. */
export const BAND_WIDTH = 20;
export const BAND_HEIGHT = 11;
export const bandPaths = weave(BAND_WIDTH, BAND_HEIGHT, (x, y) => {
  if (y === 0 || y === BAND_HEIGHT - 1) return 'yellow';
  const offset = (x % 10) - 5;
  if (isStar(offset, y - 5)) return x < 10 ? 'orange' : 'turquoise';
  return offset === -5 && y === 5 ? 'yellow' : undefined;
});

import type { StageRow } from '@/lib/stages';
import { RunDino } from './run-dino';
import { Cactus, Dino, Flag, Icon } from './sprites';

const SHORT = new Intl.DateTimeFormat('tr-TR', {
  timeZone: 'Europe/Istanbul',
  day: 'numeric',
  month: 'short',
});
const short = (iso: string) => SHORT.format(new Date(iso));

/**
 * Renkler iki yerde farklı gelir: ana sayfa gece göğündedir (sabit palet), etkinlik sayfası etkinliğin temasını kullanır.
 * Metin her iki durumda da zeminin yazı rengidir; renk yalnızca çizimlerde ve küçük işaretlerde durur.
 */
const TONES = {
  sky: { next: 'text-orange', later: 'text-mist/55', now: 'text-turquoise', line: '' },
  // Etkinlik renginin her zeminde okunacağı garanti değil: yazılarda değil, yalnızca çizimlerde kullanılır.
  theme: { next: 'text-(--t-accent)', later: 'opacity-45', now: '', line: '[--horizon:var(--t-primary)]' },
} as const;

/**
 * Etkinliğin takvimi tek bir ufuk çizgisi: geçilen aşamada bayrak, şimdiki aşamada dinozor, önündeki ilk aşamada
 * turuncu engel, sonrakilerde soluk engel. Hiçbir aşama sürmüyorsa dinozor sıradaki engelin hemen önünde bekler.
 * Arşivdeki etkinlikte dinozor yok: koşu bitmiştir, yalnızca bayraklar kalır.
 */
export function Run({
  rows,
  live,
  tone,
  toy = true,
}: {
  rows: StageRow[];
  live: boolean;
  tone: keyof typeof TONES;
  /** false: dinozor tıklanmaz (şerit yalnızca göz içinse, örneğin aria-hidden bir kutunun içinde). */
  toy?: boolean;
}) {
  const colors = TONES[tone];
  const dino = toy ? <RunDino /> : <Dino className="block h-14 w-auto sm:h-[4.5rem]" />;
  const currentIndex = live ? rows.findIndex((row) => row.progress === 'current') : -1;
  const nextIndex = live ? rows.findIndex((row) => row.progress === 'upcoming') : -1;
  // Sürmekte olan aşama yoksa dinozor ilk engelin önünde (bir önceki sütunun sonunda) bekler.
  const waitingAt = currentIndex === -1 && nextIndex > 0 ? nextIndex - 1 : -1;
  const before = currentIndex === -1 && nextIndex === 0;

  return (
    <div className={`overflow-x-clip ${colors.line}`}>
      <ol className="grid auto-cols-fr grid-flow-col">
        {rows.map((row, index) => {
          const isNow = index === currentIndex;
          const done = live ? row.progress === 'done' : true;
          const isNext = index === nextIndex;
          return (
            <li key={row.stage} aria-current={isNow ? 'step' : undefined} className="min-w-0">
              {/* Ana sayfada oyun başlayınca çizimler ve çakıllar gizlenir, yerlerine oyunun tuvali geçer (dino-game.tsx). */}
              <div className="horizon ground-pebbles flex h-[4.5rem] items-end gap-3 bg-bottom group-data-[playing=true]/game:bg-none sm:h-[5.5rem]">
                <span className="contents group-data-[playing=true]/game:hidden">
                  {(isNow || (before && index === 0)) && dino}
                  {!isNow && done && <Flag className="mb-0 h-9 w-auto sm:h-11" />}
                  {!isNow && !done && (
                    <Cactus className={`h-10 w-auto sm:h-12 ${isNext ? colors.next : colors.later}`} />
                  )}
                  {index === waitingAt && <span className="ml-auto pr-2 sm:pr-4">{dino}</span>}
                </span>
              </div>
              <div className="grid gap-0.5 pt-3 pr-3">
                <span className="font-pixel text-sm tracking-wide uppercase sm:text-base">{row.label}</span>
                <span className="text-sm opacity-80">
                  {/* Dar sütunda satır tirede kırılır, tarih ortadan bölünmez. */}
                  <time dateTime={row.startsAt} className="whitespace-nowrap">
                    {short(row.startsAt)}
                  </time>{' '}
                  – <span className="whitespace-nowrap">{short(row.endsAt)}</span>
                </span>
                {isNow && (
                  <span
                    className={`inline-flex items-center gap-1.5 font-pixel text-sm tracking-wider uppercase ${colors.now}`}
                  >
                    <Icon name="up" />
                    Şu an
                  </span>
                )}
                {!isNow && live && row.progress === 'done' && <span className="text-sm">Bitti</span>}
                {isNext && (
                  <span
                    className={`font-pixel text-sm tracking-wider uppercase ${tone === 'sky' ? colors.next : ''}`}
                  >
                    Sıradaki
                  </span>
                )}
              </div>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

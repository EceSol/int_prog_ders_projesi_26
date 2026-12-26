import { crc32 } from 'node:zlib';

/**
 * Örnek yarışmaların tarayıcıda oynanan küçük oyunları. Üçü aynı çekirdeği kullanır: 9 × 12 karelik alan,
 * ok tuşları ya da parmakla bir adım. Kuralları <canvas data-oyun> seçer. Dışarıdan hiçbir dosya istemezler.
 */
const SCRIPT = String.raw`'use strict';
const alan = document.querySelector('canvas');
const cizim = alan.getContext('2d');
const durum = document.querySelector('#durum');
const dugme = document.querySelector('button');
const EN = 9, BOY = 12, K = 40;
alan.width = EN * K;
alan.height = BOY * K;

const yakin = (a, b, uzaklik) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y)) <= uzaklik;
const rastgele = (n) => Math.floor(Math.random() * n);
function kare(x, y, renk) {
  cizim.fillStyle = renk;
  cizim.fillRect(x * K, y * K, K, K);
}
function daire(x, y, yaricap, renk) {
  cizim.fillStyle = renk;
  cizim.beginPath();
  cizim.arc((x + 0.5) * K, (y + 0.5) * K, yaricap * K, 0, 7);
  cizim.fill();
}

const OYUNLAR = {
  // Sokak lambaları sırayla yanar. Işığa yakalanmadan karşı kaldırıma geç.
  golge: {
    hedef: 4, ad: 'Geçilen sokak', zemin: '#16182b',
    kur() {
      this.lambalar = [];
      for (let y = 2; y < BOY - 1; y += 3)
        for (let x = 1; x < EN; x += 3) this.lambalar.push({ x, y, faz: rastgele(4) });
    },
    yanik: (lamba) => (sure * (0.7 + puan * 0.12) + lamba.faz) % 4 < 1.6,
    adim() {
      if (this.lambalar.some((l) => this.yanik(l) && yakin(l, oyuncu, 1))) return yakala('Işığa yakalandın.');
      if (oyuncu.y === 0) { kazan(); this.kur(); basa(); }
    },
    ciz() {
      for (let x = 0; x < EN; x++) { kare(x, 0, '#2f5d50'); kare(x, BOY - 1, '#33364f'); }
      for (const l of this.lambalar) {
        if (this.yanik(l)) { cizim.globalAlpha = 0.45; for (let i = -1; i < 2; i++) for (let j = -1; j < 2; j++) kare(l.x + i, l.y + j, '#f3cf6b'); cizim.globalAlpha = 1; }
        daire(l.x, l.y, 0.18, this.yanik(l) ? '#fff3c4' : '#6b6f8f');
      }
      daire(oyuncu.x, oyuncu.y, 0.3, '#9db4ff');
    },
  },
  // Deniz çekilince kabuklar ortaya çıkar. Su yükselmeden topla ve kumsala dön.
  gelgit: {
    hedef: 8, ad: 'Toplanan kabuk', zemin: '#d9bf8c',
    kur() { this.kabuk = { x: rastgele(EN), y: 1 + rastgele(BOY - 5) }; },
    kiyi: () => Math.round(4.5 + 4.5 * Math.sin(sure * 0.55)),
    adim() {
      if (oyuncu.y < this.kiyi()) return yakala('Su yükseldi, dalgaya kapıldın.');
      if (yakin(oyuncu, this.kabuk, 0)) { kazan(); this.kur(); }
    },
    ciz() {
      for (let x = 0; x < EN; x++) { kare(x, BOY - 1, '#7fa36b'); kare(x, BOY - 2, '#7fa36b'); }
      daire(this.kabuk.x, this.kabuk.y, 0.26, '#fff6ea');
      daire(this.kabuk.x, this.kabuk.y, 0.12, '#e58f7b');
      cizim.globalAlpha = 0.8;
      for (let y = 0; y < this.kiyi(); y++) for (let x = 0; x < EN; x++) kare(x, y, '#2b7f93');
      cizim.globalAlpha = 1;
      daire(oyuncu.x, oyuncu.y, 0.3, '#c8452f');
    },
  },
  // Tekneler sisin içinden kayalara iner. Işığını üstlerinde tut, yolu görsünler.
  sis: {
    hedef: 8, ad: 'Kurtarılan tekne', zemin: '#1d3b49',
    kur() { this.tekneler = []; this.sonraki = 0; },
    adim(gecen) {
      if (sure >= this.sonraki) {
        this.tekneler.push({ x: rastgele(EN), y: 0, isik: 0 });
        this.sonraki = sure + Math.max(2.4, 4.2 - puan * 0.2);
      }
      for (const t of this.tekneler) {
        t.y += gecen * 0.8;
        if (yakin(t, oyuncu, 1)) t.isik += gecen;
      }
      const kurtulan = this.tekneler.filter((t) => t.isik >= 1).length;
      const batan = this.tekneler.some((t) => t.isik < 1 && t.y >= BOY - 1.5);
      this.tekneler = this.tekneler.filter((t) => t.isik < 1 && t.y < BOY - 1.5);
      for (let i = 0; i < kurtulan; i++) kazan();
      if (batan) yakala('Bir tekne kayalara çarptı.', true);
    },
    ciz() {
      for (const t of this.tekneler) {
        daire(t.x, t.y, 0.3, '#f4efe2');
        cizim.fillStyle = '#e9a34e';
        cizim.fillRect(t.x * K, (t.y + 0.9) * K, K * Math.min(1, t.isik), 4);
      }
      cizim.fillStyle = 'rgba(190, 208, 214, 0.86)';
      cizim.beginPath();
      cizim.rect(0, 0, alan.width, alan.height);
      // Ters yönde çizilen daire sisin içinde ışık kadar bir delik açar.
      cizim.moveTo((oyuncu.x + 2.6) * K, (oyuncu.y + 0.5) * K);
      cizim.arc((oyuncu.x + 0.5) * K, (oyuncu.y + 0.5) * K, 2.1 * K, 2 * Math.PI, 0, true);
      cizim.fill();
      for (let x = 0; x < EN; x++) daire(x, BOY - 1, 0.45, '#4a5560');
      daire(oyuncu.x, oyuncu.y, 0.16, '#ffd66b');
    },
  },
};

const oyun = OYUNLAR[alan.dataset.oyun];
let oyuncu, sure, puan, can, acik = false, onceki = 0;

const basa = () => { oyuncu = { x: 4, y: BOY - 1 }; };
const yaz = (metin) => { durum.textContent = metin + ' ' + oyun.ad + ': ' + puan + '/' + oyun.hedef + ' · Can: ' + can; };
function bitir(metin) {
  acik = false;
  document.body.className = '';
  yaz(metin);
  dugme.textContent = 'Yeniden oyna';
  dugme.hidden = false;
}
function kazan() {
  if (!acik) return;
  puan += 1;
  if (puan >= oyun.hedef) bitir('Kazandın!'); else yaz('Güzel!');
}
function yakala(neden, yerindeKal) {
  if (!acik) return;
  can -= 1;
  if (!yerindeKal) basa();
  if (can <= 0) bitir(neden + ' Oyun bitti.'); else yaz(neden);
}
function basla() {
  puan = 0; can = 3; sure = 0;
  basa(); oyun.kur();
  acik = true; dugme.hidden = true;
  document.body.className = 'oynaniyor';
  yaz('');
}
function yuru(dx, dy) {
  if (!acik) return;
  oyuncu.x = Math.min(EN - 1, Math.max(0, oyuncu.x + dx));
  oyuncu.y = Math.min(BOY - 1, Math.max(0, oyuncu.y + dy));
}

const TUSLAR = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
addEventListener('keydown', (olay) => {
  if (!TUSLAR[olay.key]) return;
  olay.preventDefault();
  yuru(...TUSLAR[olay.key]);
});
// Dokunulan yer oyuncunun hangi yanındaysa o yöne bir adım atılır.
alan.addEventListener('pointerdown', (olay) => {
  const kutu = alan.getBoundingClientRect();
  const dx = ((olay.clientX - kutu.left) / kutu.width) * EN - oyuncu.x - 0.5;
  const dy = ((olay.clientY - kutu.top) / kutu.height) * BOY - oyuncu.y - 0.5;
  if (Math.abs(dx) > Math.abs(dy)) yuru(Math.sign(dx), 0); else yuru(0, Math.sign(dy));
});
dugme.addEventListener('click', () => { basla(); alan.focus(); });

function dongu(an) {
  const gecen = Math.min(0.1, (an - onceki) / 1000);
  onceki = an;
  if (acik) { sure += gecen; oyun.adim(gecen); }
  cizim.fillStyle = oyun.zemin;
  cizim.fillRect(0, 0, alan.width, alan.height);
  oyun.ciz();
  requestAnimationFrame(dongu);
}
basla();
acik = false; dugme.hidden = false;
document.body.className = '';
requestAnimationFrame(dongu);
`;

const STYLE = `* { box-sizing: border-box }
body { margin: 0; min-height: 100vh; display: grid; justify-items: center; align-content: center; gap: 8px; padding: 8px; background: #0f1420; color: #f2f4f8; font: 16px/1.4 system-ui, sans-serif; text-align: center }
h1 { margin: 0; font-size: 20px }
p { margin: 0 }
canvas { display: block; width: auto; max-width: 100%; height: auto; max-height: max(120px, calc(100vh - 190px)); border-radius: 8px; touch-action: none }
.oynaniyor h1, .oynaniyor .yardim { display: none }
.oynaniyor canvas { max-height: calc(100vh - 64px) }
button { min-height: 44px; padding: 0 20px; border: 0; border-radius: 8px; background: #ffd66b; color: #1b1d28; font: inherit; font-weight: 600 }
`;

export type DemoGame = 'golge' | 'gelgit' | 'sis';

const HELP: Record<DemoGame, string> = {
  golge: 'Lambalar sönükken ilerle, yeşil kaldırıma ulaş.',
  gelgit: 'Su çekilince kabukları topla, yükselince kumsala kaç.',
  sis: 'Işığını teknelerin üstünde tut, kayalara çarpmadan yolu bulsunlar.',
};

/** Sıkıştırmasız zip. Yalnızca buradaki birkaç küçük metin dosyası için; adlar ASCII'dir. */
function storedZip(entries: readonly (readonly [name: string, text: string])[]): Buffer {
  const parts: Buffer[] = [];
  const directory: Buffer[] = [];
  let offset = 0;
  for (const [fileName, text] of entries) {
    const name = Buffer.from(fileName);
    const data = Buffer.from(text);
    // Yerel başlık ile dizin kaydının ortak 26 baytı: sürüm, yöntem 0, tarih, CRC, boyutlar, ad uzunluğu.
    const common = Buffer.alloc(26);
    common.writeUInt16LE(20, 0);
    common.writeUInt16LE(0x21, 8); // 1 Ocak 1980
    common.writeUInt32LE(crc32(data), 10);
    common.writeUInt32LE(data.length, 14);
    common.writeUInt32LE(data.length, 18);
    common.writeUInt16LE(name.length, 22);
    parts.push(Buffer.from('PK\x03\x04', 'latin1'), common, name, data);
    const tail = Buffer.alloc(14);
    tail.writeUInt32LE(offset, 10);
    directory.push(Buffer.from('PK\x01\x02\x14\x00', 'latin1'), common, tail, name);
    offset += 30 + name.length + data.length;
  }
  const central = Buffer.concat(directory);
  const end = Buffer.alloc(22);
  end.write('PK\x05\x06', 'latin1');
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(central.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, central, end]);
}

/** Yüklenebilir bir HTML5 oyun zip'i. Başlıklar bu dosyadaki sabit örneklerdir, dışarıdan gelmez. */
export const demoGameZip = (game: DemoGame, title: string) =>
  storedZip([
    [
      'index.html',
      `<!doctype html>
<html lang="tr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<link rel="stylesheet" href="stil.css">
</head>
<body>
<h1>${title}</h1>
<p class="yardim">${HELP[game]} Ok tuşlarını kullan ya da gitmek istediğin yöne dokun.</p>
<canvas data-oyun="${game}" tabindex="0" aria-label="Oyun alanı"></canvas>
<p id="durum" role="status"></p>
<button type="button">Oyna</button>
<script src="oyun.js"></script>
</body>
</html>
`,
    ],
    ['oyun.js', SCRIPT],
    ['stil.css', STYLE],
  ]);

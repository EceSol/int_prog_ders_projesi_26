const TURKISH: Record<string, string> = {
  ç: 'c',
  ğ: 'g',
  ı: 'i',
  ö: 'o',
  ş: 's',
  ü: 'u',
  â: 'a',
  î: 'i',
  û: 'u',
};

/** Etkinlik adından adres önerir: "BAÜN Game Jam 2027" → "baun-game-jam-2027". */
export function slugify(name: string) {
  return (
    name
      .toLocaleLowerCase('tr')
      .replace(/[çğıöşüâîû]/g, (letter) => TURKISH[letter] ?? letter)
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 80)
      // Kesilen yerde tire kaldıysa o da atılır: slugSchema sondaki tireyi kabul etmez.
      .replace(/-+$/, '')
  );
}

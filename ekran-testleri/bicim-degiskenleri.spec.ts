import { expect, test } from './ortak.ts';

// 5241: adı yanlış yazılmış bir biçim değişkeni hata vermez, renk ve ölçü sessizce kaybolur (kayıt hatası siyah yazılıyordu).
// Derlenmiş biçim ve betik dosyalarının hepsi okunur: yedeksiz kullanılan her ad bir yerde tanımlı olmalıdır. Ad betikten de verilebilir.
// Yalnız bir kabın içinde tanımlı adın o kabın dışında kullanılmasını bu denetim görmez.
test.use({ hesap: 'ornek.yonetici' });

test('yedeksiz kullanılan her biçim değişkeni bir yerde tanımlıdır', async ({ page }, bilgi) => {
  test.skip(bilgi.project.name !== 'g1280', 'dosyalar her genişlikte aynıdır');
  test.setTimeout(120_000);
  const oku = async (yol: string): Promise<string> => {
    const c = await page.request.get(yol);
    expect(c.ok(), yol).toBe(true);
    return c.text();
  };
  // Dosyalar birbirini adıyla anar: ana sayfadan başlanır, adı geçen her dosya okunur.
  const okunan = new Map<string, string>([['/', await oku('/')]]);
  for (let sira = ['/']; sira.length > 0;) {
    const yeni = new Set(sira.flatMap((y) => [...okunan.get(y)!.matchAll(/(?:assets|\.)\/([\w.-]+\.(?:js|css))\b/g)].map((m) => `/assets/${m[1]!}`)).filter((y) => /-[\w-]{8}\.\w+$/.test(y) && !okunan.has(y)));
    sira = [...yeni];
    for (let i = 0; i < sira.length; i += 20) {
      for (const [y, metin] of await Promise.all(sira.slice(i, i + 20).map(async (y) => [y, await oku(y)] as const))) okunan.set(y, metin);
    }
  }
  const bicim = [...okunan].filter(([y]) => y.endsWith('.css'));
  const betik = [...okunan].filter(([y]) => y.endsWith('.js')).map(([, m]) => m).join('\n');
  expect(bicim.length, 'okunan biçim dosyası').toBeGreaterThan(50);
  const tanimli = new Set(bicim.flatMap(([, m]) => [...m.matchAll(/(?:^|[{;])\s*(--[\w-]+)\s*:|@property\s+(--[\w-]+)/g)].map((x) => x[1] ?? x[2])));
  for (const x of betik.matchAll(/["'`;\s](--[\w-]+)["'`]?\s*[:,\]]/g)) tanimli.add(x[1]);
  // Betik adı parçadan da kurar (`--on-ek-${ad}`): o ön ekle başlayan adlar tanımlı sayılır.
  const onEkler = [...new Set([...betik.matchAll(/(--[\w-]*\w-)\$\{/g)].map((x) => x[1]!))];
  expect(tanimli.has('--stop'), 'tasarım değişkenleri okundu').toBe(true);
  const bilinmeyen = bicim.flatMap(([y, m]) => [...m.matchAll(/var\(\s*(--[\w-]+)\s*\)/g)].filter((x) => !tanimli.has(x[1]) && !onEkler.some((o) => x[1]!.startsWith(o))).map((x) => `${x[1]!} (${y})`));
  expect([...new Set(bilinmeyen)].sort()).toEqual([]);
});

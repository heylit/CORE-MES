import type { Page } from '@playwright/test';
import { expect, test } from './ortak.ts';

// Sayfanın stili o sayfadan çıkınca kalkmaz: iki sayfa aynı sınıf adını kullanırsa görünüm, sayfaların açılış sırasına göre bozulur.
// Her sayfa önce doğrudan, sonra ötekilerin hepsi gezilmişken açılır; aynı sınıfı taşıyan öğenin stili ikisinde aynı olmalıdır.
test.use({ hesap: 'ornek.yonetici' });

const SAYFALAR = [
  '/', '/kalite-merkezi', '/personel/sistem-yetkileri', '/ayarlar?bolum=yetki&konu=kisiler', '/akis', '/sevkiyat', '/uretim-emirleri',
  '/malzemeler', '/malzemeler/toplu', '/bildirim-merkezi/yonetim',
];
// Ölçüye ve veriye bağlı olmayan değerler; canlandırılan gölge her an değişir, sayılmaz.
const DEGERLER = [
  'display', 'position', 'rowGap', 'columnGap', 'paddingTop', 'paddingLeft', 'borderTopWidth', 'borderTopLeftRadius', 'boxShadow', 'fontSize', 'fontWeight', 'textAlign',
  'flexWrap', 'justifyContent', 'alignItems',
] as const;

// Aynı yerdeki aynı sınıflı öğelerin gördüğü değerler; satırdan satıra değişebilir.
type Olcum = Record<string, string[]>;
async function olc(page: Page, yol: string): Promise<Olcum> {
  const oku = () => page.evaluate((degerler) => {
    const o: Record<string, Set<string>> = {};
    for (const e of document.querySelectorAll('main [class*="tc-"]')) {
      const s = getComputedStyle(e);
      const ek = [...e.attributes].filter((a) => a.name.startsWith('data-') || a.name.startsWith('aria-') || a.name === 'disabled').map((a) => (/^(?:data-(?:ton|durum|kip|acik|kaydir)|aria-(?:selected|pressed|current))$/.test(a.name) ? `${a.name}=${a.value}` : '')).join('');
      const ust = e.parentElement?.getAttribute('class') ?? '';
      (o[`${ust} > ${e.tagName}.${e.getAttribute('class') ?? ''}${ek}`] ??= new Set()).add(degerler.map((d) => (d === 'boxShadow' && s.animationName !== 'none' ? '' : s[d])).join(' | '));
    }
    return Object.fromEntries(Object.entries(o).map(([k, v]) => [k, [...v].sort()]));
  }, DEGERLER);
  // Veri gelene kadar öğe sayısı değişir; art arda iki okuma aynıysa sayfa durmuştur.
  let once = await oku();
  await expect.poll(async () => {
    const simdi = await oku();
    const ayni = Object.keys(simdi).length > 3 && JSON.stringify(simdi) === JSON.stringify(once);
    once = simdi;
    return ayni;
  }, { message: yol, intervals: [300], timeout: 15_000 }).toBe(true);
  return once;
}
const icerdenGit = (page: Page, yol: string) => page.evaluate((y) => { history.pushState(null, '', y); dispatchEvent(new PopStateEvent('popstate')); }, yol);

test('sayfa, başka sayfalar gezildikten sonra da doğrudan açıldığı gibi görünür (5461)', async ({ page }, bilgi) => {
  test.skip(bilgi.project.name !== 'g1280', 'sınıf adları genişliğe bağlı değil');
  test.setTimeout(100_000);
  const dogrudan: Olcum[] = [];
  for (const yol of SAYFALAR) { await page.goto(yol); dogrudan.push(await olc(page, yol)); }
  for (const yol of SAYFALAR) { await icerdenGit(page, yol); await olc(page, yol); }
  const farklar: string[] = [];
  let ortak = 0;
  for (const [i, yol] of SAYFALAR.entries()) {
    await icerdenGit(page, yol);
    const sonra = await olc(page, yol);
    for (const [oge, degerler] of Object.entries(dogrudan[i]!)) {
      const gezince = sonra[oge];
      if (gezince === undefined) continue;
      ortak += 1;
      if (!gezince.some((d) => degerler.includes(d))) farklar.push(`${yol} ${oge}\n  doğrudan: ${degerler.join(' ;; ')}\n  gezince:  ${gezince.join(' ;; ')}`);
    }
  }
  expect(ortak).toBeGreaterThan(200);
  expect(farklar).toEqual([]);
});

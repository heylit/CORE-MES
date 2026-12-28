import { expect, panelKapali, test, yazi130 } from './ortak.ts';
import type { Locator, Page } from '@playwright/test';

// 4696: iş kartında uzun değer yerini bozmaz: emir no bölünmez, değerler kesilmez, birbirine binmez;
// uzun parça adı en çok iki satıra iner. Paket ve adım durumu tarayıcıda uydurulur (ORN- sentetik); yazma gitmez.
type Veri = 'olagan' | 'uzun';
const paket = (veri: Veri) => ({
  id: 'ekran-serit-99300', no: veri === 'uzun' ? 'ORN-010102_2026-26-11-031-EK-02' : 'ORN-010102_2026-26-11-031', opType: 'cnc', st: {},
  partNo: 'ORN-MM-00007', part: veri === 'uzun' ? 'ORN MEKANİK ÜRETİM PARÇASI (MALZEMELİ, ISIL İŞLEMLİ) 1001' : 'ORN MEKANİK ÜRETİM (MALZEMELİ) 1001',
  proje: veri === 'uzun' ? 'ORN-DENEME-PROJESI-UZUN-ADI' : 'ORN-DENEME-PROJESI', rev: veri === 'uzun' ? 'Rev 01' : 'B',
  op: veri === 'uzun' ? 'Op 60 · Tornalama, delik delme ve kılavuz çekme' : 'Op 60 · Tornalama ve delik delme',
  machine: 'ORN-TORNA-1', mc: 'ORN-CNC-02', target: 15, cycle: 30,
  due: '2026-12-31', priority: 'normal', material: '', note: '', files: [], primary: null, plan: [], steps: [], tmi: { emirId: 9904, isEmriId: 99300, opNo: 60 },
  status: 'published', version: 1, dirty: false, createdAt: 1, updatedAt: 2, publishedAt: 2, by: 'Ekran',
});

async function kur(page: Page, veri: Veri): Promise<void> {
  await page.route(/\/api\/arkon\/belgeler\/pkgs(\?.*)?$/, (r) => r.fulfill({ json: { belgeler: [{ kimlik: 'ekran-serit-99300', surum: 1, govde: paket(veri) }] } }));
  await page.route('**/api/adimli-emirler/9904/adim-durumu/terminal', (r) => r.fulfill({ json: { emirId: 9904, adimlar: [
    { isEmriId: 99300, opNo: 60, ad: 'Tornalama', statu: 'baslayabilir', elle: false, yuzde: 0, nedenler: [], tedarik: [] },
  ] } }));
  await page.route('**/api/adimli-emirler/9904/hazirlik', (r) => r.fulfill({ json: { maddeler: [], muafiyetler: [], isEmirleri: [] } }));
  await page.route('**/api/uretim-emirleri/9904*', (r) => r.fulfill({ json: { adimlar: [] } }));
  await page.route('**/api/arkon/is-emirleri/*/sahne', (r) => r.fulfill({ json: { sahne: null } }));
  await page.route('**/api/arkon/is-emirleri/*/talimat-medyasi', (r) => r.fulfill({ json: { adimlar: [] } }));
  await page.route('**/api/uretim-emirleri/*/hatali-kayitlari/iptal-adayi*', (r) => r.fulfill({ json: { kayit: null, engel: null, bitis: null } }));
}

async function kartAc(page: Page, genislik: number, veri: Veri, buyuk: boolean, ac: (yol: string) => Promise<void>): Promise<Locator> {
  await page.setViewportSize({ width: genislik, height: 800 });
  await kur(page, veri);
  // Yazı boyu kullanıcı ayarından sayfa açılırken gelir; ölçüm ondan sonra yapılır.
  if (buyuk) await yazi130(page);
  await ac('/uretim-terminali');
  const kart = page.getByRole('region', { name: 'Aktif iş emri' });
  await expect(kart).toContainText('Tornalama', { timeout: 15_000 });
  return kart;
}

const satirSay = (e: Element) => { const r = document.createRange(); r.selectNodeContents(e); return new Set([...r.getClientRects()].filter((k) => k.width > 1).map((k) => Math.round(k.top / 4))).size; };

async function kesilmez(kart: Locator): Promise<void> {
  await expect(async () => {
    const olcu = await kart.evaluate((k) => {
      const dis = k.getBoundingClientRect();
      const l = [...k.querySelectorAll<HTMLElement>('.tc-ie-ad > b, .tc-ie-kimlik > *')].map((e) => {
        // Dokunma alanını büyüten ::after kutudan taşar (scrollWidth onu sayar); yazının kendisi ölçülür.
        const y = document.createRange(); y.selectNodeContents(e);
        return { ad: (e.textContent ?? '').trim(), yatay: y.getBoundingClientRect().right - e.getBoundingClientRect().right, r: e.getBoundingClientRect() };
      });
      return {
        tasan: l.filter((x) => x.yatay > 1 || x.r.right > dis.right + 1 || x.r.bottom > dis.bottom + 1).map((x) => x.ad),
        binen: l.flatMap((a, i) => l.slice(i + 1).filter((b) => a.r.left < b.r.right - 1 && b.r.left < a.r.right - 1 && a.r.top < b.r.bottom - 1 && b.r.top < a.r.bottom - 1).map((b) => `${a.ad} / ${b.ad}`)),
      };
    });
    expect(olcu).toEqual({ tasan: [], binen: [] });
  }).toPass({ timeout: 10_000 });
}

test.describe('iş kartı', () => {
  test.use({ hesap: 'ornek.operator1' });
  const durumlar: { genislik: number; veri: Veri; buyuk: boolean }[] = [
    { genislik: 768, veri: 'olagan', buyuk: false },
    { genislik: 768, veri: 'uzun', buyuk: true },
    { genislik: 1024, veri: 'olagan', buyuk: false },
    { genislik: 1180, veri: 'olagan', buyuk: false },
    { genislik: 1280, veri: 'olagan', buyuk: false },
    { genislik: 1440, veri: 'olagan', buyuk: false },
    { genislik: 1280, veri: 'olagan', buyuk: true },
    { genislik: 1280, veri: 'uzun', buyuk: false },
  ];
  for (const d of durumlar) {
    test(`${String(d.genislik)} genişlikte ${d.veri} veride${d.buyuk ? ' %130 yazıda' : ''} değer, kod ve etiket kesilmez`, async ({ page, ac }, bilgi) => {
      test.skip(bilgi.project.name !== 'g1280', 'genişliği test kurar');
      const kart = await kartAc(page, d.genislik, d.veri, d.buyuk, ac);
      await kesilmez(kart);
      expect(await kart.locator('.tc-ie-kimlik h2').evaluate(satirSay), 'emir no bölünüyor').toBe(1);
      expect(await kart.locator('.tc-ie-ad > b').evaluate((e) => e.getBoundingClientRect().height / parseFloat(getComputedStyle(e).lineHeight)), 'parça adı').toBeLessThanOrEqual(2.1);
      // Menü açık dar tablette uzayan kart tuş sütununu ezmez.
      const binen = await page.locator('.tc-ie-eylemler button').evaluateAll((l) => {
        const k = l.map((e) => ({ ad: (e.textContent ?? '').trim(), r: e.getBoundingClientRect() })).filter(({ r }) => r.height > 0);
        return k.flatMap((a, i) => k.slice(i + 1).filter((b) => a.r.left < b.r.right - 1 && b.r.left < a.r.right - 1 && a.r.top < b.r.bottom - 1 && b.r.top < a.r.bottom - 1).map((b) => `${a.ad} / ${b.ad}`));
      });
      expect(binen, 'tuşlar üst üste biniyor').toEqual([]);
      if (d.veri === 'uzun') { await expect(kart).toContainText('Rev 01'); await expect(kart).not.toContainText('Rev Rev'); }
    });
  }

  // Adlar kartın içinde düğmedir ama kart düğme değildir (iç içe düğme olmaz).
  test('kart düğme değildir; operasyon İş ayrıntısını Rota sekmesinde açar', async ({ page, ac }, bilgi) => {
    test.skip(bilgi.project.name !== 'g1280', 'genişliği test kurar');
    await panelKapali(page);
    const kart = await kartAc(page, 1280, 'olagan', false, ac);
    await expect(kart.locator('button button')).toHaveCount(0);
    await kart.getByRole('button', { name: /^Operasyon .* · rotayı aç$/ }).click();
    await expect(page.getByRole('dialog', { name: /^İş ayrıntısı · / }).getByRole('tab', { name: /Rota/ })).toHaveAttribute('aria-selected', 'true');
  });
});

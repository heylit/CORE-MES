import type { Page } from '@playwright/test';
import { expect, tasmaOlc, test, yazi130 } from './ortak.ts';
import { sahteTerminal } from './sahte-terminal.ts';

// 5251: terminaldeki OEE parçaları asıl sunucudan okunur; örnek paket tarayıcıda uydurulur (ORN- sentetik).
test.use({ hesap: 'ornek.operator1' });

const OLCU = { planliDk: 450, calismaDk: 390, kullanilabilirlik: 0.8667, performans: 0.923, kalite: 0.8889, oee: 0.7111, saglam: 80, hurda: 10, kararBekleyen: 0, vardiyasiz: false };
const DEGERLER = ['%71', '%87', '%92', '%89'];
const okunan = (page: Page) => page.evaluate(() => [document.querySelector('.tc-ay1-oee-deger')?.textContent, ...[...document.querySelectorAll('.tc-ay1-oee-liste li b')].map((b) => b.textContent)]);
async function hesaptan(page: Page, ad: string): Promise<void> {
  await page.getByRole('button', { name: 'Hesap' }).click();
  await page.getByRole('menuitem', { name: ad }).click();
}
async function terminal(page: Page, ac: (yol: string) => Promise<void>): Promise<void> {
  await page.addInitScript(() => { localStorage.setItem('arkon:station', JSON.stringify('ORN-TORNA-1')); });
  await ac('/uretim-terminali');
}
// Terminal defteri de uydurulur: başka testin bastığı sayım aynı istasyonun defterinde kalır.
const defter = (page: Page, satirlar: object[]) => page.route(/\/api\/arkon\/kayitlar\/counts\?/, (r) => r.fulfill({ json: { okumaAni: Date.now(), satirlar } }));

for (const buyuk of [false, true]) {
  test(`Analiz paneli sunucunun oranını, süresini ve adedini yazar, taşmaz${buyuk ? ' (%130 yazı)' : ''}`, async ({ page, ac }, bilgi) => {
    test.skip(bilgi.project.name === 'g1280', 'Analiz paneli dar düzendedir');
    if (buyuk) await yazi130(page);
    await page.route('**/api/oee/terminal?*', (r) => r.fulfill({ json: OLCU }));
    await terminal(page, ac);
    await hesaptan(page, 'Analiz');
    await expect.poll(() => okunan(page)).toEqual(DEGERLER);
    const kutu = page.locator('.tc-ay1-olcut');
    await expect(kutu.first()).toContainText('10 hurda ve red');
    // Kutular yarım sütunu doldurur: sayaç göstergesinin dar ölçüsünü almaz.
    const [k, yer] = [(await kutu.first().boundingBox())!, (await page.locator('.tc-ay1-gostergeler').boundingBox())!];
    expect(k.width).toBeGreaterThan(yer.width * 0.4);
    const t = await tasmaOlc(page);
    expect(t.belge).toBe(0);
  });
}

test('panel asıl sunucunun cevabını yazar', async ({ page, ac }, bilgi) => {
  test.skip(bilgi.project.name === 'g1280', 'Analiz paneli dar düzendedir');
  await terminal(page, ac);
  const gelen = page.waitForResponse((r) => r.url().includes('/api/oee/terminal?'));
  await hesaptan(page, 'Analiz');
  const c = await gelen;
  expect(c.status()).toBe(200);
  const o = await c.json() as typeof OLCU;
  const yaz = (v: number | null) => (v === null ? '—' : v > 0 && v < 0.005 ? '<%1' : `%${String(Math.round(v * 100))}`);
  await expect.poll(() => okunan(page)).toEqual([o.oee, o.kullanilabilirlik, o.performans, o.kalite].map(yaz));
});

test('vardiya özeti aynı oranları yazar', async ({ page, ac }) => {
  await page.route('**/api/oee/terminal?*', (r) => r.fulfill({ json: OLCU }));
  await terminal(page, ac);
  await hesaptan(page, 'Vardiya özeti ve devir');
  await expect(page.getByRole('dialog')).toContainText('OEE %71 · kullanılabilirlik %87, performans %92, kalite %89.');
  // Başlık, kutular ve not birbirine yapışmaz.
  const aralar = await page.getByRole('dialog').locator('.tc-ay1-soluk + .tc-ay1-vardiya, .tc-ay1-vardiya + .tc-ay1-ekip, .tc-ay1-ekip + *').evaluateAll((l) => l.map((e) => e.getBoundingClientRect().top - e.previousElementSibling!.getBoundingClientRect().bottom));
  expect(aralar).toHaveLength(3);
  expect(Math.min(...aralar)).toBeGreaterThanOrEqual(8);
});

// Beklenen adet bilinmiyorken yüzde ve çubuk çizilmez; nedeni kutuya sığar.
for (const buyuk of [false, true]) {
  test(`ekip hedefi bilinmiyorsa nedenini yazar, taşmaz${buyuk ? ' (%130 yazı)' : ''}`, async ({ page, ac }) => {
    if (buyuk) await yazi130(page);
    await defter(page, []);
    let cevap: object | null = { ...OLCU, saglam: 0, performans: 0, kalite: 0, oee: 0 };
    await page.route('**/api/oee/terminal?*', (r) => (cevap === null ? r.fulfill({ status: 503, json: { kod: 'HATA', mesaj: 'ORN deneme' } }) : r.fulfill({ json: cevap })));
    for (const [c, neden] of [[cevap, 'Bu vardiyada iyi parça yok'], [OLCU, 'Sayımlar terminalden girilmemiş; hedef hesaplanamıyor'], [{ ...OLCU, planliDk: null, kullanilabilirlik: null, performans: null, oee: null }, 'Planlı süre yok'], [null, 'Planlı süre okunmadı']] as const) {
      cevap = c;
      await terminal(page, ac);
      await hesaptan(page, 'Vardiya özeti ve devir');
      const kutu = page.getByRole('dialog').locator('.tc-ay1-ekip');
      await expect(kutu).toHaveText(`Ekip hedefi—${neden}`);
      await expect(kutu.locator('.tc-ay2-cubuk')).toHaveCount(0);
      expect(await kutu.evaluate((e) => e.scrollWidth - e.clientWidth), neden).toBeLessThanOrEqual(0);
      expect((await tasmaOlc(page)).belge).toBe(0);
    }
  });
}

// Terminalde sayılan işin çevrimi (30 sn) bilinir: 450 dakikada 900 beklenir, 640 sağlam %71'dir; tek işte OEE ile aynı sayıdır.
test('ekip hedefi bilinince yüzdeyi yazar, Analiz planlı hızı söyler', async ({ page, ac }) => {
  await page.route('**/api/oee/terminal?*', (r) => r.fulfill({ json: { ...OLCU, saglam: 640, hurda: 80 } }));
  await sahteTerminal(page);
  await defter(page, [{ id: 1, at: Date.now(), machine: 'ORN-TORNA-1', orderNo: 'UE-ORN-MALZEME', pkgId: 'orn-paket', kind: 'good', delta: 10, planMs: 30_000 }]);
  await ac('/uretim-terminali');
  await hesaptan(page, 'Vardiya özeti ve devir');
  const kutu = page.getByRole('dialog').locator('.tc-ay1-ekip');
  await expect(kutu).toContainText('Ekip hedefi%71');
  await expect(kutu.getByRole('img', { name: 'Ekip hedefi yüzde 71' })).toBeVisible();
  if (test.info().project.name === 'g1280') return;
  await page.getByRole('dialog').getByRole('button', { name: 'Kapat' }).first().click();
  await hesaptan(page, 'Analiz');
  await expect(page.locator('.tc-ay1-olcut').first()).toContainText('Planlı hızın %29 altında');
});

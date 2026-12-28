import { expect, panelKapali, test } from './ortak.ts';
import type { Page } from '@playwright/test';

// 4212: eksikle gönderilen iş terminalde "Eksikle gönderildi" işaretiyle görünür. Geniş düzende iş, bilgi panelinin "Sıradaki işler"
// satırındadır; işaretin yazısı kesilmez. Paket tarayıcıda uydurulur (ORN- sentetik); yazma gitmez.
const paket = {
  id: 'ekran-eksikle-99400', no: 'ORN-UE-4212', opType: 'cnc', st: {}, partNo: 'ORN-MM-00007', part: 'ORN MEKANİK ÜRETİM PARÇASI (MALZEMELİ) 1001',
  rev: 'B', op: 'Op 60 · Tornalama ve delik delme', machine: 'ORN-TORNA-1', mc: 'ORN-CNC-02', target: 15, cycle: 30,
  due: '2026-12-31', priority: 'normal', material: '', note: '', files: [], primary: null, plan: [], steps: [], tmi: { emirId: 9905, isEmriId: 99400, opNo: 60 },
  status: 'published', version: 1, dirty: false, createdAt: 1, updatedAt: 2, publishedAt: 2, by: 'Ekran',
  history: [{ v: 1, rev: 'B', at: 2, by: 'Ekran', st: 'ORN-TORNA-1', eksikle: { m: ['Ana teknik resim seçildi'], g: 'ORN gerekçe' }, eksikleAt: 2 }],
};

async function kur(page: Page): Promise<void> {
  await page.route(/\/api\/arkon\/belgeler\/pkgs(\?.*)?$/, (r) => r.fulfill({ json: { belgeler: [{ kimlik: paket.id, surum: 1, govde: paket }] } }));
  await page.route('**/api/adimli-emirler/9905/adim-durumu/terminal', (r) => r.fulfill({ json: { emirId: 9905, adimlar: [
    { isEmriId: 99400, opNo: 60, ad: 'Tornalama', statu: 'baslayabilir', elle: false, yuzde: 0, nedenler: [], tedarik: [] },
  ] } }));
  await page.route('**/api/adimli-emirler/9905/hazirlik', (r) => r.fulfill({ json: { maddeler: [], muafiyetler: [], isEmirleri: [] } }));
  await page.route('**/api/uretim-emirleri/9905*', (r) => r.fulfill({ json: { adimlar: [] } }));
  await page.route('**/api/arkon/is-emirleri/*/sahne', (r) => r.fulfill({ json: { sahne: null } }));
  await page.route('**/api/arkon/is-emirleri/*/talimat-medyasi', (r) => r.fulfill({ json: { adimlar: [] } }));
  await page.route('**/api/uretim-emirleri/*/hatali-kayitlari/iptal-adayi*', (r) => r.fulfill({ json: { kayit: null, engel: null, bitis: null } }));
}

test.describe('4212 eksikle gönderildi işareti', () => {
  test.use({ hesap: 'ornek.operator1' });
  // 4637 F: genişte sıra şeridi yok; işaret İşler penceresindeki iş tablosunda.
  test('genişte İşler penceresinde işaret tam görünür, yazısı kesilmez', async ({ page, ag, ac }, bilgi) => {
    test.skip(bilgi.project.name !== 'g1280', 'rıhtım geniş düzende; dar düzende işaret İşler sekmesindeki listede (birim testi)');
    await kur(page);
    await panelKapali(page);
    await ac('/uretim-terminali');
    await page.getByRole('navigation', { name: 'Açılır sekmeler' }).getByRole('button', { name: /^Sıradaki/ }).click({ timeout: 15_000 });
    const isaret = page.getByRole('dialog', { name: /^İş ayrıntısı/ }).locator('.tc-ay1-etiket', { hasText: 'Eksikle gönderildi' }).first();
    await expect(isaret).toBeVisible({ timeout: 15_000 });
    expect(await isaret.evaluate((x) => x.scrollWidth - x.clientWidth)).toBeLessThanOrEqual(0);
    const klasor = process.env['TMIV2_EKRAN_GORUNTU']?.trim();
    if (klasor) await page.screenshot({ path: `${klasor}/eksikle-${bilgi.project.name}.png` });
    expect(ag.hatalar).toEqual([]);
    expect(ag.yazmalar.filter((y) => !y.includes('/arkon/iletiler'))).toEqual([]);
  });
});

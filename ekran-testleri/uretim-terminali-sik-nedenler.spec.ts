import { expect, test } from './ortak.ts';
import { writeFileSync } from 'node:fs';
import { tasmaOlc } from './tasma.ts';
import type { Page } from '@playwright/test';

// 4870 T2: Hatalı penceresinde istasyonun sık nedenleri önde, kalanı "Diğer nedenler" altında; sıklık okunamazsa bütün nedenler görünür.
// Paket ve sonuç tarayıcıda uydurulur (ORN- sentetik); yazma gitmez.
const paket = {
  id: 'ekran-sik-neden-99601', no: 'UE-ORN-SIK', opType: 'cnc', st: {}, partNo: 'ORN-PRC-6', part: 'ORN burç', rev: 'A', op: 'Op 10 · Tornalama',
  machine: 'ORN-TORNA-1', target: 30, cycle: 30, due: '2026-12-31', priority: 'normal', material: '', note: '', files: [], primary: null, plan: [], steps: [],
  tmi: { emirId: 9961, isEmriId: 99601, opNo: 10, hatali: 0, saglam: 5 },
  seq: 1, status: 'published', version: 1, dirty: false, createdAt: 1, updatedAt: 2, publishedAt: 2, by: 'Ekran',
};
const sonuc = { id: paket.id, no: paket.no, state: 'running', good: 5, scrap: 0, meas: {}, pins: [], at: 1 };

async function kur(page: Page): Promise<void> {
  await page.route(/\/api\/arkon\/belgeler\/pkgs(\?.*)?$/, (r) => r.fulfill({ json: { belgeler: [{ kimlik: paket.id, surum: 1, govde: paket }] } }));
  await page.route(/\/api\/arkon\/belgeler\/results(\?.*)?$/, (r) => r.fulfill({ json: { belgeler: [{ kimlik: paket.id, surum: 1, govde: sonuc }] } }));
  await page.route('**/api/arkon/kayitlar/*/ekle', (r) => r.fulfill({ json: { eklenen: 0 } }));
  await page.route(/\/api\/arkon\/belgeler\/results\/.*\/yaz$/, (r) => r.fulfill({ json: { sonuc: 'yazildi', surum: 2 } }));
  await page.route('**/api/uretim-emirleri/*/hatali-kayitlari/iptal-adayi*', (r) => r.fulfill({ json: { kayit: null, engel: null, bitis: null } }));
}

async function hataliAc(page: Page) {
  const hatali = page.getByRole('region', { name: 'Üretim Terminali' }).getByRole('button', { name: 'Hatalı', exact: true });
  await expect(hatali).toBeEnabled({ timeout: 15_000 });
  await hatali.click();
  return page.getByRole('dialog', { name: 'Hatalı parça' }).getByRole('radiogroup', { name: 'Hata nedeni' });
}

test.describe('sık nedenler önde (4870 T2)', () => {
  test.use({ hesap: 'ornek.operator1' });
  test('sık nedenler önde ve seçili değil; kalanlar tek dokunuşla açılır, hiçbiri kaybolmaz', async ({ page, ac }, bilgi) => {
    // Sayım düzeltme yetkisi kapalı operatör: neden seçimi yetkiye bağlı değildir.
    await page.route(/\/api\/arkon\/belgeler\/kv\/perms(\?.*)?$/, (r) => r.fulfill({ json: { belge: { surum: 1, govde: { v: { operator: ['page.op', 'prod.run', 'logi.req'] } } } } }));
    let sikligi = true;
    await page.route('**/api/uretim-emirleri/sik-nedenler*', (r) => (sikligi
      ? r.fulfill({ json: { durus: [], hatali: [{ kod: 'H-05', kayit: 6 }, { kod: 'H-08', kayit: 3 }] } })
      : r.fulfill({ status: 500, json: { kod: 'BEKLENMEYEN', mesaj: 'okunamadı' } })));
    await kur(page);
    const cevap = page.waitForResponse('**/api/uretim-emirleri/sik-nedenler*');
    await ac('/uretim-terminali');
    await cevap;
    const nedenler = await hataliAc(page);
    await expect(nedenler.getByText('Bu istasyonda sık seçilen')).toBeVisible();
    await expect(nedenler.getByRole('radio')).toHaveCount(2);
    await expect(nedenler.getByRole('radio').first()).toContainText('H-05');
    await expect(nedenler.getByRole('radio', { checked: true })).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), 'yatay kayma').toBeLessThanOrEqual(0);
    const klasor = process.env['TMIV2_EKRAN_GORUNTU']?.trim();
    if (klasor) {
      const ad = `${klasor}/${bilgi.project.name.slice(1)}-yetkisiz-1-sik-nedenler`;
      await page.screenshot({ path: `${ad}.png` });
      writeFileSync(`${ad}.tasma.json`, JSON.stringify(await tasmaOlc(page)));
    }
    const diger = nedenler.getByRole('button', { name: /^Diğer nedenler \(\d+\)$/ });
    const kalan = Number(/\((\d+)\)/.exec(await diger.innerText())?.[1]);
    await diger.click();
    await expect(nedenler.getByRole('radio')).toHaveCount(2 + kalan);

    sikligi = false;
    await page.reload();
    const hepsi = await hataliAc(page);
    await expect(hepsi.getByRole('radio')).toHaveCount(2 + kalan);
    await expect(hepsi.getByRole('button', { name: /^Diğer nedenler/ })).toHaveCount(0);
  });
});

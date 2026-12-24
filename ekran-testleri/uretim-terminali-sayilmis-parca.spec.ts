import { expect, test } from './ortak.ts';
import type { Page } from '@playwright/test';

// 4870: sayılmış parçayı ayırmak sayımı düşürür; sayım düzeltme yetkisi kapatılmış operatör seçeneği kapalı ve nedeniyle görür.
// Paket ve sonuç tarayıcıda uydurulur (ORN- sentetik); yazma gitmez.
const paket = {
  id: 'ekran-sayilmis-99600', no: 'UE-ORN-SAY', opType: 'cnc', st: {}, partNo: 'ORN-PRC-6', part: 'ORN burç', rev: 'A', op: 'Op 10 · Tornalama',
  machine: 'ORN-TORNA-1', target: 30, cycle: 30, due: '2026-12-31', priority: 'normal', material: '', note: '', files: [], primary: null, plan: [], steps: [],
  tmi: { emirId: 9960, isEmriId: 99600, opNo: 10, hatali: 0, saglam: 5 },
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

test.describe('sayılmış parçayı ayırma, düzeltme yetkisi yok (4870)', () => {
  test.use({ hesap: 'ornek.operator1' });
  test('"İyi sayılmıştı" kapalıdır ve nedeni yazar', async ({ page, ac }, bilgi) => {
    await page.route(/\/api\/arkon\/belgeler\/kv\/perms(\?.*)?$/, (r) => r.fulfill({ json: { belge: { surum: 1, govde: { v: { operator: ['page.op', 'prod.run', 'logi.req'] } } } } }));
    await kur(page);
    await ac('/uretim-terminali');
    const hatali = page.getByRole('region', { name: 'Üretim Terminali' }).getByRole('button', { name: 'Hatalı', exact: true });
    await expect(hatali).toBeEnabled({ timeout: 15_000 });
    await hatali.click();
    const p = page.getByRole('dialog', { name: 'Hatalı parça' });
    const sayilmis = p.getByRole('radio', { name: /İyi sayılmıştı/ });
    await expect(sayilmis).toBeDisabled();
    await expect(sayilmis).toContainText('Sayım düzeltme yetkin yok');
    await expect(p.getByRole('radio', { name: /Henüz sayılmadı/ })).toBeChecked();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), 'yatay kayma').toBeLessThanOrEqual(0);
    const klasor = process.env['TMIV2_EKRAN_GORUNTU']?.trim();
    if (klasor) await page.screenshot({ path: `${klasor}/${bilgi.project.name.slice(1)}-yetkisiz-1-hatali.png` });
  });
});

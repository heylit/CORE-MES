import type { Page, Route } from '@playwright/test';
import { expect, tasmaOlc, test } from './ortak.ts';

// Kart 5291 (karar b, yalnız uyarsın): personel ve yetkinlik kısıtı açıkken plan iki istasyonu tek bilen kişiye aynı saatte iki iş verirse Kokpit'in
// araç satırında "Aynı kişi iki işte" çıkar; basınca saat, işler ve kişi yazar, satır işi planda gösterir. Hiçbir şey yazılmaz. Çalışma ağ
// katmanında uydurmadır (page.route, ORN- veri); saat sabittir.
test.use({ hesap: 'ornek.yonetici' });

const is = (S: number, C: number) => ({ S, C });
const calisma = (b: { S: number; C: number }, kapali: string[]) => ({
  surum: 2, dataVer: 3, w: { dondurma: 4 }, locks: {}, down: [], ekMesai: [], kapali, kisitSurum: 2,
  D: {
    meta: { baslangic: '2026-10-19' },
    siparisler: ['S1', 'S2'].map((id, i) => ({ id, urun: `U${String(i + 1)}`, adet: 6, termin: '2026-10-23 17:00' })),
    urunler: [1, 2].map((n) => ({ id: `U${String(n)}`, ad: `ORN-Deneme burc ${String(n)}`, rota: [{ k: 'a1', ad: n === 1 ? 'Torna' : 'Freze', tezgahlar: [{ id: `M${String(n)}`, cevrim: 60 }] }] })),
    tezgahlar: [{ id: 'M1', kod: 'ORN-T1', ad: 'Deneme torna', grup: 'G1', opOran: 1 }, { id: 'M2', kod: 'ORN-F1', ad: 'Deneme freze', grup: 'G2', opOran: 1 }],
    personel: [{ id: '1', ad: 'ORN Ali', vardiya: '1', gruplar: ['G1', 'G2'] }, { id: '2', ad: 'ORN Veli', vardiya: '1', gruplar: ['G3'] }],
    vardiyalar: [{ id: '1', bas: '08:00', bit: '18:00', molalar: [] }],
    calismaGunleri: { pzt: ['1'], sal: ['1'], car: ['1'], per: ['1'], cum: ['1'], cmt: ['1'], paz: [] },
  },
  plan: { dataVer: 3, ops: { 'S1.a1': { job: 'S1', m: 'M1', ...is(11, 14) }, 'S2.a1': { job: 'S2', m: 'M2', ...b } }, warn: [], ozet: { wT: 0, T: 0, late: 0 }, J: { S1: { C: 14, T: 0 }, S2: { C: b.C, T: 0 } } },
});
const json = (r: Route, v: unknown) => r.fulfill({ json: v });
async function kokpitAc(page: Page, ac: (yol: string) => Promise<void>, b: { S: number; C: number }, kapali: string[] = []) {
  const yazilan: string[] = [];
  await page.route('**/api/plan/planlama-calismasi/duzenleyen', (r) => json(r, { kisiId: null, kisi: null, zaman: null, surum: null }));
  await page.route('**/api/plan/planlama-calismasi/gonderme-onizlemesi', (r) => json(r, { kapali: [], kilitYetkisi: true, oneri: null, oneriNedeni: null, ihlaller: [] }));
  await page.route('**/api/plan/planlama-calismasi', (r) => json(r, { calisma: calisma(b, kapali), surum: 1 }));
  await page.route('**/api/plan/taslagim', (r) => json(r, { taslak: null, calisma: calisma(b, kapali), surum: 1 }));
  await page.route('**/api/plan/taslagim/**', (r) => { yazilan.push(r.request().url()); return json(r, { taslak: null, calisma: calisma(b, kapali), surum: 1 }); });
  await page.clock.setSystemTime(new Date('2026-10-19T10:00:00+03:00'));
  await ac('/plan/kokpit');
  await expect(page.locator('.tc-pyq')).toBeVisible({ timeout: 20_000 });
  const karsilama = page.getByRole('button', { name: 'Başlayalım' });
  if (await karsilama.isVisible()) await karsilama.click();
  return yazilan;
}

test('Kokpit 5291: aynı kişi iki işte uyarısı saat, işler ve kişiyle açılır, satır işi planda gösterir; taşma yok', async ({ page, ac, ag }, bilgi) => {
  const yazilan = await kokpitAc(page, ac, is(12, 16));
  const kutu = page.locator('.tc-pyq-kisi-cakisma'), cip = kutu.locator('> button');
  await expect(cip).toContainText(/(Aynı kişi iki işte|Kişi çakışması)/);
  await expect(cip.locator('.tc-pyq-suz-say')).toHaveText('1');
  await expect(cip).toBeInViewport();
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  await cip.click();
  const satir = kutu.getByRole('menuitem');
  await expect(satir).toHaveCount(1);
  await expect(satir).toContainText('19.10 Pzt 12:00–14:00');
  await expect(satir).toContainText(/ORN-F1 \(.*Freze\) ve ORN-T1 \(.*Torna\)/);
  await expect(satir).toContainText('İkisine de o saatte yalnız ORN Ali bakabiliyor');
  await expect(satir).toBeInViewport({ ratio: 1 });
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  await page.screenshot({ path: `/tmp/tmiv2-ekran/5291-liste-${bilgi.project.name}.png` });
  await satir.click();
  await expect(satir).toHaveCount(0);
  await expect(page.locator('[data-is="S2.a1"][aria-pressed="true"], button[aria-current="true"]').filter({ visible: true }).first()).toBeInViewport();
  expect(yazilan).toEqual([]);
  expect(ag.hatalar).toEqual([]);
});

test('Kokpit 5291: işler ayrı saatteyse ya da kısıt kapalıysa uyarı yok', async ({ page, ac, ag }) => {
  await kokpitAc(page, ac, is(14, 17));
  await expect(page.locator('.tc-pyq-ust-sade')).toBeVisible();
  await expect(page.locator('.tc-pyq-kisi-cakisma')).toHaveCount(0);
  await page.unrouteAll();
  await kokpitAc(page, ac, is(12, 16), ['personel']);
  await expect(page.locator('[data-personel-uyari]')).toBeVisible();
  await expect(page.locator('.tc-pyq-kisi-cakisma')).toHaveCount(0);
  expect(ag.hatalar).toEqual([]);
});

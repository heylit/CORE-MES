import { randomUUID } from 'node:crypto';
import type { Page } from '@playwright/test';
import { ADRES, expect, test } from './ortak.ts';

// 4100 a: sorumluluk matrisi faaliyeti sistem işlemine bağlanır; işlemi olup harfi olmayan roller satırda yazılır. Önerilen listeyle
// ilk açılışta her faaliyette birçok rol bu durumdadır; not en çok üç rol adı taşır, satır dar ekranda uzamaz (Arayüz 4100).
test.use({ hesap: 'ornek.yonetici' });

const SATIR_EN_COK = 170;

async function faaliyetKur(page: Page): Promise<string> {
  const ad = `ORN-Uyum ${randomUUID().slice(0, 8)}`;
  // kisiler.oku birçok rolde vardır: harfsiz listesi uzun olur.
  const c = await page.request.post(`${ADRES}/api/raci/faaliyetler`, {
    headers: { 'istek-kimligi': randomUUID() }, data: { surec: 'kalite', ad, islemler: ['kisiler.oku'] },
  });
  expect(c.ok(), await c.text()).toBe(true);
  const { id } = (await c.json()) as { id: number };
  const m = (await (await page.request.get(`${ADRES}/api/raci`)).json()) as { roller: { id: number }[] };
  const rol = m.roller[0];
  expect(rol, 'matriste rol yok').toBeDefined();
  // Bir harf verilir ki rol sütunu ve satır tabloda görünsün.
  const k = await page.request.post(`${ADRES}/api/raci/kaydet`, {
    headers: { 'istek-kimligi': randomUUID() }, data: { degisiklikler: [{ faaliyetId: id, rolId: rol!.id, harf: 'I' }] },
  });
  expect(k.ok(), await k.text()).toBe(true);
  return ad;
}

for (const [yol, tablo] of [['/personel/raci', '.tc-raci-tablo'], ['/istasyonlar/sorumluluk', '.tc-ist-raci-tablo']] as const) {
  test(`${yol}: "yetkisi var, harfi yok" notu en çok üç rol adı taşır, satır uzamaz`, async ({ page, ag, ac }) => {
    const ad = await faaliyetKur(page);
    await ac(yol);
    const satir = page.locator(`${tablo} tbody tr`).filter({ hasText: ad });
    await expect(satir).toBeVisible();
    const not = satir.getByText(/^Yetkisi var, harfi yok:/);
    await expect(not).toHaveText(/^Yetkisi var, harfi yok: [^,]+(, [^,]+){0,2}( \+\d+ rol)?$/);
    // Tam liste kaybolmaz: imleçle görünür.
    expect((await not.getAttribute('title'))?.split(', ').length ?? 0).toBeGreaterThan(3);
    const kutu = await satir.boundingBox();
    expect(kutu!.height, `${String(page.viewportSize()!.width)} px'te faaliyet satırı uzadı`).toBeLessThanOrEqual(SATIR_EN_COK);
    expect(ag.hatalar).toEqual([]);
  });
}

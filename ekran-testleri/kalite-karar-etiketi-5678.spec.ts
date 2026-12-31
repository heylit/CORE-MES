import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { siradakiSahte } from './kalite-siradaki-is-sahte.ts';
import { expect, tasmaOlc, test, yazi130 } from './ortak.ts';
import { tasmaOlc as darOlcu } from './tasma.ts';

// 5678: kararı verilen parçanın etiketi kendiliğinden basılır, sonucu ve yeniden basma düğmesi her genişlikte görünür; Hatalı parçalar
// tablosunda satırın yazıcı simgesi vardır. Cevaplar sahte ve sentetiktir; hangi etiketin doğduğu sunucu testlerindedir (karar-etiketi).

test.use({ hesap: 'ornek.yonetici' });
const KLASOR = process.env['TMIV2_EKRAN_GORUNTU']?.trim() || undefined;
// Klasör verilirse adım görüntüsü alınır (teslimin beş ölçüsü: 1280x1000, 1280x800, 768, 360, 360-130).
async function cek(page: Page, proje: string, buyuk: boolean, ad: string): Promise<void> {
  if (KLASOR === undefined || (buyuk && proje !== 'g360')) return;
  const boy = page.viewportSize()!;
  await page.evaluate(() => { getSelection()?.removeAllRanges(); });
  const kok = join(KLASOR, `${proje === 'g1280' ? '1280x800' : proje.slice(1)}${buyuk ? '-130' : ''}-${ad}`);
  await page.screenshot({ path: `${kok}.png` });
  if (proje === 'g360') writeFileSync(`${kok}.tasma.json`, JSON.stringify(await darOlcu(page)));
  if (proje !== 'g1280') return;
  await page.setViewportSize({ width: 1280, height: 1000 });
  await page.screenshot({ path: join(KLASOR, `1280x1000-${ad}.png`) });
  await page.setViewportSize(boy);
}

for (const buyuk of [false, true]) {
  test(`karardan sonra etiket bir kez basılır, çıkmayan yeniden basılır${buyuk ? ' (yazı %130)' : ''}`, async ({ page, ac }, bilgi) => {
    if (buyuk) await yazi130(page);
    await siradakiSahte(page);
    await page.addInitScript(() => {
      localStorage.setItem('coremes.etiket-merkezi.cihaz-yazicisi', JSON.stringify({ 'hatali-parca': { yaziciId: 1, yaziciAd: 'ORN-YAZICI-1', sablonAnahtar: 'hatali-parca-100x50', sablonAd: 'ORN şablon' } }));
    });
    const baskilar: unknown[] = [];
    await page.route('**/api/etiket-merkezi/sablonlar/*/bas', (r) => {
      baskilar.push((r.request().postDataJSON() as { kayit: unknown }).kayit);
      return r.fulfill({ json: baskilar.length === 1 ? { baskiId: 1, sonuc: 'hata', ileti: 'Yazıcıda kâğıt yok.', etiketSayisi: 0 } : { baskiId: 2, sonuc: 'gonderildi', ileti: null, etiketSayisi: 2 } });
    });
    await ac('/kalite-merkezi');
    await page.getByRole('region', { name: 'Kalite işleri' }).getByRole('row').filter({ hasText: 'ORN-UE-0201' }).getByRole('button', { name: 'Karar ver' }).click();
    const panel = page.getByRole('dialog', { name: 'Hatalı parça · ORN-UE-0201 · Op 20' });
    await panel.getByLabel('Karar verilecek adet').fill('2');
    await panel.getByRole('button', { name: /^Hurda/ }).click();
    await panel.getByRole('button', { name: 'Minör' }).click();
    await panel.getByRole('button', { name: 'Hurda: 2 adet' }).click();

    await expect(panel.getByText(/basılmadı: Yazıcıda kâğıt yok\.$/)).toBeInViewport({ ratio: 1 });
    await expect(panel.getByRole('button', { name: 'Yeniden bas' })).toBeInViewport({ ratio: 1 });
    expect((await tasmaOlc(page)).belge).toBe(0);
    await cek(page, bilgi.project.name, buyuk, '1-basilmadi');
    await panel.getByRole('button', { name: 'Yeniden bas' }).dblclick();
    await expect(panel.getByText(/^Etiket basıldı, eskisinin üstüne yapıştırın: /)).toBeInViewport({ ratio: 1 });
    await expect(panel.getByRole('button', { name: 'Yeniden bas' })).toHaveCount(0);
    await cek(page, bilgi.project.name, buyuk, '2-basildi');
    expect(baskilar).toEqual([{ tur: 'hatali-parca', idler: [91, 1] }, { tur: 'hatali-parca', idler: [91, 1] }]);
  });

  test(`Hatalı parçalar tablosunda her satırın yazıcı simgesi vardır${buyuk ? ' (yazı %130)' : ''}`, async ({ page, ac }, bilgi) => {
    if (buyuk) await yazi130(page);
    await siradakiSahte(page);
    await ac('/kalite-merkezi/hatali-parcalar');
    const simge = page.getByRole('link', { name: /etiketini bas$/ });
    await expect(simge).toHaveCount(2);
    await simge.first().scrollIntoViewIfNeeded();
    await expect(simge.first()).toBeInViewport({ ratio: 1 });
    expect(await simge.first().getAttribute('href')).toMatch(/^\/etiket-merkezi\?tur=hatali-parca&id=\d$/);
    expect((await tasmaOlc(page)).belge).toBe(0);
    await cek(page, bilgi.project.name, buyuk, '3-tablo');
  });

  test(`yazıcı seçili değilse etiketin basılmadığı ve nereden basılacağı görünür${buyuk ? ' (yazı %130)' : ''}`, async ({ page, ac }, bilgi) => {
    if (buyuk) await yazi130(page);
    await siradakiSahte(page);
    await ac('/kalite-merkezi');
    await page.getByRole('region', { name: 'Kalite işleri' }).getByRole('row').filter({ hasText: 'ORN-UE-0201' }).getByRole('button', { name: 'Karar ver' }).click();
    const panel = page.getByRole('dialog', { name: 'Hatalı parça · ORN-UE-0201 · Op 20' });
    await panel.getByLabel('Karar verilecek adet').fill('2');
    await panel.getByRole('button', { name: /^Hurda/ }).click();
    await panel.getByRole('button', { name: 'Minör' }).click();
    await panel.getByRole('button', { name: 'Hurda: 2 adet' }).click();
    await expect(panel.getByText('Basılmadı', { exact: true })).toBeInViewport({ ratio: 1 });
    await expect(panel.getByRole('button', { name: "Etiket Merkezi'nde aç" })).toBeInViewport({ ratio: 1 });
    expect((await tasmaOlc(page)).belge).toBe(0);
    await cek(page, bilgi.project.name, buyuk, '4-yazicisiz');
  });
}

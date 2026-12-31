import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { siradakiSahte } from './kalite-siradaki-is-sahte.ts';
import { expect, tasmaOlc, test, yazi130 } from './ortak.ts';
import { tasmaOlc as darOlcu } from './tasma.ts';

// 5678: giriş kontrolü yazılınca kullanıma açılan kısmın etiketi kendiliğinden basılır; Kalite işleri'nde sonuç sıradaki işin üstünde,
// listeden açılan formda bildirimdedir. Cevaplar sahtedir; hangi etiketin doğduğu sunucu testlerindedir (giris-kontrolu, musteri-iadesi).

test.use({ hesap: 'ornek.yonetici' });
const KLASOR = process.env['TMIV2_EKRAN_GORUNTU']?.trim() || undefined;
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
async function hazirla(page: Page): Promise<unknown[]> {
  await siradakiSahte(page, [{ tur: 'kalite-durum', id: 31, ad: 'ORN-LT-000123 ORN-KBL-01' }]);
  await page.addInitScript(() => {
    localStorage.setItem('coremes.etiket-merkezi.cihaz-yazicisi', JSON.stringify({ 'kalite-durum': { yaziciId: 1, yaziciAd: 'ORN-YAZICI-1', sablonAnahtar: 'malzeme-durum-100x100', sablonAd: 'ORN şablon' } }));
  });
  const baskilar: unknown[] = [];
  await page.route('**/api/etiket-merkezi/sablonlar/*/bas', (r) => {
    baskilar.push((r.request().postDataJSON() as { kayit: unknown }).kayit);
    return r.fulfill({ json: { baskiId: 1, sonuc: 'gonderildi', ileti: null, etiketSayisi: 1 } });
  });
  return baskilar;
}
async function kabulEt(page: Page): Promise<void> {
  const form = page.getByRole('dialog', { name: /^Giriş kontrolü/ });
  await form.getByRole('button', { name: 'Kalanı uygun' }).click();
  await form.getByRole('group', { name: 'GKK sonucu' }).getByRole('button', { name: /^Kabul/ }).click();
  await form.getByRole('button', { name: "GKK'yı kaydet" }).click();
  await page.getByRole('dialog', { name: "GKK'yı kaydet" }).getByRole('button', { name: 'Kaydet' }).dblclick();
}
const BASILDI = 'Etiket basıldı, eskisinin üstüne yapıştırın: ORN-LT-000123 ORN-KBL-01';

for (const buyuk of [false, true]) {
  test(`Kalite işleri'nde GKK kaydedilince lotun etiketi bir kez basılır, sonuç sıradaki işin üstünde yazar${buyuk ? ' (yazı %130)' : ''}`, async ({ page, ac }, bilgi) => {
    if (buyuk) await yazi130(page);
    const baskilar = await hazirla(page);
    await ac('/kalite-merkezi');
    await page.getByRole('table', { name: 'Kalite işleri' }).getByRole('row').filter({ hasText: 'ORN-MK-0001' }).click();
    await kabulEt(page);
    const sonuc = page.getByRole('dialog').getByText(BASILDI);
    await expect(sonuc).toBeInViewport({ ratio: 1 });
    await expect(page.getByRole('dialog').getByRole('button', { name: 'Etiketi bas' })).toHaveCount(0);
    expect((await tasmaOlc(page)).belge).toBe(0);
    await cek(page, bilgi.project.name, buyuk, '1-siradaki');
    expect(baskilar).toEqual([{ tur: 'kalite-durum', idler: [31] }]);
  });

  test(`listeden kaydedilen GKK'da etiketin basıldığı bildirimde yazar${buyuk ? ' (yazı %130)' : ''}`, async ({ page, ac }, bilgi) => {
    if (buyuk) await yazi130(page);
    const baskilar = await hazirla(page);
    await ac('/kalite-merkezi/giris-kontrolu');
    await page.getByText('ORN-MK-0001').locator('visible=true').first().click();
    await kabulEt(page);
    await expect(page.getByText(BASILDI)).toBeInViewport({ ratio: 1 });
    await expect(page.getByRole('button', { name: 'ORN-LT-000123 etiketini yeniden bas' })).toHaveText('Yeniden bas');
    expect((await tasmaOlc(page)).belge).toBe(0);
    await cek(page, bilgi.project.name, buyuk, '2-liste');
    expect(baskilar).toEqual([{ tur: 'kalite-durum', idler: [31] }]);
  });
}

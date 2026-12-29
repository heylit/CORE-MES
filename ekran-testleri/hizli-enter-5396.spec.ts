import { randomUUID } from 'node:crypto';
import { ADRES, expect, test } from './ortak.ts';

// 5396: sonuç listesi yazılanın 250 ms gerisinden gelir. Okuyucu hızında yazıp hemen Enter'a basmak önceki listenin ilk satırını seçmez;
// liste yetişince Enter yazılanı seçer. Yavaş makinede liste ilk Enter'dan önce de yetişebilir, Enter'dan sonra da yarım yazının listesi gelebilir:
// seçilene dek Enter yinelenir, bağlananın yazılan olduğuna bakılır. Yanlış seçim yinelenmez, test düşer.
test.use({ hesap: 'ornek.yonetici' });
const OKUYUCU = { delay: 8 };

test('satın alma talebi: hızlı yazılan stok kodu açık listenin ilk kartını seçmez', async ({ page, ac }) => {
  await ac('/satin-alma/talepler?bolum=yeni');
  const kutu = page.getByRole('combobox', { name: 'Malzeme', exact: true });
  await kutu.click();
  const kodlar = page.locator('.sa-talep-secenek .sa-talep-no');
  await expect(kodlar.nth(1)).toBeVisible();
  const kod = (await kodlar.last().textContent())!;
  const secili = page.locator('.sa-talep-kod');
  await kutu.pressSequentially(kod, OKUYUCU);
  await expect(async () => {
    if (await secili.count() === 0) await kutu.press('Enter', { timeout: 1_000 });
    await expect(secili).toHaveText(kod, { timeout: 500 });
  }).toPass({ timeout: 10_000 });
});

test('sevkiyat noktası: hızlı yazılan firma yerine listenin ilk firması bağlanmaz', async ({ page, ac }) => {
  const ek = randomUUID().slice(0, 8);
  for (const ad of [`ORN Alfa ${ek}`, `ORN Gama ${ek}`]) {
    const c = await page.request.post(`${ADRES}/api/musteri-tedarikci/firmalar/ekle`, { headers: { 'istek-kimligi': randomUUID() }, data: { ad, tur: 'musteri' } });
    expect(c.status(), await c.text()).toBe(200);
  }
  await ac('/sevkiyat/noktalar');
  await page.getByRole('button', { name: 'Yeni nokta' }).click();
  const kutu = page.getByLabel('Firmadan al');
  const satirlar = page.getByRole('list', { name: 'Firmalar' }).getByRole('button');
  await kutu.fill(ek);
  await expect(satirlar).toHaveCount(2);
  await kutu.fill('');
  await kutu.pressSequentially(`gama ${ek}`, OKUYUCU);
  const nokta = page.getByRole('form', { name: 'Yeni nokta' }).getByLabel(/^Ad/).first();
  await expect(async () => {
    if (await nokta.inputValue() === '') await kutu.press('Enter', { timeout: 1_000 });
    await expect(nokta).toHaveValue(`ORN Gama ${ek}`, { timeout: 500 });
  }).toPass({ timeout: 10_000 });
});

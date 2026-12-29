import { randomUUID } from 'node:crypto';
import { ADRES, expect, test } from './ortak.ts';

// 5396: sonuç listesi yazılanın 250 ms gerisinden gelir. Okuyucu hızında yazıp hemen Enter'a basmak önceki listenin ilk satırını seçmez;
// liste yetişince Enter yazılanı seçer.
test.use({ hesap: 'ornek.yonetici' });
const OKUYUCU = { delay: 8 };

test('satın alma talebi: hızlı yazılan stok kodu açık listenin ilk kartını seçmez', async ({ page, ac }) => {
  await ac('/satin-alma/talepler?bolum=yeni');
  const kutu = page.getByRole('combobox', { name: 'Malzeme' });
  await kutu.click();
  const kodlar = page.locator('.sa-talep-secenek .sa-talep-no');
  await expect(kodlar.nth(1)).toBeVisible();
  const kod = (await kodlar.last().textContent())!;
  const secili = page.locator('.sa-talep-secili-metin .sa-talep-no');
  await kutu.pressSequentially(kod, OKUYUCU);
  await kutu.press('Enter');
  await expect(kodlar).toHaveCount(1);
  await expect(secili).toHaveCount(0);
  await kutu.press('Enter');
  await expect(secili).toHaveText(kod);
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
  await kutu.press('Enter');
  await expect(satirlar).toHaveCount(1);
  await kutu.press('Enter');
  await expect(page.getByRole('form', { name: 'Yeni nokta' }).getByLabel(/^Ad/).first()).toHaveValue(`ORN Gama ${ek}`);
});

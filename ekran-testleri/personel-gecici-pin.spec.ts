import { randomUUID } from 'node:crypto';
import { ADRES, expect, test } from './ortak.ts';

// 4245 a: Kişiler'den hesap açan yönetici parola yazmaz; bayraksız rolde geçici PIN sunucuda üretilir, bir kez gösterilir ve
// onunla oturum açılmaz (kişi ilk girişte kendi PIN'ini belirler; sunucu testi kisi-yonetimi.test.ts ölçer: giriş tek IP'de
// sıralı olduğundan paralel ekran testinde denenmez). Tüm yetkileri veren rol seçilince parola alanları gelir.
test.use({ hesap: 'ornek.yonetici' });

test('Personel > Hesap aç: parola sorulmaz, geçici PIN bir kez gösterilir; tüm yetkili rolde parola istenir', async ({ page, ag, ac }) => {
  const ad = `ORN-Gecici ${randomUUID().slice(0, 6)}`;
  const ekle = await page.request.post(`${ADRES}/api/kisiler`, { headers: { 'istek-kimligi': randomUUID() }, data: { ad } });
  expect(ekle.status(), await ekle.text()).toBe(200);
  const { id } = await ekle.json() as { id: number };

  await ac(`/personel?kisi=${String(id)}&hesap=1`);
  const pencere = page.getByRole('dialog', { name: `Hesap aç: ${ad}` });
  await expect(pencere).toBeVisible();
  const rol = pencere.locator('select');
  await rol.selectOption({ label: 'Sistem Yöneticisi' });
  await expect(pencere.getByLabel(/^İlk parola/)).toBeVisible();
  await rol.selectOption({ label: 'Operatör' });
  await expect(pencere.getByLabel(/^İlk parola/)).toHaveCount(0);
  await expect(pencere.getByText(/Parola yazmanız gerekmez/)).toBeVisible();
  await pencere.getByRole('button', { name: 'Hesabı aç' }).click();

  const sonuc = page.getByRole('dialog', { name: `Hesap açıldı: ${ad}` });
  const pinYazisi = sonuc.locator('.tc-personel-pin');
  await expect(pinYazisi).toHaveText(/^[0-9]{3} [0-9]{3}$/);
  await sonuc.getByRole('button', { name: 'Tamam' }).click();
  await expect(sonuc).toHaveCount(0);
  expect(ag.hatalar).toEqual([]);
});

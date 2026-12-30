import { expect, tasmaOlc, test } from './ortak.ts';

// 4320: emrin Kayıtlar sekmesindeki önceki emirler (önceki üretimler ve öğrenilenler) ve emir sayfasındaki "Önceki üretimden N not" şeridi.
// Örnek veride emir 1 bitmiştir ve parçası malzeme kartına bağlıdır. Projeler aynı veritabanında paralel koşar: her proje kendi
// notunu yazar, şeritte yalnız kendi notunu arar ve sonunda notunu kaldırır (satır izde kalır, listeden çıkar).
test('önceki emirler ve not şeridi üç genişlikte çizilir; not yazılır, okundu işaretlenir, kaldırılır; taşmaz', async ({ page, ac }, bilgi) => {
  const metin = `ORN-Deneme öğrenilen ${bilgi.project.name}`;
  await ac('/uretim-emirleri/1?sekme=gecmis');
  await expect(page.getByRole('table', { name: 'Aynı parçanın önceki üretimleri' })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole('table', { name: 'Aynı parçanın önceki üretimleri' }).getByRole('row')).not.toHaveCount(0);
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);

  await page.getByRole('button', { name: 'Öğrenilen ekle' }).click();
  const pencere = page.getByRole('dialog', { name: 'Öğrenilen ekle' });
  await pencere.getByLabel('Etki').selectOption('uygulanmali');
  await pencere.getByLabel(/Öğrenilen/).fill(metin);
  await pencere.getByRole('button', { name: 'Kaydet' }).click();
  await expect(pencere).toHaveCount(0);
  await expect(page.getByRole('table', { name: 'Parçanın öğrenilenleri' }).getByText(metin)).toBeVisible();

  await ac('/uretim-emirleri/1');
  const serit = page.getByRole('region', { name: 'Önceki üretimden notlar' });
  await expect(serit).toBeVisible({ timeout: 15_000 });
  const satir = serit.getByRole('listitem').filter({ hasText: metin });
  await expect(satir).toContainText('Okunmadı');
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  await serit.getByRole('button', { name: 'Okudum, uygulanacak' }).click();
  await expect(satir).toContainText('Okudu:');

  await serit.getByRole('button', { name: 'Önceki emirler' }).click();
  await page.getByRole('button', { name: `Notu kaldır: ${metin}` }).click();
  const onay = page.getByRole('dialog', { name: 'Not kaldırılsın mı?' });
  await onay.getByRole('button', { name: 'Kaldır' }).click();
  await expect(page.getByRole('table', { name: 'Parçanın öğrenilenleri' }).getByText(metin)).toHaveCount(0);
});

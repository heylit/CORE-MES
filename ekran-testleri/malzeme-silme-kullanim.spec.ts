import { expect, malzemeKartiAc, tasmaOlc, test } from './ortak.ts';

// 4359: kullanılan kart silinemeyince "silinemez" penceresi kartın nerede kullanıldığını listeler; her genişlikte okunur, taşmaz.
// Silme denemesi geri alınır: örnek veride kart yerinde kalır.
test.use({ hesap: 'ornek.yonetici' });

test('kullanılan kartta Sil reddedilir; pencere kullanıldığı yerleri listeler, sayfa taşmaz', async ({ page, ag, ac }) => {
  await ac('/malzemeler');
  await page.getByRole('searchbox', { name: 'Katalogda ara' }).fill('ORNEK Flanş');
  await malzemeKartiAc(page, 'ORNEK Flanş');
  const sayfa = page.getByRole('region', { name: 'Malzeme sayfası' });
  await expect(sayfa).toBeVisible();
  await sayfa.getByRole('button', { name: /diğer işlemler$/ }).click();
  await page.getByRole('menuitem', { name: 'Sil' }).click();
  await page.getByRole('dialog', { name: /silinsin mi/ }).getByRole('button', { name: 'Sil' }).click();
  const pencere = page.getByRole('dialog', { name: /silinemez$/ });
  await expect(pencere).toBeVisible();
  const liste = pencere.getByRole('list', { name: 'Kullanıldığı yerler' });
  await expect(liste.getByRole('listitem').first()).toBeVisible();
  // Rota ve emir okuyucuları (D2): tür, sayı ve tıklanır örnek; örnek veride Flanş'ın "Seri" rotası ve emri var.
  await expect(liste).toContainText(/\d+ rota/);
  await expect(liste.getByRole('link', { name: /^Seri/ })).toHaveAttribute('href', /\/recete-rota\/schema\?urun=\d+$/);
  await expect(liste).toContainText(/\d+ üretim emri/);
  await expect(liste.getByRole('link', { name: /^MM-ORN-00002-/ }).first()).toHaveAttribute('href', /\/uretim-emirleri\/\d+$/);
  const kutu = (await pencere.boundingBox())!;
  expect(kutu.x >= 0 && kutu.x + kutu.width <= page.viewportSize()!.width + 1, 'pencere ekrana sığar').toBe(true);
  const tasan = await liste.evaluate((ul) => [...ul.querySelectorAll('li')].filter((li) => li.scrollWidth > li.clientWidth + 1).length);
  expect(tasan, 'satır taşmaz').toBe(0);
  expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
  await pencere.getByRole('button', { name: 'Tamam' }).click();
  await expect(pencere).toHaveCount(0);
  await expect(sayfa).toBeVisible();
  expect(ag.hatalar.filter((h) => !/409/.test(h))).toEqual([]);
});

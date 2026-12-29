import { kmGirisBekleyenCevabi } from '#paylasilan/sozlesme/kalite-merkezi.ts';
import { ayrintilariAc, expect, tasmaOlc, test, yazi130 } from './ortak.ts';

// 5529: kısım kısım gönderilen parçada muayene bekleyen adet listede ve pencerede yazar, sınır odur. Veriler uydurmadır (ORN-).
const bekleyenler = kmGirisBekleyenCevabi.parse({ kayitlar: [], fason: [], kaynakta: [{
  muayeneIsEmriId: 82, fasonIsEmriId: 81, uretimEmriId: 8, emirNo: 'ORN-UE-0529', opNo: 20, parcaNo: 'ORN-MM-0007', parcaAd: 'ORN Mil', firmaAdi: 'ORN Isıl İşlem Sanayi',
  gonderilen: 13, bekleyen: 8, ilkGidis: '2026-12-26T08:00:00Z', sureSaat: '4', zorunlu: ['Test raporu'], eksik: [], yuklenen: 1,
}] });
test.use({ hesap: 'ornek.yonetici' });

for (const yazi of [100, 130]) test(`bekleyen adet listede ve pencerede yazar, sınır odur, ekran taşmaz (yazı %${String(yazi)})`, async ({ page, ac }) => {
  if (yazi === 130) await yazi130(page);
  await page.route('**/api/kalite-merkezi/giris/bekleyenler', (r) => r.fulfill({ json: bekleyenler }));
  await page.route('**/api/adimli-emirler/8/is-emirleri/82/muayene-belgeleri', (r) => r.fulfill({ json: { zorunlu: ['Test raporu'], eksik: [], belgeler: [] } }));
  await ac('/kalite-merkezi/giris-kontrolu');
  await page.getByRole('button', { name: /^Kaynağında muayene/ }).click();
  const tablo = page.getByRole('table', { name: 'Kaynağında muayene' });
  await expect(tablo.getByText('ORN-UE-0529 · OP 20')).toBeVisible({ timeout: 20_000 });
  await ayrintilariAc(tablo);
  await expect(tablo.getByText('8 adet', { exact: true })).toBeVisible();
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);

  await tablo.getByRole('button', { name: 'Muayene', exact: true }).click();
  const pencere = page.getByRole('dialog');
  await expect(pencere.getByText('Muayene bekleyen')).toBeVisible();
  await pencere.getByLabel('Sağlam').fill('9');
  await expect(pencere.getByText('Toplam 9 adet, muayene bekleyen 8 adedi aşıyor.')).toBeVisible();
  const onayla = pencere.getByRole('button', { name: 'Muayeneyi onayla' });
  await expect(onayla).toBeDisabled();
  await pencere.getByLabel('Sağlam').fill('5');
  await expect(pencere.getByText('5 sağlam, 0 red onaylanır; 3 adet bekler.')).toBeVisible();
  await expect(onayla).toBeEnabled();
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
});

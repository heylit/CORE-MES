import { expect, tasmaOlc, test } from './ortak.ts';

// 4343 a: malzeme açılışında çizim rafı teknik resmin de 3B modelin de kayıtta hemen yayına gireceğini söyler. Kayda basılmaz (örnek veri
// değişmez); yüklemenin yayın durumu sunucu ve bileşen testlerinde ölçülür.
test.use({ hesap: 'ornek.yonetici' });
test('yarı mamul açılışında çizim rafı: STEP, IGES ve PDF kayıtta yayına girer', async ({ page, ac, ag }, bilgi) => {
  await ac('/malzemeler/yeni?tur=yarimamul');
  await page.getByRole('textbox', { name: 'Parça adı *' }).fill('ORN deneme mil');
  const raf = page.getByRole('region', { name: 'Çizimler' }).first();
  await expect(raf).toBeVisible({ timeout: 20_000 });
  await expect(raf.getByText(/Teknik resim ve 3B model hemen yayında olur\./)).toBeVisible();
  await raf.getByLabel('3B model seç (STEP, IGES)').setInputFiles([
    { name: 'ORN-4343-01_Rev-A.step', mimeType: 'application/step', buffer: Buffer.from('ISO-10303-21;') },
    { name: 'ORN-4343-02_Rev-A.igs', mimeType: 'model/iges', buffer: Buffer.from('ORN') },
    { name: 'ORN-4343-01_Rev-A.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4') },
  ]);
  await expect(raf.getByText('Kayıtta gönderilir')).toHaveCount(3);
  await raf.scrollIntoViewIfNeeded();
  expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
  await page.screenshot({ path: bilgi.outputPath('cizim-rafi.png') });
  expect(ag.hatalar).toEqual([]);
  expect(ag.yazmalar).toEqual([]);
});

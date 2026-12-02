import { expect, tasmaOlc, test } from './ortak.ts';

// 4096 a, Ortak Dosyalar gezgin ve önizleme: geniş ekranda dosya listesi satır kipinde kalır (ağaç dar sütunda), satıra basınca
// yanda önizleme açılır; telefonda önizleme listenin üstüne gelir ve sayfa yana taşmaz. Her genişlik kendi klasörünü açar ve
// kendi içeriğini yükler (aynı içerik uyarısı genişlikler arasında çıkmasın diye).
const PDF = (ek: string) => Buffer.from(`%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj 2 0 obj<</Type/Pages/Kids[]/Count 0>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n% ${ek}\n`);

test.describe('ortak dosyalar, gezgin ve önizleme (4096 a)', () => {
  test('liste satır kipinde, satıra basınca önizleme açılır, sayfa yana taşmaz', async ({ page, ac }, bilgi) => {
    const ad = `ORN-4096-2 ${bilgi.project.name}`;
    const genis = (page.viewportSize()?.width ?? 0) >= 768;
    await ac('/ortak-dosyalar');
    // Klasörler gelmeden "Klasörler ve listeler" düğmesi de ağaç da çizilmez; anlık sorgular (isVisible, count) yüklenmeyi
    // beklemez. Yük altında istek ağ boşaldıktan sonra başlayınca dar ekranda ağaç açılmıyor, geniş ekranda var olan
    // klasör yeniden açılmaya çalışılıyordu (4138). Önce dar ekranın düğmesi ya da geniş ekranın ağacı görünür olmalı.
    const agacAc = page.getByRole('button', { name: 'Klasörler ve listeler', exact: true });
    const agac = page.getByRole('navigation', { name: 'Klasör ağacı' });
    await expect(agacAc.or(agac).filter({ visible: true })).toBeVisible();
    if (await agacAc.isVisible()) await agacAc.click();
    await expect(agac).toBeVisible();
    const klasor = agac.getByRole('button', { name: ad });
    if (await klasor.count() === 0) {
      await page.getByRole('button', { name: 'Üst düzeyde klasör aç' }).click();
      await page.getByLabel('Klasör adı').fill(ad);
      await page.getByRole('dialog').getByRole('button', { name: 'Aç', exact: true }).click();
      await expect(page.getByRole('dialog')).toHaveCount(0);
      await page.getByRole('tab', { name: /Dosyalar/ }).click();
    } else {
      await klasor.click();
    }
    const satir = page.getByRole('row').filter({ hasText: 'ORN-4096-montaj-plakasi-kontrol-cizimi-r12.pdf' });
    await expect(satir.or(page.getByText('Bu klasörde dosya yok.'))).toBeVisible();
    if (await satir.count() === 0) {
      // İçerik koşuya özgü: önceki koşunun dosyası "aynı dosya" sorusunu açmasın.
      const ek = `${ad} ${String(Date.now())}`;
      await page.locator('input[type="file"][multiple]').setInputFiles([
        { name: 'ORN-4096-montaj-plakasi-kontrol-cizimi-r12.pdf', mimeType: 'application/pdf', buffer: PDF(`cizim ${ek}`) },
        { name: 'ORN-4096-rapor.pdf', mimeType: 'application/pdf', buffer: PDF(`rapor ${ek}`) },
      ]);
      await page.getByRole('dialog').getByRole('button', { name: 'Yükle', exact: true }).click();
      await expect(page.getByRole('status', { name: 'Yükleme durumu' })).toBeVisible();
    }
    await expect(satir).toBeVisible();
    // Geniş ekranda liste tablo başlığıyla satır kipindedir (bugünkü kart yığını yok).
    if (genis) {
      await expect(page.locator('.tc-od-dosya-liste thead')).toBeVisible();
      await expect(page.locator('.tc-od-dosya-liste [data-kip="kart"]'), 'liste kart yığınına düşmez').toHaveCount(0);
    }
    if (genis) {
      // Dar kapta da satırın son işlem düğmesi listenin içinde görünür (ortak tablo 1024 altında sağ sütunu sabitlemez).
      const sonDugme = await satir.getByRole('button').last().boundingBox();
      const liste = await page.locator('.tc-od-dosya-liste').boundingBox();
      expect(sonDugme !== null && liste !== null && sonDugme.x + sonDugme.width <= liste.x + liste.width + 1, 'işlemler görünür').toBe(true);
    }
    await satir.getByText('ORN-4096-montaj-plakasi-kontrol-cizimi-r12.pdf').click();
    const panel = page.getByRole('complementary', { name: 'ORN-4096-montaj-plakasi-kontrol-cizimi-r12.pdf önizleme' });
    await expect(panel).toBeVisible();
    await expect(panel.locator('iframe')).toBeVisible();
    await expect(panel.getByRole('button', { name: 's1 indir' })).toBeVisible();
    if (genis) {
      const sonDugme = await satir.getByRole('button').last().boundingBox();
      const liste = await page.locator('.tc-od-dosya-liste').boundingBox();
      expect(sonDugme !== null && liste !== null && sonDugme.x + sonDugme.width <= liste.x + liste.width + 1, 'önizleme açıkken işlemler görünür').toBe(true);
    }
    if ((page.viewportSize()?.width ?? 0) >= 1280) {
      const p = await panel.boundingBox();
      const t = await page.locator('.tc-od-dosya-liste').boundingBox();
      expect(p !== null && t !== null && p.x > t.x + t.width - 1, 'önizleme listenin yanında').toBe(true);
    }
    expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
    await panel.getByRole('button', { name: 'Önizlemeyi kapat' }).click();
    await expect(panel).toHaveCount(0);
  });
});

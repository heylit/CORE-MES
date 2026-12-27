import { expect, kesilenBasliklar, tasmaOlc, test } from './ortak.ts';
import { klasoruAc } from './ortak-dosyalar-klasor.ts';

// 5362 a, Ortak Dosyalar fihristi: ağaç, arama, dosya paneli ve düz liste 360, 768 ve 1280'de taşmadan çalışır. Dar ekranda dosya ortak yan
// pencerede açılır ve kapanınca liste yerinde kalır. Her genişlik kendi klasörünü açar ve kendi içeriğini yükler.
const PDF = (ek: string) => Buffer.from(`%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj 2 0 obj<</Type/Pages/Kids[]/Count 0>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n% ${ek}\n`);
const DOSYA = 'ORN-5362-montaj-plakasi-kontrol-cizimi-ve-olcu-listesi-r12.pdf';

test.describe('ortak dosyalar, fihrist (5362)', () => {
  test('arama dalı açar, dosya panelde açılır, liste yerinde kalır; ağaç ve düz liste taşmaz', async ({ page, ag, ac }, bilgi) => {
    const en = page.viewportSize()?.width ?? 0;
    const ad = `ORN-5362 ${bilgi.project.name}`;
    const resim = (ne: string) => page.screenshot({ path: bilgi.outputPath(`${ne}.png`) });
    const olc = async (ne: string) => {
      expect((await tasmaOlc(page)).belge, `${ne}: yatay taşma`).toBeLessThanOrEqual(0);
      const kap = page.locator('.tc-of-tablo .tc-tablo-kap');
      if (await kap.count() > 0) expect(await kap.evaluate((k) => k.scrollWidth - k.clientWidth), `${ne}: tablo yana kayıyor`).toBeLessThanOrEqual(0);
    };
    await klasoruAc(page, ac, ad);
    await expect(page.getByText(DOSYA).or(page.getByText('Bu klasörde dosya yok.')).first()).toBeVisible();
    if (await page.getByText(DOSYA).count() === 0) {
      await page.locator('input[type="file"][multiple]').setInputFiles([{ name: DOSYA, mimeType: 'application/pdf', buffer: PDF(`${ad} ${String(Date.now())}`) }]);
      await page.getByRole('dialog').getByRole('button', { name: 'Yükle', exact: true }).click();
      await expect(page.getByText(DOSYA).first()).toBeVisible();
    }

    await ac('/ortak-dosyalar');
    const tablo = page.getByRole('table', { name: 'Fihrist' });
    await expect(tablo).toBeVisible();
    await expect(page.getByRole('status').filter({ hasText: /^[\d.]+ klasör, [\d.]+ dosya$/ })).toBeVisible();
    expect(await kesilenBasliklar(page)).toEqual([]);
    await olc('ağaç');
    await resim('agac');

    // Biri klasörde, biri dosyada geçen iki kelime; harfler sadeleşir.
    await page.getByRole('searchbox', { name: 'Bütün klasörlerde ara' }).fill(`${bilgi.project.name.toUpperCase()} olcu`);
    const satir = tablo.getByRole('row').filter({ hasText: DOSYA });
    await expect(satir).toHaveCount(1);
    await expect(page.getByText('1 klasör, 1 dosya uyuyor')).toBeVisible();
    await olc('arama');
    const git = tablo.getByRole('button', { name: `${ad} klasörüne git` });
    const gitKutusu = await git.boundingBox();
    expect(gitKutusu !== null && gitKutusu.x + gitKutusu.width <= en, 'Klasöre git ekranda').toBe(true);
    if (en < 768) expect(gitKutusu?.width ?? 0, 'Git dokunma ölçüsü').toBeGreaterThanOrEqual(44);

    await satir.getByText(DOSYA).click();
    const panel = en < 1024 ? page.getByRole('dialog', { name: DOSYA }) : page.getByRole('complementary', { name: `${DOSYA} önizleme` });
    await expect(panel.locator('iframe')).toBeVisible();
    for (const dugme of ['İndir', 'Klasörüne git']) {
      const d = panel.getByRole('button', { name: dugme, exact: true });
      // Pencerede düğmeler alt şerittedir, kaydırmadan görünür.
      if (en < 1024) await expect(d).toBeInViewport(); else await expect(d).toBeVisible();
    }
    await olc('panel');
    await resim('panel');
    if (en < 1024) await page.keyboard.press('Escape'); else await panel.getByRole('button', { name: 'Önizlemeyi kapat' }).click();
    await expect(panel).toHaveCount(0);
    await expect(satir).toBeInViewport();
    if (en >= 1024) {
      // Menü açıkken 1024'te panel listenin yanına sığmaz: pencere açılır, liste yerinden oynamaz.
      const boy = page.viewportSize()?.height ?? 0;
      await page.setViewportSize({ width: 1024, height: boy });
      await satir.getByText(DOSYA).click();
      const pencere = page.getByRole('dialog', { name: DOSYA });
      await expect(pencere.getByRole('button', { name: 'İndir', exact: true })).toBeInViewport();
      await olc('1024 penceresi');
      await page.keyboard.press('Escape');
      await expect(pencere).toHaveCount(0);
      await expect(satir).toBeInViewport();
      await page.setViewportSize({ width: en, height: boy });
    }

    await page.getByRole('tab', { name: 'Bütün dosyalar' }).click();
    const liste = page.getByRole('table', { name: 'Bütün dosyalar' });
    await expect(liste.getByRole('row').filter({ hasText: DOSYA })).toHaveCount(1);
    await olc('düz liste');
    await page.getByRole('button', { name: 'Aramayı temizle' }).click();
    await expect(page.getByRole('status').filter({ hasText: /^[\d.]+ klasör, [\d.]+ dosya$/ })).toBeVisible();
    await olc('düz liste, tümü');
    await resim('liste');

    await page.getByRole('tab', { name: 'Ağaç' }).click();
    await page.getByRole('searchbox', { name: 'Bütün klasörlerde ara' }).fill('olcu listesi r12');
    await tablo.getByRole('button', { name: `${ad} klasörüne git` }).click();
    await expect(page.getByRole('navigation', { name: 'Klasör yolu' }).getByRole('button', { name: ad })).toBeVisible();
    await page.goBack();
    await expect(page.getByRole('searchbox', { name: 'Bütün klasörlerde ara' })).toHaveValue('olcu listesi r12');
    expect(ag.hatalar).toEqual([]);
  });
});

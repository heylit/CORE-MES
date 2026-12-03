import type { Page } from '@playwright/test';
import { expect, tasmaOlc, test } from './ortak.ts';

// 4179 a: yüklemede belge türü ve türün alanları seçilir; tabloda Tür ve alan sütunları, dosya panelinde belge bilgileri görünür.
// Zorunlu alan dolmadan Yükle kapalıdır. Her genişlik kendi klasörünü açar ve kendi içeriğini yükler. Resimler ön izleme içindir.
const PDF = (ek: string) => Buffer.from(`%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj 2 0 obj<</Type/Pages/Kids[]/Count 0>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n% ${ek}\n`);
const RESIM = 'ORN-4179-flans-cizimi.pdf';

async function klasorAc(page: Page, ad: string) {
  const agacAc = page.getByRole('button', { name: 'Klasörler ve listeler', exact: true });
  const agac = page.getByRole('navigation', { name: 'Klasör ağacı' });
  // Son klasörün alanlı dosyaları gelince ağaç düğmeye katlanabilir (4188); her tıklama katlanmadan sonra yeniden denenir.
  const agaciGoster = async () => { if (!(await agac.isVisible()) && await agacAc.isVisible()) await agacAc.click(); };
  await expect(async () => { await agaciGoster(); await expect(agac).toBeVisible({ timeout: 1000 }); }).toPass();
  const klasor = agac.getByRole('button', { name: ad });
  if (await klasor.count() === 0) {
    await expect(async () => { await agaciGoster(); await page.getByRole('button', { name: 'Üst düzeyde klasör aç' }).click({ timeout: 1000 }); }).toPass();
    await page.getByLabel('Klasör adı').fill(ad);
    await page.getByRole('dialog').getByRole('button', { name: 'Aç', exact: true }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await page.getByRole('tab', { name: /Dosyalar/ }).click();
  } else {
    await expect(async () => { await agaciGoster(); await klasor.click({ timeout: 1000 }); }).toPass();
  }
}

test.describe('ortak dosyalar, belge türü (4179 a)', () => {
  test('türlü yükleme: zorunlu alan Yükle\'yi kapatır, tabloda Tür ve alan sütunları, panelde bilgiler; sayfa yana taşmaz', async ({ page, ac }, bilgi) => {
    const ad = `ORN-4179 ${bilgi.project.name}`;
    const resim = (ne: string) => page.screenshot({ path: bilgi.outputPath(`${ne}.png`), fullPage: false });
    await ac('/ortak-dosyalar');
    await klasorAc(page, ad);
    const satir = page.getByRole('row').filter({ hasText: RESIM }).or(page.locator('[data-kip="kart"] li').filter({ hasText: RESIM }));
    await expect(page.getByText(RESIM).or(page.getByText('Bu klasörde dosya yok.')).first()).toBeVisible();
    if (await page.getByText(RESIM).count() === 0) {
      const ek = `${ad} ${String(Date.now())}`;
      await page.locator('input[type="file"][multiple]').setInputFiles([{ name: RESIM, mimeType: 'application/pdf', buffer: PDF(`resim ${ek}`) }]);
      const pencere = page.getByRole('dialog');
      await pencere.getByRole('combobox', { name: 'Belge türü' }).selectOption({ label: 'Müşteri teknik resim' });
      const yukle = pencere.getByRole('button', { name: 'Yükle', exact: true });
      await expect(yukle).toBeDisabled();
      await expect(pencere.getByText('Zorunlu: Parça, Revizyon')).toBeVisible();
      // Parça CORE kaydından seçilir; örnek veride malzeme bulunmazsa elle yazılır.
      await pencere.getByRole('button', { name: 'Parça', exact: true }).click();
      await page.getByRole('combobox', { name: 'Parça ara' }).fill('ORN');
      const secenek = page.getByRole('listbox', { name: 'Parça' }).getByRole('option').first();
      if (await secenek.waitFor({ timeout: 5000 }).then(() => true, () => false)) {
        await secenek.click();
      } else {
        await page.keyboard.press('Escape');
        await pencere.getByRole('button', { name: 'Kayıt yoksa elle yaz' }).click();
        await pencere.getByRole('textbox', { name: 'Parça' }).fill('ORN-P-1042');
      }
      await pencere.getByRole('textbox', { name: 'DWG no (isteğe bağlı)' }).fill('ORN-DWG-1042');
      await pencere.getByRole('textbox', { name: 'Revizyon' }).fill('B');
      await expect(yukle).toBeEnabled();
      await resim('yukleme-penceresi');
      await yukle.click();
      await expect(page.getByRole('dialog')).toHaveCount(0);
      // Türsüz ikinci dosya: Tür süzgecinin "Türsüz" seçeneği için. Süren yükleme varken yeni seçim alınmaz; önce ilki biter.
      await expect(page.getByText(RESIM).first()).toBeVisible();
      await expect(page.getByRole('button', { name: 'Dosya yükle' })).toBeEnabled();
      await page.locator('input[type="file"][multiple]').setInputFiles([{ name: 'ORN-4179-toplanti-notu.pdf', mimeType: 'application/pdf', buffer: PDF(`not ${ek}`) }]);
      await page.getByRole('dialog').getByRole('button', { name: 'Yükle', exact: true }).click();
      await expect(page.getByRole('dialog')).toHaveCount(0);
    }
    await expect(satir.first()).toBeVisible();
    await expect(page.getByText('ORN-4179-toplanti-notu.pdf').first()).toBeVisible();
    await expect(page.getByText('Müşteri teknik resim').first()).toBeVisible();
    if ((page.viewportSize()?.width ?? 0) >= 768) {
      const liste = page.locator('.tc-od-dosya-liste');
      await expect(liste.getByRole('columnheader', { name: /^Tür/ })).toBeVisible();
      await expect(liste.getByRole('columnheader', { name: /^Revizyon/ })).toBeVisible();
    }
    // 4188: geniş ekranda alan sütunları yana kaydırmadan sığar (ağaç düğmeye döner, Yükleyen/Boyut/Sürüm panelde kalır).
    // Yüklemeden sonra açık kalan önizleme paneli de ağacı gizler; kural panelsiz, klasör yeniden açılarak ölçülür.
    if ((page.viewportSize()?.width ?? 0) >= 1024) {
      await ac('/ortak-dosyalar');
      await klasorAc(page, ad);
      await expect(page.getByText(RESIM).first()).toBeVisible();
      await expect(page.locator('.tc-od-panel')).toHaveCount(0);
      const kap = page.locator('.tc-od-dosya-liste .tc-tablo-kap');
      await expect(page.getByRole('navigation', { name: 'Klasör ağacı' })).toBeHidden();
      await expect(page.getByRole('button', { name: 'Klasörler ve listeler', exact: true })).toBeVisible();
      expect(await kap.evaluate((k) => k.scrollWidth - k.clientWidth)).toBeLessThanOrEqual(0);
      await page.getByRole('button', { name: 'Klasörler ve listeler', exact: true }).click();
      await expect(page.getByRole('navigation', { name: 'Klasör ağacı' })).toBeVisible();
      await page.getByRole('button', { name: 'Klasörler ve listeler', exact: true }).click();
    }
    const suzgec = page.getByRole('group', { name: 'Belge türü' });
    await suzgec.getByRole('button', { name: 'Türsüz' }).click();
    await expect(page.getByText(RESIM)).toHaveCount(0);
    // 4188: süzgeç alan sütunlarını gizlese de yerleşim zıplamaz; ağaç düğmede kalır.
    if ((page.viewportSize()?.width ?? 0) >= 1024) await expect(page.getByRole('navigation', { name: 'Klasör ağacı' })).toBeHidden();
    await suzgec.getByRole('button', { name: 'Tüm türler' }).click();
    await expect(page.getByText(RESIM).first()).toBeVisible();
    await page.locator('.tc-od-dosya-liste').scrollIntoViewIfNeeded();
    await resim('tablo');
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    await page.getByText(RESIM).first().click();
    const panel = page.getByRole('complementary', { name: `${RESIM} önizleme` });
    const bilgiler = panel.getByRole('region', { name: 'Belge bilgileri' });
    await expect(bilgiler.getByText('Müşteri teknik resim')).toBeVisible();
    await expect(bilgiler.getByText('ORN-DWG-1042')).toBeVisible();
    await bilgiler.scrollIntoViewIfNeeded();
    await resim('panel');
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  });

  test('Son eklenenler tam genişlik tabloda Tür ve alan sütunlarını gösterir', async ({ page, ac }, bilgi) => {
    await ac('/ortak-dosyalar/son-eklenenler');
    // Temiz veritabanında bu test yüklemeden önce koşabilir: liste boşsa Tür sütunu aranmaz.
    await expect(page.getByText('Son eklenenler', { exact: true }).first()).toBeAttached();
    const tablo = page.getByRole('table', { name: 'Dosyalar' });
    if ((page.viewportSize()?.width ?? 0) >= 1024 && await tablo.isVisible() && await page.getByText('ORN-4179-flans-cizimi.pdf').count() > 0) {
      await expect(page.getByRole('columnheader', { name: /^Tür/ })).toBeVisible();
    }
    await page.screenshot({ path: bilgi.outputPath('son-eklenenler.png') });
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  });

  test('Ayarlar: yönetici belge türlerini ve ayrıntı alanlarını görür', async ({ page, ac }, bilgi) => {
    await ac('/ortak-dosyalar/ayarlar');
    const turler = page.getByRole('region', { name: 'Belge türleri' }).or(page.getByRole('heading', { name: 'Belge türleri' }));
    await expect(turler.first()).toBeVisible();
    await turler.first().scrollIntoViewIfNeeded();
    await expect(page.getByText('Müşteri teknik resim').first()).toBeVisible();
    await page.screenshot({ path: bilgi.outputPath('ayarlar.png') });
    // Düzenle düğmesi telefonda da kartta görünür (eylem sütunu kayıt kartında yalnız sağa sabitse kalır).
    for (const [ad, baslik] of [['Müşteri teknik resim', 'Belge türü · Müşteri teknik resim'], ['DWG no', 'Alan · DWG no']] as const) {
      const dugme = page.getByRole('button', { name: `${ad} düzenle` });
      await dugme.scrollIntoViewIfNeeded();
      await expect(dugme).toBeVisible();
      await dugme.click();
      const pencere = page.getByRole('dialog', { name: baslik });
      await expect(pencere).toBeVisible();
      await pencere.getByRole('button', { name: 'Vazgeç' }).click();
      await expect(pencere).toHaveCount(0);
    }
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  });
});

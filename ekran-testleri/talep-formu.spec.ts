import { expect, tasmaOlc, test } from './ortak.ts';

// 4088: Yeni talep formu ortak form düzeninde. Eksik gönderimde yalnız düğme çubuğu yapışır (telefonda %130 yazıda da alanı örtmez);
// 4439: form tek çerçevede; kalemler ortak kalem tablosunda, dar kapta iki sütunlu kart. Yazma gitmez.
test.use({ hesap: 'ornek.satinalma' });

test.describe('4088 Yeni talep formu', () => {
  test('eksik gönderim: hata alanın altında, özet akışta, yapışan çubuk kısa; kalem kartı düzeni', async ({ page, ag, ac }) => {
    await ac('/satin-alma/talepler?bolum=yeni');
    const genislik = page.viewportSize()?.width ?? 1280;
    // Telefonda %130 yazı: en kötü durumda çubuk yüksekliği ölçülür.
    if (genislik < 768) await page.evaluate(() => { document.documentElement.style.zoom = '1.3'; });
    const gonder = page.getByRole('button', { name: 'Talebi gönder' });
    await expect(gonder).toBeVisible({ timeout: 15_000 });
    await gonder.click();
    const ozet = page.getByRole('alert').filter({ hasText: 'Gönderilmedi' });
    await expect(ozet).toBeVisible();
    await expect(page.getByText('Miktarı girin.', { exact: true })).toBeVisible();
    const cubuk = page.locator('.tc-feylem');
    expect(await cubuk.evaluate((e) => getComputedStyle(e).position)).toBe('sticky');
    expect((await cubuk.boundingBox())?.height ?? 999).toBeLessThanOrEqual(120);
    expect(await ozet.evaluate((e) => e.closest('.tc-feylem') === null)).toBe(true);

    // 4439: tek çerçeve; kalemler ortak kalem tablosunda. Geniş kapta tek satır, dar kapta iki sütunlu kart; kalem seçimi satırın hücresinde.
    await expect(page.locator('.sa-talep-belge')).toHaveCount(1);
    await expect(page.locator('.sa-talep .tc-fbolum')).toHaveCount(0);
    const kalem = page.getByRole('listitem', { name: 'Kalem 1' });
    const hucre = (ad: string) => kalem.locator(`.tc-kt-hucre[data-baslik^="${ad}"]`);
    await expect(hucre('Malzeme').getByRole('combobox', { name: 'Malzeme' })).toBeVisible();
    const ust = async (ad: string) => (await hucre(ad).boundingBox())?.y ?? -1;
    const tablo = (await page.locator('.sa-talep-kalemler .tc-kt').boundingBox())?.width ?? 0;
    if (tablo >= 720) {
      await expect(page.locator('.sa-talep-kalemler .tc-kt-baslik')).toBeVisible();
      expect(await ust('Miktar')).toBe(await ust('Malzeme'));
      expect(await ust('Üretim emri')).toBe(await ust('Malzeme'));
    } else {
      await expect(page.locator('.sa-talep-kalemler .tc-kt-baslik')).toBeHidden();
      expect(await ust('Miktar')).toBeGreaterThan(await ust('Malzeme'));
      expect(await ust('Birim')).toBe(await ust('Miktar'));
    }
    // Eylem düğmeleri dokunmaya yeter (44 px dar ekranda).
    const ayrinti = kalem.getByRole('button', { name: /^Kalem 1 ayrıntı/ });
    if (genislik < 1024) expect((await ayrinti.boundingBox())?.width ?? 0).toBeGreaterThanOrEqual(44);
    // "Adıyla yazın" arama listesinin altında; ayrıntı tablonun içinde satırın altında açılır.
    await hucre('Malzeme').getByRole('combobox', { name: 'Malzeme' }).click();
    await expect(page.getByRole('button', { name: 'Adıyla yazın' })).toBeVisible();
    // Liste kaydırılırken seçenek kendi içeriğinden kısa olmaz; olursa uzun ad alttaki seçenekle çakışır.
    const secenekler = page.getByRole('listbox', { name: /kartları$/ }).getByRole('option');
    await expect(secenekler.first()).toBeVisible();
    const ezilen = await secenekler.evaluateAll((l) => l.filter((o) => o.scrollHeight > o.clientHeight + 1).length);
    expect(ezilen).toBe(0);
    // 4540 (2): liste gövdede geniş açılır ve formun üstünü örtebilir; Escape ile kapanır.
    await page.keyboard.press('Escape');
    await expect(page.getByRole('listbox', { name: /kartları$/ })).toBeHidden();
    await ayrinti.click();
    await expect(kalem.locator('.tc-kt-ayrinti').getByLabel('Kalem açıklaması')).toBeVisible();
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    expect(ag.yazmalar).toEqual([]);
  });

  // 4689: tarayıcının kendi öneri listesi dar ve kutudan kayık açılıyordu.
  test('Kategori listesi kutunun altında, kutuyla aynı genişlikte açılır; seçilen ve yazılan ad alanda kalır', async ({ page, ag, ac }) => {
    await ac('/satin-alma/talepler?bolum=yeni');
    const alan = page.getByRole('combobox', { name: 'Kategori' });
    await expect(alan).toBeVisible({ timeout: 15_000 });
    await alan.click();
    const liste = page.getByRole('listbox', { name: 'Kategori' });
    await expect(liste.getByRole('option')).toHaveText(['Malzeme', 'Hizmet', 'Dış üretim', 'İdari işler', 'Takımhane']);
    const kutu = (await alan.boundingBox())!;
    const katman = (await page.locator('.tc-oneri-acilir').boundingBox())!;
    expect(Math.abs(katman.x - kutu.x)).toBeLessThanOrEqual(1);
    expect(Math.abs(katman.width - kutu.width)).toBeLessThanOrEqual(1);
    // Yardım satırı listenin altından kesik görünmez.
    await expect(page.getByText('Listede yoksa yeni ad yazılabilir.')).toBeHidden();
    // Kutuyu örtmez: ya altında ya üstünde açılır.
    expect(katman.y >= kutu.y + kutu.height || katman.y + katman.height <= kutu.y).toBe(true);
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    await liste.getByRole('option', { name: 'Takımhane' }).click();
    await expect(liste).toBeHidden();
    await expect(alan).toHaveValue('Takımhane');
    await alan.fill('ORN Kalıphane');
    await expect(page.getByText('Listede yok; yazdığınız ad kullanılır.')).toBeVisible();
    // Escape yalnız listeyi kapatır; form ve yazılan ad durur.
    await alan.press('Escape');
    await expect(page.getByText('Listede yok; yazdığınız ad kullanılır.')).toBeHidden();
    await expect(alan).toHaveValue('ORN Kalıphane');
    expect(ag.yazmalar).toEqual([]);
  });
});

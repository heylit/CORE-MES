import { expect, kesilenBasliklar, tasmaOlc, test } from './ortak.ts';

// Ortak Dosyalar, kayda bağlı klasörler (kart 3288): klasör görünümü ve yönetici Ayarlar'ı 360, 768 ve 1280'de taşmadan açılır.
// Yalnız gezinir; komut düğmelerine basılmaz (örnek veri değişmez).
test.describe('ortak dosyalar, kayda bağlı klasörler', () => {
  test('klasör görünümü: ağaç araması görünür, sayfa yatay taşmaz', async ({ page, ag, ac }) => {
    await ac('/ortak-dosyalar');
    await expect(page.getByRole('main').getByRole('heading', { name: 'Ortak Dosyalar' })).toBeVisible();
    await expect(page.getByLabel('Bu klasörde ara')).toBeVisible();
    // Ağaç dar ekranda, önizleme açıkken ve son açılan klasörde alan sütunu varken (4188) düğmeye döner; sayfa son klasörü hatırlar.
    // Genişliğe değil düğmenin görünmesine bakılır, önceki testin bıraktığı klasörden bağımsız kalır.
    const agacAc = page.getByRole('button', { name: 'Klasörler ve listeler', exact: true });
    const klasorAra = page.getByLabel('Klasör ara');
    // Ağaç veri gelince düğmeye katlanabilir (4188); açma katlanmadan sonra yeniden denenir.
    await expect(async () => {
      if (!(await klasorAra.isVisible()) && await agacAc.isVisible()) await agacAc.click();
      await expect(klasorAra).toBeVisible({ timeout: 1000 });
    }).toPass();
    expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
    expect(await kesilenBasliklar(page)).toEqual([]);
    expect(ag.hatalar).toEqual([]);
    expect(ag.yazmalar).toEqual([]);
  });

  // 4230 Arayüz bakışı: modülün liste düğmesi kuralı temizle düğmesini kutuya yaymıştı; yazınca metin görünür kalır,
  // temizle dokunma ölçüsünü aşmaz ve basınca odak kutuya döner.
  test('Hazır listeler araması: yazınca kutu görünür, temizle küçük kalır, odak kutuya döner', async ({ page, ag, ac }) => {
    await ac('/ortak-dosyalar/hazir/uretim-emri');
    const kutu = page.getByRole('searchbox', { name: 'Emir no ya da malzeme' });
    await kutu.fill('ORN');
    const temizle = page.getByRole('button', { name: 'Aramayı temizle' });
    await expect(temizle).toBeVisible();
    const kutuKutusu = await kutu.boundingBox();
    const temizleKutusu = await temizle.boundingBox();
    expect(kutuKutusu?.width ?? 0, 'kutu genişliği').toBeGreaterThan(40);
    expect(temizleKutusu?.width ?? 99, 'temizle genişliği').toBeLessThanOrEqual(44);
    await temizle.click();
    await expect(kutu).toHaveValue('');
    await expect(kutu).toBeFocused();
    expect(ag.hatalar).toEqual([]);
    expect(ag.yazmalar).toEqual([]);
  });

  test('Ayarlar: ikinci menüde, kartları görünür, dosya araması yok, sayfa yatay taşmaz', async ({ page, ag, ac }) => {
    await ac('/ortak-dosyalar/ayarlar');
    await expect(page.getByRole('navigation', { name: /Ortak Dosyalar menüsü/ }).locator('[aria-current="page"]')).toHaveText(/Ayarlar/);
    for (const baslik of ['Müşteriler klasörü', 'Alt klasör şablonu', 'Açılamayan klasörler', 'Mevcut kayıtlar için klasör aç']) {
      await expect(page.getByText(baslik, { exact: true })).toBeVisible();
    }
    await expect(page.getByLabel(/klasörde ara|Dosya ara/)).toHaveCount(0);
    expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
    expect(await kesilenBasliklar(page)).toEqual([]);
    expect(ag.hatalar).toEqual([]);
    expect(ag.yazmalar).toEqual([]);
  });
});

// Klasörü açılmamış kayıtta "Klasör" bağlantısı çizilmez ve ağ hatası üretmez (sunucu null döner; 0002, PR #1968 ekran kırmızısı).
// Yönetici olmayan hesapla: bağlantı Ortak Dosyalar sayfası olmayan kişide istek de atmaz.
test.describe('kayıt ekranında Klasör bağlantısı, yönetici olmayan hesap', () => {
  test.use({ hesap: 'ornek.satis' });
  test('firma ayrıntısı: klasörü olmayan firmada bağlantı yok, ağ hatası yok', async ({ page, ag, ac }) => {
    await ac('/musteri-tedarikci');
    await page.getByRole('row').filter({ visible: true }).nth(1).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.waitForLoadState('networkidle');
    await expect(page.getByRole('dialog').getByRole('link', { name: 'Klasör' })).toHaveCount(0);
    expect(ag.hatalar).toEqual([]);
    expect(ag.yazmalar).toEqual([]);
  });
});

// 5357: müşteri ve proje süzgeci projeleri okuyabilende çizilir; sayfa operatör rolünde yoktur.
test.describe('Son eklenenler, projeleri okuyan hesap', () => {
  test.use({ hesap: 'ornek.planlama' });
  test('müşteri ve proje süzgeci çizilir', async ({ page, ag, ac }) => {
    await ac('/ortak-dosyalar/son-eklenenler');
    await expect(page.getByText('Müşteri: tümü')).toBeVisible();
    await expect(page.getByText('Proje: tümü')).toBeVisible();
    expect(ag.hatalar).toEqual([]);
  });
});
test.describe('Son eklenenler, projeleri okumayan hesap', () => {
  test.use({ hesap: 'ornek.vardiya' });
  test('süzgeç çizilmez, liste açılır, ağ hatası yok, sayfa yatay taşmaz', async ({ page, ag, ac }) => {
    await ac('/ortak-dosyalar/son-eklenenler');
    await expect(page.getByLabel('Dosya ara')).toBeVisible();
    await expect(page.getByText('Son eklenenler', { exact: true }).last()).toBeVisible();
    await expect(page.getByText(/^(Müşteri|Proje): tümü$/)).toHaveCount(0);
    expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
    expect(ag.hatalar).toEqual([]);
  });
});
test.describe('Ortak Dosyalar, operatör hesabı', () => {
  test.use({ hesap: 'ornek.operator1' });
  test('adres açılınca yetki iletisi görünür, dosya listesi çizilmez', async ({ page, ac }) => {
    await ac('/ortak-dosyalar');
    await expect(page.getByText('Bu sayfayı görme yetkiniz yok.')).toBeVisible();
    await expect(page.getByLabel('Bu klasörde ara')).toHaveCount(0);
  });
});

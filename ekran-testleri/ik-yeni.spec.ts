import type { Page } from '@playwright/test';
import { expect, tasmaOlc, test } from './ortak.ts';

// İK'nın TS ekranı (199 b, 209 a; 1614 ile /ik ve /ik-islemlerim adresinde, eski çerçeve kalktı). Her parça (P1-P6)
// kendi ana akışını aşağıda kendi `test.describe` bloğuna ekler; bloklar birbirine dokunmaz.

// Alanın alt sayfası: sekmenin altındaki düğme.
const sayfa = (page: Page, alan: string, ad: string) => page.getByRole('group', { name: `${alan} sayfaları` }).getByRole('button', { name: ad, exact: true });

test.describe('Y0 iskelet', () => {
  test.use({ hesap: 'ornek.yonetici' });

  test('İK yeni ekranı açılır, altı alan sekmedir, ağ hatası yok', async ({ page, ag, ac }) => {
    await ac('/ik');
    await expect(page.getByRole('tab', { name: 'Bugün', selected: true })).toBeVisible();
    await page.getByRole('tab', { name: 'Zaman' }).click();
    await expect(page).toHaveURL(/\/ik\/izinler$/);
    const zaman = page.getByRole('group', { name: 'Zaman sayfaları' });
    await zaman.getByRole('button', { name: 'Vardiyalar ve tatiller' }).click();
    await expect(page).toHaveURL(/\/ik\/vardiya$/);
    await expect(page.getByRole('tab', { name: 'Zaman', selected: true })).toBeVisible();
    await zaman.getByRole('button', { name: 'PDKS aktar' }).click();
    await expect(page).toHaveURL(/\/ik\/pdks$/);
    await expect(zaman.getByRole('button', { name: 'PDKS aktar', pressed: true })).toBeVisible();
    await ac('/ik-islemlerim');
    await expect(page.getByRole('tab', { name: 'Benim sayfam', selected: true })).toBeVisible();
    expect(ag.hatalar).toEqual([]);
    expect(ag.yazmalar).toEqual([]);
  });
});

// P1 personel
test.describe('P1 personel', () => {
  test.use({ hesap: 'ornek.yonetici' });

  test('Personel listesi ve Organizasyon açılır; yeni personel formu yazmadan kapanır; yatay taşma yok', async ({ page, ag, ac }) => {
    await ac('/ik/personel');
    await expect(page.getByRole('heading', { name: 'Personel', exact: true })).toBeVisible();
    await expect(page.getByRole('table', { name: 'Personel listesi' }).or(page.getByText(/Henüz personel yok|Sonuç bulunamadı/)).first()).toBeVisible();
    expect((await tasmaOlc(page)).belge, 'personel listesi yatay taşması').toBe(0);
    await page.getByRole('button', { name: 'Personel ekle' }).click();
    const pencere = page.getByRole('dialog', { name: 'Yeni personel' });
    await expect(pencere).toBeVisible();
    expect((await tasmaOlc(page)).belge, 'yeni personel formu yatay taşması').toBe(0);
    await pencere.getByRole('button', { name: 'Vazgeç' }).click();
    await expect(pencere).toBeHidden();
    await sayfa(page, 'Çalışanlar', 'Organizasyon').click();
    await expect(page).toHaveURL(/\/ik\/organizasyon$/);
    await expect(page.getByRole('heading', { name: 'Organizasyon', exact: true })).toBeVisible();
    expect((await tasmaOlc(page)).belge, 'organizasyon yatay taşması').toBe(0);
    expect(ag.hatalar).toEqual([]);
    expect(ag.yazmalar).toEqual([]);
  });
});
// P2 izin-devam
test.describe('P2 izin ve devam', () => {
  test.use({ hesap: 'ornek.yonetici' });

  test('İzinler, Devam ve mesai ve Puantaj açılır; okumada yazma ve ağ hatası yok', async ({ page, ag, ac }) => {
    await ac('/ik/izinler');
    await expect(page.getByRole('heading', { name: 'İzinler' })).toBeVisible();
    await expect(page.getByRole('tab', { name: 'Talepler', selected: true })).toBeVisible();
    // Yazdırılan formda belge görünür, uygulamanın geri kalanı çıkmaz.
    await page.getByRole('button', { name: 'Form', exact: true }).first().click();
    const belge = page.getByRole('heading', { name: /talep ve onay formu$/, level: 1 });
    await page.emulateMedia({ media: 'print' });
    await expect(belge).toBeVisible();
    await expect(page.getByText('Talep eden çalışan')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Yazdır' })).toBeHidden();
    await expect(page.getByRole('button', { name: 'Form', exact: true })).toHaveCount(0);
    await page.emulateMedia({ media: 'screen' });
    await page.getByRole('button', { name: 'Kapat' }).click();
    await page.getByRole('tab', { name: 'Takvim' }).click();
    await expect(page.getByRole('group', { name: 'Ay', exact: true })).toBeVisible();
    await ac('/ik/devam');
    await expect(page.getByRole('heading', { name: 'Devam ve mesai' })).toBeVisible();
    await page.getByRole('tab', { name: 'Puantaj' }).click();
    await expect(page.getByRole('tab', { name: 'Puantaj', selected: true })).toBeVisible();
    await expect(page.getByText('Puantaj yükleniyor')).toHaveCount(0);
    expect(ag.hatalar).toEqual([]);
    expect(ag.yazmalar).toEqual([]);
  });
});
// P3 bordro
test.describe('P3 bordro', () => {
  test.use({ hesap: 'ornek.yonetici' });

  test('Bordro, Hesaplamalar, Maliyet planı ve Ayarlar açılır; okurken yazma ve ağ hatası yok; yatay taşma yok', async ({ page, ag, ac }) => {
    await ac('/ik/bordro');
    await expect(page.getByRole('heading', { name: /^\S+ \d{4} bordrosu$/, level: 2 })).toBeVisible();
    expect((await tasmaOlc(page)).belge, 'bordro yatay taşması').toBe(0);
    await sayfa(page, 'Bordro', 'Hesaplamalar').click();
    await expect(page).toHaveURL(/\/ik\/hesaplamalar$/);
    await expect(page.getByRole('heading', { name: 'Hesaplamalar', level: 2, exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Net → brüt' }).click();
    await expect(page.getByRole('button', { name: 'Net → brüt', pressed: true })).toBeVisible();
    await sayfa(page, 'Bordro', 'Maliyet planı').click();
    await expect(page).toHaveURL(/\/ik\/maliyet-plani$/);
    await expect(page.getByRole('heading', { name: 'Maliyet planı', level: 2, exact: true })).toBeVisible();
    await page.getByRole('tab', { name: 'Yönetim' }).click();
    await sayfa(page, 'Yönetim', 'Ayarlar').click();
    await expect(page).toHaveURL(/\/ik\/ayarlar$/);
    await expect(page.getByRole('heading', { name: 'Ayarlar', level: 2, exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Ücret, vergi ve SGK' }).click();
    await expect(page.getByRole('button', { name: 'Ücret, vergi ve SGK', pressed: true })).toBeVisible();
    expect((await tasmaOlc(page)).belge, 'ayarlar yatay taşması').toBe(0);
    expect(ag.hatalar).toEqual([]);
    expect(ag.yazmalar).toEqual([]);
  });
});
// P4 isealim
test.describe('P4 ise alim, performans ve egitim', () => {
  test.use({ hesap: 'ornek.yonetici' });

  test('Performans, Eğitim ve İşe alım sekmeleri açılır; okurken yazma ve ağ hatası yok; yatay taşma yok', async ({ page, ag, ac }) => {
    await ac('/ik/performans');
    await expect(page.getByRole('heading', { name: 'Performans', level: 2, exact: true })).toBeVisible();
    expect((await tasmaOlc(page)).belge, 'performans yatay taşması').toBe(0);
    await sayfa(page, 'Gelişim', 'Eğitim').click();
    await expect(page).toHaveURL(/\/ik\/egitim$/);
    await expect(page.getByRole('heading', { name: 'Eğitim', level: 2, exact: true })).toBeVisible();
    await sayfa(page, 'Gelişim', 'İşe alım').click();
    await expect(page).toHaveURL(/\/ik\/ise-alim$/);
    await expect(page.getByRole('heading', { name: 'İşe alım', level: 2, exact: true })).toBeVisible();
    for (const sekme of ['Görüşmeler', 'Aday karşılaştırma', 'Pozisyonlar', 'Soru bankası', 'Aday süreci']) {
      await page.getByRole('tab', { name: new RegExp(`^${sekme}`) }).click();
      await expect(page.getByRole('tab', { name: new RegExp(`^${sekme}`), selected: true })).toBeVisible();
    }
    expect((await tasmaOlc(page)).belge, 'işe alım yatay taşması').toBe(0);
    expect(ag.hatalar).toEqual([]);
    expect(ag.yazmalar).toEqual([]);
  });
});
// P5 analiz
test.describe('P5 analiz', () => {
  test.use({ hesap: 'ornek.yonetici' });

  test('Bugün, Raporlar ve Değişiklik günlüğü açılır; okurken yazma ve ağ hatası yok', async ({ page, ag, ac }) => {
    await ac('/ik');
    await expect(page.getByRole('heading', { name: 'Bugün', level: 2, exact: true })).toBeVisible();
    expect((await tasmaOlc(page)).belge, 'Bugün yatay taşması').toBe(0);
    await ac('/ik/yapilacaklar');
    await expect(page).toHaveURL(/\/ik$/);
    await page.getByRole('tab', { name: 'Yönetim' }).click();
    await expect(page).toHaveURL(/\/ik\/raporlar$/);
    await expect(page.getByRole('heading', { name: 'Raporlar' })).toBeVisible();
    await sayfa(page, 'Yönetim', 'Değişiklik günlüğü').click();
    await expect(page).toHaveURL(/\/ik\/gunluk$/);
    await page.getByRole('searchbox', { name: 'Günlükte ara' }).fill('bu metin hiçbir kayıtta yok');
    await expect(page.getByText(/Bu ölçütlerde değişiklik yok/)).toBeVisible();
    expect(ag.hatalar).toEqual([]);
    expect(ag.yazmalar).toEqual([]);
  });
});
// P6 islemlerim
test.describe('P6 islemlerim', () => {
  test.use({ hesap: 'ornek.yonetici' });

  test('altı sekme açılır, izin takvimi Ekip sekmesindedir, yazma ve ağ hatası yok', async ({ page, ag, ac }) => {
    await ac('/ik-islemlerim');
    await expect(page.getByRole('tab', { name: 'Benim sayfam', selected: true })).toBeVisible();
    for (const [sekme, adres, baslik] of [
      ['İzinlerim', 'izinlerim', 'İzinlerim'], ['Bordrolarım', 'bordrolarim', 'Bordrolarım'], ['Mesailerim', 'mesailerim', 'Mesailerim'],
      ['Onaylar', 'onaylar', 'Onaylar'], ['Ekip ve izin takvimi', 'ekip', 'Ekip'],
    ] as const) {
      await page.getByRole('tab', { name: sekme }).click();
      await expect(page).toHaveURL(new RegExp(`/ik-islemlerim/${adres}$`));
      await expect(page.getByRole('heading', { name: baslik, level: 2, exact: true })).toBeVisible();
    }
    await page.getByRole('group', { name: 'Ekip görünümü' }).getByRole('button', { name: 'İzin takvimi' }).click();
    await expect(page).toHaveURL(/\/ik-islemlerim\/ekip-takvimi$/);
    await expect(page.getByRole('heading', { name: 'İzin takvimi', level: 2, exact: true })).toBeVisible();
    expect(ag.hatalar).toEqual([]);
    expect(ag.yazmalar).toEqual([]);
  });
});

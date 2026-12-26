import { expect, tasmaOlc, test } from './ortak.ts';

// Ayarlar ve raporlar (3561, 3308, 5121): planın raporları, ayarları, verisi, maliyetleri ve geçmişi tek sayfanın yerleridir. Genişte solda
// aranabilir liste, sağda açık yer; dar ekranda önce liste, sonra yer. Her genişlikte (360, 768, 1280) tam işlevlidir, yatay taşmaz.
const YERLER = [
  ['eksik', 'Eksik veriler'], ['denetim', 'Veri hataları'], ['saglik', 'Plan ne kadar tuttu'], ['analiz', 'Planlama analizi'],
  ['zaman', 'Yön ve zaman'], ['tampon', 'Tampon'], ['kisit', 'Uyulacak kurallar'], ['oncelik', 'Öncelik ve bedel'], ['fason', 'Fason süreleri'], ['motor', 'Motor'], ['sistem', 'Sistem'],
  ['kontrol', 'Bütün plan ayarları'], ['tezgahlar', 'Tezgâhlar'], ['rotalar', 'Ürün ve rota'], ['takvim', 'Takvim ve duruşlar'], ['personel', 'Personel'], ['malzeme', 'Malzeme'],
  ['aparat', 'Fasoncu ve aparat'], ['matris', 'Tezgâh ayar süreleri'], ['katalog', 'Kural açıklamaları'], ['maliyet', 'Birim maliyetler'], ['plan-maliyeti', 'Planın maliyeti'], ['gider', 'Genel gider'],
  ['defter', 'Kararlar'], ['iz', 'Kim ne değiştirdi'],
] as const;

test.describe('yönetici', () => {
  test.use({ hesap: 'ornek.yonetici' });

  test('Ayarlar ve raporlar: her yer listeden açılır, adres yeri taşır, arama süzer; yatay taşma ve yazma yok', async ({ page, ac, ag }, bilgi) => {
    test.setTimeout(120_000);
    await ac('/plan/ayarlar');
    await expect(page.getByRole('heading', { name: 'Ayarlar ve raporlar', level: 1 })).toBeVisible({ timeout: 20_000 });
    const liste = page.getByRole('navigation', { name: 'Ayarlar ve raporlar', exact: true });
    await expect(liste.getByRole('link')).toHaveText(YERLER.map(([, ad]) => new RegExp(`^${ad}`)));
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    await page.screenshot({ path: `/tmp/tmiv2-ekran/5121-ayarlar-liste-${bilgi.project.name}.png` });
    await liste.getByRole('searchbox', { name: 'Ayar ya da rapor ara' }).fill('kira');
    await expect(liste.getByRole('link')).toHaveText([/^Genel gider/]);
    await liste.getByRole('searchbox', { name: 'Ayar ya da rapor ara' }).fill('');
    for (const [yer, ad] of YERLER) {
      if (!(await liste.isVisible())) await page.getByRole('link', { name: 'Listeye dön' }).click();
      await liste.locator(`a[href="/plan/ayarlar?yer=${yer}"]`).click();
      await expect(page).toHaveURL(new RegExp(`yer=${yer}$`));
      const ic = page.locator(`[data-yer="${yer}"]`);
      await expect(ic.getByRole('heading', { name: ad, level: 2 })).toBeVisible();
      await expect(ic.locator('[aria-busy="true"]')).toHaveCount(0, { timeout: 15_000 });
      expect((await tasmaOlc(page)).belge, yer).toBeLessThanOrEqual(0);
    }
    expect(ag.yazmalar).toEqual([]);
    expect(ag.hatalar).toEqual([]);
  });

  test('eski Veri, Raporlar, Maliyet ve ayar adresleri kendi yerine yönlenir', async ({ page, ac }) => {
    for (const [eski, yer] of [
      ['/plan/motor-ayarlari', 'motor'], ['/plan/ayarlar?bolum=kisitlar', 'kisit'], ['/plan/veri?bolum=kisitlar', 'katalog'], ['/plan?ekran=veri&bolum=kisitlar', 'katalog'],
      ['/plan?ekran=gecmis&bolum=iz', 'iz'], ['/plan/raporlar?bolum=analiz', 'analiz'], ['/plan/maliyet', 'maliyet'], ['/plan/maliyetler?bolum=giderler', 'gider'],
    ] as const) {
      await ac(eski);
      await expect(page, eski).toHaveURL(new RegExp(`/plan/ayarlar\\?yer=${yer}$`));
      await expect(page.locator(`[data-yer="${yer}"]`)).toBeVisible();
    }
    await ac('/plan/studio');
    await expect(page).toHaveURL(/\/plan$/);
  });

  test('Motor ve Sistem alanları yöneticide yazılabilir', async ({ page, ac, ag }) => {
    await ac('/plan/ayarlar?yer=motor');
    await expect(page.getByLabel('Sıralama kuralı')).toBeVisible({ timeout: 20_000 });
    await ac('/plan/ayarlar?yer=sistem');
    await expect(page.getByLabel('Plan motorunun ufku (gün)')).toBeVisible({ timeout: 20_000 });
    await expect(page.getByLabel('Plan motorunun zaman dilimi')).toBeVisible();
    expect(ag.hatalar).toEqual([]);
  });
});

test.describe('müdür (fabrika müdürü)', () => {
  test.use({ hesap: 'ornek.mudur' });

  test('Sistem grubunda ufuk, dilim ve dört göz yalnız okunur (fabrika müdürü bunları değiştiremez); yatay taşma yok', async ({ page, ac, ag }, bilgi) => {
    await ac('/plan/ayarlar?yer=sistem');
    await expect(page.getByRole('heading', { name: 'Sistem', level: 2 })).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText('Plan onayında dört göz kuralı')).toBeVisible({ timeout: 10_000 });
    await expect(page.getByLabel('Plan onayında dört göz kuralı')).toHaveCount(0);
    await expect(page.getByLabel('Plan motorunun ufku (gün)')).toHaveCount(0);
    await expect(page.getByLabel('Plan motorunun zaman dilimi')).toHaveCount(0);
    await expect(page.getByText('Plan motorunun ufku (gün)')).toBeVisible();
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    await page.screenshot({ path: `/tmp/tmiv2-ekran/3561-ayarlar-sistem-mudur-${bilgi.project.name}.png` });
    expect(ag.hatalar).toEqual([]);
  });
});

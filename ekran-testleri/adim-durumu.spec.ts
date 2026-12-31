import type { Locator, Page } from '@playwright/test';
import { ayrintilariAc, expect, test } from './ortak.ts';

// Adımlar (2893, 3581, 5655, 5661): tek emrin adımları emir sayfasında tek tabloda satır satır görünür; hazırlık ve kontrol hücresi
// iş emri penceresini kendi konusunda açar. Emre listedeki adım penceresinin "Emri aç" bağlantısıyla girilir.
test.use({ hesap: 'ornek.planlama' });

const emriAc = async (page: Page, ac: (yol: string) => Promise<void>): Promise<void> => {
  await ac('/uretim-emirleri');
  const liste = page.getByRole('table', { name: 'Üretim emirleri' });
  await expect(liste).toBeVisible();
  if ((page.viewportSize()?.width ?? 0) < 768) await ayrintilariAc(liste);
  await liste.getByRole('button', { name: /^\S+, OP \d+/ }).first().click();
  const panel = page.getByRole('dialog', { name: /· OP \d+ / });
  // "Bu OP'ye özel" bölümü panel açıldıktan sonra yüklenir ve "Emri aç"ı aşağı iter; yüklenirken basılırsa tık kayar, adres değişmez.
  await expect(panel.getByRole('region', { name: 'Bu OP\'ye özel' }).getByText('Yükleniyor…')).toHaveCount(0);
  await panel.getByRole('link', { name: 'Emri aç' }).click();
  await expect(page).toHaveURL(/\/uretim-emirleri\/\d+/);
};

const isTablosu = (page: Page) => page.getByRole('table', { name: 'İş emirleri' });
const tasma = (page: Page): Promise<number> => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
// 5767: hücre iş emri penceresini açar, basılan hücrenin konusu seçili gelir.
const isPenceresi = async (page: Page, konu: RegExp): Promise<Locator> => {
  const p = page.getByRole('dialog', { name: /^OP \d+ / });
  await expect(p.getByRole('tab', { name: konu, selected: true })).toBeVisible();
  return p;
};
const hazirlikAc = async (page: Page): Promise<Locator> => {
  await isTablosu(page).getByRole('button', { name: /^OP \d+ hazırlık: [1-9]/ }).first().click();
  return isPenceresi(page, /^Hazırlık/);
};
const kontrolAc = async (page: Page): Promise<Locator> => {
  await isTablosu(page).getByRole('button', { name: /^OP \d+ kontrol listesi: / }).first().click();
  return isPenceresi(page, /^Kalite/);
};

test('listeden emir açılır, adımlar ve durum süzgeci görünür, hazırlık penceresi açılıp kapanır', async ({ page, ag, ac }) => {
  await emriAc(page, ac);
  const tablo = isTablosu(page);
  await expect(tablo.getByRole('row').nth(1)).toBeVisible();
  await expect(page.locator('.tc-iet-suzgec')).toBeVisible();
  await expect(tablo.getByRole('button', { name: /^(Aç|Kapat): / })).toHaveCount(0);
  expect(await tasma(page), 'sayfa yatay taşmaz').toBeLessThanOrEqual(0);
  // Test B2: dar ekranda basılan hücre parmak boyunda.
  if ((page.viewportSize()?.width ?? 0) < 768) expect((await tablo.getByRole('button', { name: /^OP \d+ hazırlık: / }).first().boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
  const pencere = await hazirlikAc(page);
  await expect(pencere.getByText('Emir geneli')).toBeVisible();
  expect(await pencere.evaluate((e) => e.scrollWidth - e.clientWidth), 'pencere yana taşmaz').toBeLessThanOrEqual(1);
  await pencere.getByRole('button', { name: 'Kapat' }).first().click();
  await expect(pencere).toBeHidden();
  expect(await tasma(page), 'sayfa yatay taşmaz').toBeLessThanOrEqual(0);
  expect(ag.hatalar).toEqual([]);
  expect(ag.yazmalar, 'okuma ve seçim yazmaz').toEqual([]);
});

// 3322, 3581 (müdür): hazırlık hücresi pencereyi açar; Elle değiştir gerekçe ister, Vazgeç yazmaz. Yazma bu testte yapılmaz.
test.describe('müdür', () => {
  test.use({ hesap: 'ornek.mudur' });
  test('hücreye basılır, pencere ve elle değiştirme alanı açılır, Vazgeç yazmaz', async ({ page, ag, ac }) => {
    await emriAc(page, ac);
    const bolge = await hazirlikAc(page);
    await expect(bolge.getByText(/^Kaynak: /).first()).toBeVisible();
    await bolge.getByRole('button', { name: /^Elle değiştir…/ }).first().click();
    const kutu = bolge.getByRole('group', { name: /elle değiştir$/ });
    await expect(kutu).toBeVisible();
    await kutu.getByRole('button', { name: 'Vazgeç' }).click();
    await expect(kutu).toBeHidden();
    expect(await tasma(page), 'sayfa yatay taşmaz').toBeLessThanOrEqual(0);
    expect(ag.hatalar).toEqual([]);
    expect(ag.yazmalar, 'Vazgeç yazmaz').toEqual([]);
  });
});

// 3249 b: kontrol penceresi (müdür). Kontrol hücresiyle liste açılır; madde satırı ve ekleme düğmeleri görünür, sayfa yatay taşmaz,
// telefonda tik satırı ve düğmeler parmak boyundadır (44 px). Yazma yapılmaz; Madde penceresi Vazgeç ile kapanır.
test.describe('müdür, kontrol penceresi', () => {
  test.use({ hesap: 'ornek.mudur' });
  test('pencere açılır, madde ekleme penceresi açılıp kapanır, sayfa taşmaz', async ({ page, ag, ac }) => {
    await emriAc(page, ac);
    const liste = await kontrolAc(page);
    const madde = liste.getByRole('button', { name: 'Madde', exact: true });
    await expect(madde).toBeVisible();
    const genislik = page.viewportSize()?.width ?? 0;
    // OP kodu tek satırdır (Arayüz K1): kodun yüksekliği bir satırı geçmez.
    const kod = isTablosu(page).locator('.tc-iet-is .tc-emir-kod').first();
    const satir = await kod.evaluate((e) => parseFloat(getComputedStyle(e).lineHeight) || e.getBoundingClientRect().height);
    expect((await kod.boundingBox())?.height ?? 0).toBeLessThanOrEqual(satir + 1);
    if (genislik < 1024) expect((await madde.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
    const telefon = genislik < 768;
    if (telefon) {
      expect((await madde.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
      const kutu = liste.getByRole('checkbox').first();
      if (await kutu.count() > 0) expect((await kutu.locator('xpath=..').boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
    }
    expect(await tasma(page), 'sayfa yatay taşmaz').toBeLessThanOrEqual(0);
    await madde.click();
    const pencere = page.getByRole('dialog').filter({ has: page.getByRole('button', { name: 'Ekle', exact: true }) }).last();
    await expect(pencere.getByRole('button', { name: 'Ekle' })).toBeDisabled();
    await pencere.getByRole('button', { name: 'Vazgeç' }).click();
    await expect(pencere).toBeHidden();
    expect(ag.hatalar).toEqual([]);
    expect(ag.yazmalar, 'açmak ve Vazgeç yazmaz').toEqual([]);
  });
});

// 3249-2 a (müdür): türlü kontrol satırları ve elle eklenmiş madde görünür. Örnek veride türlü madde olmadığından adım durumu cevabına
// uydurma ORN- maddeler eklenir; yetki bayrakları sunucunun gerçek cevabıdır. Elle eklenmiş maddede Kaldır sorar (3494-3 a), sınır dışı
// ölçüm metniyle okunur, ölçüm penceresi uyarır; Vazgeç yazmaz; sayfa üç genişlikte yatay taşmaz.
test.describe('müdür, türlü kontrol', () => {
  test.use({ hesap: 'ornek.mudur' });
  test('kanıt hücreleri, elle maddeyi kaldır sorusu, ölçüm ve kontrol adımı pencereleri; sayfa taşmaz, yazmaz', async ({ page, ag, ac }) => {
    const taban = { aciklama: null, asama: 'hazirlik', tamam: false, kisiAdi: null, zaman: null, kaynak: null, kanit: null, ekleyenAdi: null, eklenme: null, olcum: null, secim: null, fotoOzet: null, sinirDisi: null };
    let yetki = { sablon: false };
    await page.route('**/api/adimli-emirler/*/adim-durumu', async (r) => {
      const c = await r.fetch();
      const g = (await c.json()) as { yetki: typeof yetki; adimlar: { liste: unknown[]; sablon: unknown }[] };
      yetki = g.yetki;
      const [ilk, ...kalan] = g.adimlar;
      if (!ilk) throw new Error('adım yok');
      const maddeler = [
        ...ilk.liste,
        { ...taban, adimId: 990001, ad: 'ORN delik çapı', kontrol: { tur: 'olcum', ad: 'ORN delik çapı', alt: 12, ust: 12.018, birim: 'mm' } },
        { ...taban, adimId: 990002, ad: 'ORN toplam boy', tamam: true, kisiAdi: 'ORN Kişi', zaman: '2026-11-15T05:00:00.000Z', kaynak: 'adim-durumu', kontrol: { tur: 'olcum', ad: 'ORN toplam boy', alt: 24.95, ust: 25.05, birim: 'mm' }, olcum: 25.07, sinirDisi: true },
        { ...taban, adimId: 990003, ad: 'ORN çapak durumu', kontrol: { tur: 'secim', secenekler: ['Çapaksız', 'Hafif, temizlendi', 'Çapaklı'] } },
        { ...taban, adimId: 990004, ad: 'ORN bağlama fotoğrafı', kontrol: { tur: 'foto', aciklama: 'Ayna ve pabuçlar görünsün' } },
        { ...taban, adimId: 990005, ad: 'ORN özel sıkma pabucu', kontrol: null, ekleyenAdi: 'ORN Kişi', eklenme: '2026-11-15T04:00:00.000Z' },
      ];
      await r.fulfill({ response: c, json: { ...g, adimlar: [{ ...ilk, liste: maddeler, sablon: { id: 990021, kod: 'ORN-HAZ', ad: 'ORN hazırlık' } }, ...kalan] } });
    });
    await emriAc(page, ac);
    const liste = await kontrolAc(page);
    await expect(liste.getByText(/25,07 mm · sınır dışı \(\+0,02\)/).filter({ visible: true })).toBeVisible();
    await expect(liste.getByRole('radiogroup', { name: 'ORN çapak durumu' })).toBeVisible();
    await expect(liste.getByRole('button', { name: 'Fotoğraf ekle' })).toBeVisible();
    await expect(liste.getByRole('checkbox', { name: /ORN özel sıkma pabucu$/ })).toBeEnabled();
    await liste.getByRole('button', { name: 'Kaldır: ORN özel sıkma pabucu' }).click();
    const soru = liste.getByRole('group', { name: 'ORN özel sıkma pabucu kaldırılsın mı?' });
    await expect(soru).toBeVisible();
    expect(await tasma(page), 'soru açıkken sayfa taşmaz').toBeLessThanOrEqual(0);
    await soru.getByRole('button', { name: 'Vazgeç' }).click();
    await expect(soru).toBeHidden();
    const genislik = page.viewportSize()?.width ?? 0;
    if (genislik < 768) {
      for (const d of [liste.getByRole('button', { name: 'Değer gir' }), liste.getByRole('radio', { name: 'Çapaksız' })]) {
        expect((await d.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
      }
    }
    expect(await tasma(page), 'sayfa yatay taşmaz').toBeLessThanOrEqual(0);
    await liste.getByRole('button', { name: 'Değer gir' }).click();
    // 3581: ölçüm girişi listede satır içi açılır (ayrı pencere değil).
    const olcum = liste.locator('.tc-ad-hucre-pencere').filter({ has: page.getByLabel('Ölçülen değer (mm)') });
    await olcum.getByLabel('Ölçülen değer (mm)').fill('12,024');
    await expect(olcum.getByRole('status')).toContainText('Sınır dışı.');
    await olcum.getByRole('button', { name: 'Vazgeç' }).click();
    await expect(olcum).toBeHidden();
    await liste.getByRole('button', { name: 'Kontrol adımı', exact: true }).first().click();
    const pencere = page.getByRole('dialog').filter({ has: page.getByRole('radio', { name: 'Seçim' }) }).last();
    await pencere.getByRole('radio', { name: 'Seçim' }).click();
    await expect(pencere.getByRole('textbox', { name: 'Seçenek 2' })).toBeVisible();
    await pencere.getByRole('radio', { name: 'Ölçüm' }).click();
    await expect(pencere.getByLabel('Alt sınır')).toBeVisible();
    await expect(pencere.getByLabel('Şablona da ekle')).toHaveCount(yetki.sablon ? 1 : 0);
    if (yetki.sablon) await expect(pencere.getByLabel('Şablona da ekle')).not.toBeChecked();
    expect(await tasma(page), 'pencere açıkken sayfa yatay taşmaz').toBeLessThanOrEqual(0);
    await pencere.getByRole('button', { name: 'Vazgeç' }).click();
    await expect(pencere).toBeHidden();
    expect(ag.hatalar).toEqual([]);
    expect(ag.yazmalar, 'açmak ve Vazgeç yazmaz').toEqual([]);
  });
});

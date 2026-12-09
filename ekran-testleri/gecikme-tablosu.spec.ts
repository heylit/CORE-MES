import type { Page } from '@playwright/test';
import { expect, test } from './ortak.ts';

// 4319 gecikme tablosu: Açık takipler'de Neden ve Aksiyon sütunları, "Nedeni girilmemiş" cipi ve gecikme kaydı penceresi; 360, 768 ve
// 1280'de sayfa ve pencere yatay taşmaz. Liste ve kayıt sahte cevapla gelir (ortak veritabanına bağlı olmasın). Veriler uydurmadır.
test.use({ hesap: 'ornek.yonetici' });

const sayfaTasmaz = async (page: Page): Promise<void> => {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 'sayfa yatay taşmaz').toBeLessThanOrEqual(0);
};
const satir = (kayit: string, kademe: number, ek: object = {}) => ({
  kaynak: 'malzemeler.kart-onay', kayit, no: `ORN-MK-${kayit}`, baslik: `ORN-Kart onayı ${kayit}`, yol: '/malzemeler', sonGun: null, baslangic: '2030-01-02', kademe,
  gecikmeGun: kademe >= 3 ? kademe - 2 : null, kimde: ['ORN-Kişi 1'], kokNeden: null, aksiyon: null, ...ek,
});
const LISTE = { kesik: false, kapaliKaynak: 0, kayitlar: [
  satir('a', 4, { kokNeden: 'malzeme', aksiyon: { metin: 'ORN-Tedarikçi aranacak', sorumlu: 'ORN-Kişi 1', hedef: '2030-01-10', digerAcik: 1 } }),
  satir('b', 3), satir('c', 2),
] };
const KAYIT = {
  kaynak: 'malzemeler.kart-onay', kayit: 'a', no: 'ORN-MK-a', baslik: 'ORN-Kart onayı a', sonGun: null, kademe: 4, gecikmeGun: 2, kimde: ['ORN-Kişi 1'], acik: true,
  kokNeden: 'malzeme', oneri: null, aciklama: 'ORN- açıklama', surum: 2, degistiren: 'ORN-Kişi 1', degisti: '2030-01-03T08:00:00.000Z', acildi: '2030-01-03T05:00:00.000Z',
  kapandi: null, kapanisNedeni: null,
  aksiyonlar: [{ id: 1, metin: 'ORN-Tedarikçi aranacak', sorumluId: 1, sorumlu: 'ORN-Kişi 1', hedef: '2030-01-01', yapildi: null, hedefGecti: true, yazan: 'ORN-Kişi 1',
    yazildi: '2030-01-03T08:00:00.000Z', surum: 1 }],
  defter: [3, 4, 5].map((k) => ({ kademe: k, an: `2030-01-0${String(k)}T05:00:00.000Z`, bildirildi: true, aliciSayisi: 2 })),
  sorumlular: [{ id: 1, ad: 'ORN-Kişi 1' }], yazabilir: true,
};

test('Açık takipler: Neden ve Aksiyon sütunları, nedensiz cipi süzer; satıra basınca gecikme kaydı açılır; sayfa ve pencere taşmaz', async ({ page, ac }) => {
  await page.route('**/api/bildirim-kademe/acik-takipler', (r) => r.fulfill({ json: LISTE }));
  await page.route('**/api/bildirim-kademe/gecikme?**', (r) => r.fulfill({ json: KAYIT }));
  await ac('/bildirim-merkezi/acik-takipler');
  await expect(page.getByText('ORN-MK-a').first()).toBeVisible();
  await sayfaTasmaz(page);
  const cip = page.getByRole('button', { name: /Nedeni girilmemiş/ });
  await expect(cip).toContainText('1');
  await cip.click();
  await expect(page.getByText('ORN-MK-a')).toHaveCount(0);
  await expect(page.getByText('ORN-MK-b').first()).toBeVisible();
  await cip.click();
  await page.getByText('ORN-Kart onayı a').first().click();
  const pencere = page.getByRole('dialog');
  await expect(pencere.getByText('Hedef geçti')).toBeVisible();
  await expect(pencere.getByText(/Devret, 2 kişiye gitti/)).toBeVisible();
  await pencere.getByRole('button', { name: 'Aksiyon ekle' }).click();
  await expect(pencere.getByLabel('Hedef tarih')).toBeVisible();
  await sayfaTasmaz(page);
  expect(await pencere.evaluate((p) => p.scrollWidth - p.clientWidth), 'pencere yatay taşmaz').toBeLessThanOrEqual(0);
});

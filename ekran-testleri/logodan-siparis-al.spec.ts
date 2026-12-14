import type { Page } from '@playwright/test';
import { expect, test } from './ortak.ts';

// 4174 (madde 1 C), 4291 (karar a): Satış siparişleri, tek "Logo'da ara" penceresinde toplu alma kuyruğu. Logo okuması sahte cevapla denenir (Logo ve ortak veritabanına bağlı
// olmasın); ekran gerçek bileşendir. Kurallar: eksiksizler seçili gelir, eksikli kayıtta seçim yok, her kayıt ayrı istek, kısmi başarı listelenir.
test.use({ hesap: 'ornek.yonetici' });

// 4291: arama ve alma listedeki tek "Logo'da ara" penceresinde.
const penceredeAra = async (page: Page, ac: (yol: string) => Promise<void>, yol: string, metin: string): Promise<void> => {
  await page.route('**/api/logo/belge-arama-durumu', (r) => r.fulfill({ json: { acik: true, neden: null } }));
  await ac(yol);
  await page.getByRole('button', { name: 'Logo\'da ara' }).click();
  const p = page.getByRole('dialog');
  await p.getByLabel('Aranan').fill(metin);
  await p.getByRole('button', { name: 'Ara', exact: true }).click();
};
const araDugmesi = (page: Page) => page.getByRole('dialog').getByRole('button', { name: 'Ara', exact: true });

const sayfaTasmaz = async (page: Page): Promise<void> => {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 'sayfa yatay taşmaz').toBeLessThanOrEqual(0);
};
// Liste kayıt tablosu kipinde yatay kaymaz (Durum görünür); 1280'in altında düğme, bağlantı ve seçim alanı dokunma boyundadır.
const listeKaymaz = async (page: Page): Promise<void> => {
  const kap = page.locator('.tc-la-kayitlar .tc-tablo-kap');
  expect(await kap.evaluate((e) => e.scrollWidth - e.clientWidth), 'liste yatay kaymaz').toBeLessThanOrEqual(0);
};
const dokunmaBoyu = async (page: Page, ...hedefler: ReturnType<Page['locator']>[]): Promise<void> => {
  if ((page.viewportSize()?.width ?? 1280) >= 1280) return;
  for (const h of hedefler) expect((await h.boundingBox())?.height ?? 0, 'dokunma boyu').toBeGreaterThanOrEqual(44);
};
const satir = (ref: number, kod: string, ad: string | null, miktar: string, fiyat: string, durum: string, sevk = '0') => ({
  logoKayitNo: ref, logoKodu: kod, malzemeNo: ad === null ? null : ref, malzemeKodu: ad === null ? null : kod, malzemeAdi: ad, miktar, birim: 'ADET',
  birimFiyat: fiyat, termin: '2026-12-15', sevkEdilen: sevk, durum,
});
const kayit = (o: Record<string, unknown>) => ({
  logoKayitNo: 1, no: 'ORN-SS-1', tarih: '2026-11-28', cariKodu: 'ORN-ALICI-1', firma: { id: 1, ad: 'ORN Makine ve Kalıp Sanayi Ticaret A.Ş.' }, musteriSiparisNo: 'ORN-PO-1',
  paraBirimi: 'TRY', net: '1184500.00', projeKodu: null, durum: 'alinabilir', core: null, eksikler: [], bilgiler: ['Sipariş CORE\'da onaylı açılır, rozeti "Logo\'da (elle)".'],
  satirlar: [satir(11, 'ORN-MLZ-1-UZUN-KOD', 'ORN Mil kademeli taşlanmış uzun gövde', '1200', '18850.00', 'eslesti', '40'),
    satir(12, 'ORN-MLZ-1B', 'ORN Pim', '50', '12.00', 'sevk-edildi', '50')], ...o,
});
const CEVAP = {
  durum: 'tamam', ileti: null, onayliAcilir: true,
  kayitlar: [
    kayit({}),
    kayit({ logoKayitNo: 2, no: 'ORN-SS-2', satirlar: [satir(21, 'ORN-MLZ-2', 'ORN Burç', '100', '210.00', 'eslesti', '40')] }),
    kayit({ logoKayitNo: 3, no: 'ORN-SS-3', durum: 'eksikli', firma: null, cariKodu: 'ORN-ALICI-7', bilgiler: [],
      eksikler: ['Firma CORE\'da yok (Logo cari ORN-ALICI-7). Önce Müşteri-Tedarikçi\'den Logo\'dan alın.', 'Malzeme ORN-MLZ-9 CORE\'da yok. Önce Logo geçişinden alın.'],
      satirlar: [satir(31, 'ORN-MLZ-9', null, '500', '48.40', 'kart-yok')] }),
    kayit({ logoKayitNo: 4, no: 'ORN-SS-4', durum: 'core', core: { siparisId: 118, no: 'SS-2026-118' }, bilgiler: [] }),
    kayit({ logoKayitNo: 5, no: 'ORN-SS-5', durum: 'iptal', eksikler: ['Sipariş Logo\'da iptal edilmiş; alınmaz.'], bilgiler: [] }),
  ],
};

test('Logo\'dan al: eksiksizler seçili gelir, eksiklide seçim yok, her kayıt ayrı alınır, kısmi başarı listelenir; sayfa taşmaz', async ({ page, ac }) => {
  const alinan: string[] = [];
  await page.route('**/api/logo/satis-siparisi-alma?*', (r) => r.fulfill({ json: CEVAP }));
  await page.route('**/api/logo/satis-siparisi-alma/al', async (r) => {
    const { no } = r.request().postDataJSON() as { no: string };
    alinan.push(no);
    if (no === 'ORN-SS-2') await r.fulfill({ status: 409, json: { kod: 'CAKISMA', mesaj: 'Bu Logo kaydı CORE\'a daha önce alınmış.' } });
    else await r.fulfill({ json: { siparisId: 501, siparisNo: 'SS-2026-501', onayli: true } });
  });
  await penceredeAra(page, ac, '/siparisler', 'ORN-SS');

  const sekmeler = page.getByRole('tablist', { name: 'Logo kayıtları' });
  await expect(sekmeler.getByRole('tab', { name: /Alınabilir/ })).toContainText('2');
  await expect(sekmeler.getByRole('tab', { name: /Eksikli/ })).toContainText('1');
  await expect(page.getByRole('checkbox', { name: 'ORN-SS-1 seç' })).toBeChecked();
  await expect(page.getByRole('checkbox', { name: 'ORN-SS-2 seç' })).toBeChecked();
  await expect(page.getByRole('button', { name: 'Seçilenleri al (2)' })).toBeEnabled();
  // 4464 a: tamamı Logo'da sevk edilmiş satır alınmaz, rozeti görünür.
  await expect(page.getByText('Sevk edilmiş, alınmaz').first()).toBeVisible();
  await sayfaTasmaz(page);
  await listeKaymaz(page);
  const satirlar = page.locator('.tc-la-satirlar .tc-tablo-kap');
  expect(await satirlar.evaluate((e) => e.scrollWidth - e.clientWidth), 'önizleme satırları yatay kaymaz').toBeLessThanOrEqual(0);
  expect(await satirlar.evaluate((e) => e.getBoundingClientRect().right - document.documentElement.clientWidth), 'önizleme satırları ekrandan taşmaz').toBeLessThanOrEqual(0);
  await expect(page.getByRole('columnheader', { name: 'Durum' }).or(page.locator('.tc-la-kayitlar [data-kip="kart"]')).first()).toBeVisible();
  await dokunmaBoyu(page, araDugmesi(page), page.getByRole('button', { name: 'Seçilenleri al (2)' }),
    page.locator('.tc-la-kutu-alan:visible').first());

  // Eksikli sekmede seçim kutusu yok; önizleme eksikleri gösterir.
  await sekmeler.getByRole('tab', { name: /Eksikli/ }).click();
  await expect(page.getByRole('checkbox')).toHaveCount(0);
  await expect(page.getByText('Firma CORE\'da yok (Logo cari ORN-ALICI-7)', { exact: false })).toBeVisible();
  await expect(page.getByRole('button', { name: /Seçilenleri al/ })).toHaveCount(0);
  await sayfaTasmaz(page);

  // CORE'daki kayıt yeniden alınmaz; "CORE'da aç" görünür.
  await sekmeler.getByRole('tab', { name: /CORE'da/ }).click();
  await expect(page.getByRole('link', { name: 'CORE\'da aç' }).first()).toBeVisible();
  await listeKaymaz(page);
  await dokunmaBoyu(page, page.getByRole('link', { name: 'CORE\'da aç' }).first());

  await sekmeler.getByRole('tab', { name: /Alınabilir/ }).click();
  await page.getByRole('button', { name: 'Seçilenleri al (2)' }).click();
  await expect(page.getByText('1 alındı, 1 alınamadı')).toBeVisible();
  expect(alinan).toEqual(['ORN-SS-1', 'ORN-SS-2']);
  await expect(page.getByRole('link', { name: 'SS-2026-501' })).toBeVisible();
  await expect(page.getByText('Bu Logo kaydı CORE\'a daha önce alınmış.')).toBeVisible();
  await sayfaTasmaz(page);
});

test('Logo\'dan al: kutu kaldırılınca o kayıt gönderilmez', async ({ page, ac }) => {
  const alinan: string[] = [];
  await page.route('**/api/logo/satis-siparisi-alma?*', (r) => r.fulfill({ json: CEVAP }));
  await page.route('**/api/logo/satis-siparisi-alma/al', async (r) => {
    alinan.push((r.request().postDataJSON() as { no: string }).no);
    await r.fulfill({ json: { siparisId: 502, siparisNo: 'SS-2026-502', onayli: true } });
  });
  await penceredeAra(page, ac, '/siparisler', 'ORN-SS');
  await page.getByRole('checkbox', { name: 'ORN-SS-2 seç' }).uncheck();
  await page.getByRole('button', { name: 'Seçilenleri al (1)' }).click();
  await expect(page.getByText('1 alındı, 0 alınamadı')).toBeVisible();
  expect(alinan).toEqual(['ORN-SS-1']);
});

test('4291: başlıkta ayrı "Logo\'dan al" yok; pencerede satırdaki Al yalnız o kaydı alır, satır "Alındı" olur', async ({ page, ac }) => {
  const alinan: string[] = [];
  await page.route('**/api/logo/satis-siparisi-alma?*', (r) => r.fulfill({ json: CEVAP }));
  await page.route('**/api/logo/satis-siparisi-alma/al', async (r) => {
    alinan.push((r.request().postDataJSON() as { no: string }).no);
    await r.fulfill({ json: { siparisId: 501, siparisNo: 'SS-2026-501', onayli: true } });
  });
  await penceredeAra(page, ac, '/siparisler', 'ORN-SS');
  await expect(page.getByRole('button', { name: 'Logo\'dan al' })).toHaveCount(0);
  const pencere = page.getByRole('dialog');
  await pencere.getByRole('button', { name: 'Al', exact: true }).first().click();
  await expect(pencere.locator('.tc-la-sonuc')).toContainText('SS-2026-501');
  await expect(pencere.locator('.tc-la-kayitlar').getByText('Alındı', { exact: true })).toBeVisible();
  await expect(pencere.getByRole('button', { name: 'Seçilenleri al (1)' })).toBeVisible();
  expect(alinan).toEqual(['ORN-SS-1']);
  await sayfaTasmaz(page);
});

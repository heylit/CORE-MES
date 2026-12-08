import type { Page } from '@playwright/test';
import { expect, test } from './ortak.ts';

// 4268 (karar a), 4291 (karar a): Satın alma > Talepler, tek "Logo'da ara" penceresinde alma. Logo okuması sahte cevapla denenir; ekran gerçek bileşendir. Kurallar: eksiksizler seçili
// gelir, eksikli fişte seçim yok, her fiş ayrı istek, kısmi başarı listelenir ve alınan fiş yeniden aramada CORE'da sekmesine geçer.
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
const listeKaymaz = async (page: Page): Promise<void> => {
  const kap = page.locator('.tc-sla-kayitlar .tc-tablo-kap');
  expect(await kap.evaluate((e) => e.scrollWidth - e.clientWidth), 'liste yatay kaymaz').toBeLessThanOrEqual(0);
};
const dokunmaBoyu = async (page: Page, ...hedefler: ReturnType<Page['locator']>[]): Promise<void> => {
  if ((page.viewportSize()?.width ?? 1280) >= 1280) return;
  for (const h of hedefler) expect((await h.boundingBox())?.height ?? 0, 'dokunma boyu').toBeGreaterThanOrEqual(44);
};
const satir = (ref: number, kod: string, ad: string | null, miktar: string, karsilanan: string, durum: string) => ({
  logoKayitNo: ref, logoKodu: kod, logoAdi: 'ORN Logo adı', malzemeNo: ad === null ? null : ref, malzemeKodu: ad === null ? null : kod, malzemeAdi: ad,
  miktar, karsilanan, kalan: String(Number(miktar) - Number(karsilanan)), birim: 'ADET', durum,
});
const kayit = (o: Record<string, unknown>) => ({
  logoKayitNo: 1, no: 'ORN-TF-1', tarih: '2026-12-04', projeKodu: 'ORN.PRJ-07', proje: { id: 7, kod: 'ORN.PRJ-07' }, durum: 'alinabilir', core: null, eksikler: [],
  bilgiler: ['2. satır Logo\'da 40 ADET istenmiş, 15 karşılanmış; kalan 25 alınır.'],
  satirlar: [satir(11, 'ORN-MLZ-1-UZUN-KOD', 'ORN Mil kademeli taşlanmış uzun gövde', '12', '0', 'eslesti'), satir(12, 'ORN-MLZ-2', 'ORN Rulman', '40', '15', 'eslesti')], ...o,
});
const KAYITLAR = [
  kayit({}),
  kayit({ logoKayitNo: 2, no: 'ORN-TF-2', projeKodu: null, proje: null, bilgiler: [] }),
  kayit({ logoKayitNo: 3, no: 'ORN-TF-3', durum: 'eksikli', bilgiler: [], eksikler: ['Malzeme ORN-MLZ-9 CORE\'da yok. Önce Logo geçişinden alın.'],
    satirlar: [satir(31, 'ORN-MLZ-9', null, '5', '0', 'kart-yok')] }),
  kayit({ logoKayitNo: 4, no: 'ORN-TF-4', durum: 'core', core: { talepId: '00000000-0000-4000-8000-000000000004', no: 'ST-2026-004' }, bilgiler: [] }),
  kayit({ logoKayitNo: 5, no: 'ORN-TF-5', durum: 'iptal', eksikler: ['Talep fişi Logo\'da iptal edilmiş; alınmaz.'], bilgiler: [] }),
];

test('Talepler > Logo\'dan al: eksiksizler seçili, eksiklide seçim yok, her fiş ayrı alınır, alınan CORE\'da sekmesine geçer; sayfa taşmaz', async ({ page, ac }) => {
  const alinan: number[] = [];
  await page.route('**/api/logo/talep-alma?*', (r) => r.fulfill({
    json: { durum: 'tamam', ileti: null, kayitlar: KAYITLAR.map((k) => (alinan.includes(k.logoKayitNo as number) && k.logoKayitNo === 1
      ? { ...k, durum: 'core', core: { talepId: '00000000-0000-4000-8000-000000000501', no: 'ST-2026-501' } } : k)) },
  }));
  await page.route('**/api/logo/talep-alma/al', async (r) => {
    const { logoKayitNo } = r.request().postDataJSON() as { logoKayitNo: number };
    alinan.push(logoKayitNo);
    if (logoKayitNo === 2) await r.fulfill({ status: 409, json: { kod: 'CAKISMA', mesaj: 'ORN fiş önizlemeden sonra değişmiş.' } });
    else await r.fulfill({ json: { talepId: '00000000-0000-4000-8000-000000000501', talepNo: 'ST-2026-501', kalemSayisi: 2 } });
  });
  await penceredeAra(page, ac, '/satin-alma/talepler', 'ORN-TF');

  const sekmeler = page.getByRole('tablist', { name: 'Logo fişleri' });
  await expect(sekmeler.getByRole('tab', { name: /Alınabilir/ })).toContainText('2');
  await expect(page.getByRole('checkbox', { name: 'ORN-TF-1 seç' })).toBeChecked();
  await expect(page.getByRole('checkbox', { name: 'ORN-TF-2 seç' })).toBeChecked();
  await expect(page.getByText('kalan 25 alınır', { exact: false })).toBeVisible();
  await sayfaTasmaz(page);
  await listeKaymaz(page);
  const satirlar = page.locator('.tc-sla-satirlar .tc-tablo-kap');
  expect(await satirlar.evaluate((e) => e.getBoundingClientRect().right - document.documentElement.clientWidth), 'önizleme satırları ekrandan taşmaz').toBeLessThanOrEqual(0);
  await dokunmaBoyu(page, araDugmesi(page), page.getByRole('button', { name: 'Seçilenleri al (2)' }), page.locator('.tc-sla-kutu-alan:visible').first());

  await sekmeler.getByRole('tab', { name: /Eksikli/ }).click();
  await expect(page.getByRole('checkbox')).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Logo geçişini aç' })).toBeVisible();
  await sayfaTasmaz(page);

  await sekmeler.getByRole('tab', { name: /Alınabilir/ }).click();
  await page.getByRole('button', { name: 'Seçilenleri al (2)' }).click();
  const sonuc = page.locator('.tc-sla-sonuc');
  await expect(sonuc.locator('li')).toHaveCount(2);
  await expect(sonuc.getByRole('link', { name: 'Talebi aç' })).toHaveAttribute('href', '/satin-alma/talepler?talep=00000000-0000-4000-8000-000000000501');
  await expect(sonuc.getByText('ORN fiş önizlemeden sonra değişmiş.')).toBeVisible();
  expect(alinan).toEqual([1, 2]);
  await expect(sekmeler.getByRole('tab', { name: /CORE'da/ })).toContainText('2');
  await expect(sekmeler.getByRole('tab', { name: /Alınabilir/ })).toContainText('1');
  await sayfaTasmaz(page);
});

test('Talepler başlığında tek "Logo\'da ara"; ayrı "Logo\'dan al" yok, eski adres listeye döner (4291)', async ({ page, ac }) => {
  await page.route('**/api/logo/belge-arama-durumu', (r) => r.fulfill({ json: { acik: true, neden: null } }));
  await ac('/satin-alma/talepler');
  await expect(page.getByRole('button', { name: 'Logo\'da ara' })).toBeVisible({ timeout: 25_000 });
  await expect(page.getByRole('button', { name: 'Logo\'dan al' })).toHaveCount(0);
  await ac('/satin-alma/talepler/logodan-al');
  await expect(page).toHaveURL(/\/satin-alma\/talepler$/);
});

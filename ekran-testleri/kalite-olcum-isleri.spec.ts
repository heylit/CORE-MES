import type { Page } from '@playwright/test';
import { expect, tasmaOlc, test, yazi130 } from './ortak.ts';

// 4877 D1: bekleyen ölçüm ve ilk parça Kalite işleri listesinden aynı ölçü panelinde açılır; üç genişlikte taşma yok, düğmeler görünür.
// Cevaplar sahte ve sentetiktir; gerçek uçlar sunucu testindedir (ilk-parca-karari.test.ts KM-OI1..3).
const an = (dk: number) => new Date(Date.parse('2026-12-24T09:00:00+03:00') - dk * 60_000).toISOString();
const IS = {
  numuneId: 41, uretimEmriId: 7, emirNo: 'ORN-UE-0101', opNo: 20, malzemeNo: 900001, parcaNo: 'ORN-BRC-40', parcaAd: 'Deneme burç', ilkParca: false, neden: 'Her 20 parça',
  parcaSayisi: 40, kritik: true, isteyen: 'Deneme Operatör', istendi: an(25), emirBitti: false, beklenen: 5, girilen: 5, sinirDisi: 1,
};
const olcu = (no: number, nominal: string, alt: string | null, ust: string | null, deger: string | null, uygun = true) => ({
  balonId: 100 + no, no, nominal, alt, ust, kritik: no === 1,
  son: deger === null ? null : { deger: alt === null ? null : deger, nitel: alt === null ? 'gecer' : null, uygun, kisi: 'Deneme Operatör', zaman: an(12), kaynak: 'operator', olcumId: 900 + no, cevap: null, cevaplayabilir: false },
  yanlislar: [],
});
const olculer = (eksik: boolean) => [
  olcu(1, 'Dış çap Ø40', '39.95', '40.05', '40.01'), olcu(2, 'Delik çapı Ø20', '19.98', '20.02', eksik ? null : '20.05', false), olcu(3, 'Boy 62', '61.9', '62.1', '62.02'),
  olcu(4, 'Kanal genişliği 6', '5.97', '6.03', '6'), olcu(5, 'M8 diş mastarı', null, null, eksik ? null : 'gecer'),
];
const EMIR = {
  uretimEmriId: 8, isEmriId: 80, opNo: 20, emirNo: 'ORN-UE-0102', parcaNo: 'ORN-FLN-80', parcaAd: 'Deneme flanş', adet: 20, kararBekleyenAdet: 6,
  olcu: { durum: 'eksik', beklenen: 5, girilen: 3, sinirDisi: 0, gerekceGerekli: true, olcen: 'Deneme Operatör', sonOlcumId: 90 }, bekledigi: 'ilk_parca',
};
const TAM = { ...EMIR, uretimEmriId: 9, isEmriId: 90, emirNo: 'ORN-UE-0103', olcu: { ...EMIR.olcu, durum: 'tam', girilen: 5, gerekceGerekli: false } };

async function sahte(page: Page): Promise<unknown[]> {
  const kararlar: unknown[] = [];
  await page.route('**/api/kalite-merkezi/olcum-isleri', (r) => r.fulfill({ json: { isler: [IS] } }));
  await page.route('**/api/kalite-merkezi/olcum-isleri/41', (r) => r.fulfill({ json: { is: IS, olculer: olculer(false), sonOlcumId: 77 } }));
  await page.route('**/api/kalite-merkezi/ilk-parca/bekleyenler', (r) => r.fulfill({ json: { emirler: [EMIR, TAM] } }));
  await page.route('**/api/kalite-merkezi/ilk-parca/8/olculer?*', (r) => r.fulfill({ json: { malzemeNo: 900001, opNo: 20, numuneId: 42, olculer: olculer(true), sonOlcumId: 90 } }));
  await page.route('**/api/kalite-merkezi/**/karar', async (r) => { kararlar.push(r.request().postDataJSON()); await r.fulfill({ status: 409, json: { kod: 'CAKISMA', mesaj: 'Ölçüler siz açtıktan sonra değişti; yeni değerlere bakıp yeniden karar verin.' } }); });
  return kararlar;
}

test.use({ hesap: 'ornek.yonetici' });

for (const buyuk of [false, true]) {
  test(`Kalite işleri: ölçüm ve ilk parça paneli${buyuk ? ' (yazı %130)' : ''}`, async ({ page, ac }) => {
    if (buyuk) await yazi130(page);
    const kararlar = await sahte(page);
    await ac('/kalite-merkezi');
    const liste = page.getByRole('region', { name: 'Kalite işleri' });
    const satir = (no: string) => liste.getByRole('row').filter({ hasText: no });
    await expect(satir('ORN-UE-0101')).toContainText('5/5 ölçü, 1 sınır dışı');
    await expect(satir('ORN-UE-0102').getByRole('button', { name: 'Onayla' })).toHaveCount(0);
    await expect(satir('ORN-UE-0103').getByRole('button', { name: 'Onayla' })).toBeVisible();
    expect((await tasmaOlc(page)).belge).toBe(0);

    await satir('ORN-UE-0101').getByRole('button', { name: 'Aç' }).click();
    const olcum = page.getByRole('dialog', { name: 'Ölçüm · ORN-UE-0101 · Op 20' });
    await expect(olcum.getByText('20,05')).toBeVisible();
    for (const ad of ['Ölç', 'Reddet', 'Sapmayla onayla']) await expect(olcum.getByRole('button', { name: ad, exact: true })).toBeInViewport({ ratio: 1 });
    expect((await tasmaOlc(page)).belge).toBe(0);
    await olcum.getByRole('button', { name: 'Reddet' }).click();
    await expect(olcum.getByText('Gerekçe yazın.')).toBeInViewport({ ratio: 1 });
    await expect(olcum.getByLabel(/Gerekçe/)).toBeFocused();
    expect(kararlar).toEqual([]);
    await olcum.getByLabel(/Gerekçe/).fill('ORN- delik büyük');
    await olcum.getByRole('button', { name: 'Reddet' }).click();
    await expect(page.getByText(/Ölçüler siz açtıktan sonra değişti/)).toBeVisible();
    expect(kararlar).toEqual([{ karar: 'ret', sonOlcumId: 77, not: 'ORN- delik büyük' }]);
    // Bildirim açıkken karar düğmesi örtülmez.
    await olcum.getByRole('button', { name: 'Sapmayla onayla' }).click({ trial: true });
    await expect(olcum.getByLabel(/Gerekçe/)).toHaveValue('ORN- delik büyük');
    await olcum.getByRole('button', { name: 'Kapat' }).click();

    await satir('ORN-UE-0102').getByRole('button', { name: /ilk parça ölçülerini aç/ }).click();
    const ilk = page.getByRole('dialog', { name: 'İlk parça · ORN-UE-0102 · Op 20' });
    await expect(ilk.getByText('Ölçülmedi')).toHaveCount(2);
    // Değer rozeti dar satırda büzülmez: yazı rozetten taşmaz.
    expect(await ilk.getByRole('list', { name: 'Ölçüler' }).locator('.tc-km1-olcu-satir > :last-child').evaluateAll((l) => l.filter((e) => e.scrollWidth > e.clientWidth + 1).length)).toBe(0);
    // Eksik ölçü satırında girilir: klavye alanı açıkken de düğmeler ve sıradaki ölçü taşmaz.
    await ilk.getByRole('button', { name: 'Ölç', exact: true }).click();
    await expect(ilk.getByLabel('Ölçülen değer')).toBeFocused();
    await expect(ilk.getByLabel('Ölçülen değer')).toBeInViewport({ ratio: 1 });
    await ilk.getByRole('button', { name: /M8 diş mastarı/ }).click();
    await expect(ilk.getByRole('button', { name: 'Geçmez', exact: true })).toBeInViewport({ ratio: 1 });
    for (const ad of ['Ölç', 'Reddet', 'Gerekçeyle onayla']) await expect(ilk.getByRole('button', { name: ad, exact: true })).toBeInViewport({ ratio: 1 });
    expect((await tasmaOlc(page)).belge).toBe(0);
  });
}

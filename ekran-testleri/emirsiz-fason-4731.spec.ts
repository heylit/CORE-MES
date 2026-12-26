import { randomUUID } from 'node:crypto';
import type { Page } from '@playwright/test';
import type { AraCevabi, EmirsizFasonSecenekleriCevabi } from '#paylasilan/sozlesme/stok.ts';
import { ADRES, expect, tasmaOlc, test } from './ortak.ts';

// 4731: üretim emri olmayan parça Depo işleri'nden fasona gider, dönüşü aynı listede bekler ve kabul edilir; elle fason yerine taşınamaz.
// Uçlar sahte değildir: gönderim ve kabul örnek veritabanına yazılır. Her genişlik ayrı malzeme kullanır, giden adet geri döner.
test.use({ hesap: 'ornek.depo' });
const SIRA: Record<number, number> = { 360: 0, 768: 1, 1280: 2 };

const oku = async <T,>(page: Page, yol: string): Promise<T> => {
  const c = await page.request.get(`${ADRES}/api${yol}`);
  expect(c.status(), await c.text()).toBe(200);
  return await c.json() as T;
};
type Yer = EmirsizFasonSecenekleriCevabi['yerler'][number];
async function gonderilecek(page: Page): Promise<{ malzemeId: number; yer: Yer; firma: string }> {
  const { satirlar } = await oku<{ satirlar: { malzemeId: number }[] }>(page, '/stok/malzemeler?sayfaBoyu=100');
  const bulunan: { malzemeId: number; yer: Yer; firma: string }[] = [];
  for (const malzemeId of [...new Set(satirlar.map((s) => s.malzemeId))].sort((a, b) => a - b)) {
    const s = await oku<EmirsizFasonSecenekleriCevabi>(page, `/stok/emirsiz-fason/secenekler?malzemeId=${String(malzemeId)}`);
    if (s.yerler.length > 0 && s.firmalar.length > 0) bulunan.push({ malzemeId, yer: s.yerler[0]!, firma: s.firmalar[0]!.ad });
  }
  const secilen = bulunan[SIRA[page.viewportSize()!.width] ?? 0];
  expect(secilen, 'örnek veride fasona çıkabilecek malzeme').toBeDefined();
  return secilen!;
}

test('emirsiz parça fasona gider, dönüşü listede bekler ve kabul edilir; elle fason yerine taşınamaz', async ({ page, ag, ac }) => {
  const g = await gonderilecek(page);
  const islem = `ORN kaplama ${randomUUID().slice(0, 8)}`;
  await ac('/stok');
  await page.getByRole('button', { name: 'Depo işleri: diğer işlemler' }).click();
  await page.getByRole('menuitem', { name: 'Emirsiz fasona gönder' }).click();
  const pencere = page.getByRole('dialog', { name: 'Emirsiz fasona gönder' });
  await pencere.getByRole('combobox', { name: /Malzeme/ }).fill(String(g.malzemeId));
  await pencere.getByLabel(/Nereden/).selectOption(`${String(g.yer.konumId)}:${g.yer.partiId === null ? 'yok' : String(g.yer.partiId)}`);
  await pencere.getByLabel(/Gidecek miktar/).fill('2');
  await pencere.getByRole('button', { name: 'Firma', exact: true }).click();
  await page.getByRole('option', { name: g.firma, exact: true }).click();
  await pencere.getByLabel(/Yapılacak işlem/).fill(islem);
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  await pencere.getByRole('button', { name: 'Firma alır' }).click();
  await expect(pencere).toHaveCount(0);

  const satir = page.locator('tr').filter({ hasText: islem });
  await expect(satir).toHaveCount(1);
  await expect(satir).toContainText('Fasonda');

  // Fason yeri elle hedef olarak önerilmez, doğrudan yazılsa da sunucu geri çevirir.
  const { satirlar } = await oku<{ satirlar: { malzemeId: number | null; emirsizDonus?: { konumId: number } }[] }>(page, '/stok/depo-sevk');
  const fasonYeri = satirlar.find((s) => s.malzemeId === g.malzemeId && s.emirsizDonus !== undefined)!.emirsizDonus!.konumId;
  const kod = (await oku<{ satirlar: { id: number; kod: string }[] }>(page, '/stok/konumlar?tur=fason&sayfaBoyu=100')).satirlar.find((k) => k.id === fasonYeri)!.kod;
  const onerilen = async (ek: string) => (await oku<AraCevabi>(page, `/stok/ara?q=${encodeURIComponent(kod)}${ek}`)).sonuclar.filter((s) => s.tur === 'konum').length;
  expect([await onerilen('') > 0, await onerilen('&elleHedef=1')]).toEqual([true, 0]);
  const tasima = await page.request.post(`${ADRES}/api/stok/tasima`, {
    headers: { 'istek-kimligi': randomUUID() }, data: { malzemeId: g.malzemeId, partiId: g.yer.partiId, kaynakKonumId: g.yer.konumId, hedefKonumId: fasonYeri, miktar: '1' },
  });
  expect(tasima.status()).toBe(400);
  expect(await tasima.text()).toContain("Depo işleri'nden gönderin");

  await satir.getByRole('button', { name: 'Kabul et' }).click();
  await expect(page.getByText(/^Fasondan dönen:/)).toBeVisible();
  await expect(page.getByLabel(/Sayılan miktar/)).toHaveValue('2');
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  await page.getByRole('button', { name: 'Kabul et', exact: true }).last().click();
  await expect(page.getByText(/kaydedildi\./).first()).toBeVisible();
  await ac('/stok');
  await expect(page.getByRole('button', { name: 'Depo işleri: diğer işlemler' })).toBeVisible();
  await expect(page.locator('tr').filter({ hasText: islem })).toHaveCount(0);
  expect(ag.hatalar).toEqual([]);
});

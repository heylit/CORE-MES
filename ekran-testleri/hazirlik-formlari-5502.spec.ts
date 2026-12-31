import type { Page } from '@playwright/test';
import type { MalzemeIstegi } from '#paylasilan/sozlesme/stok.ts';
import { izli } from '../istemci/src/moduller/stok/takip-ornek.ts';
import { expect, tasmaOlc, test, yazi130 } from './ortak.ts';

// Stokta liste açma ve istek teslim pencereleri özetli formdadır (5502): kalabalık formda da kaydet ekrandadır, seçicinin listesi
// çubuğun altında kalmaz. Veriler uydurmadır, kayıt açılmaz.
test.use({ hesap: 'ornek.depo' });

const istek = (id: number, ek: Partial<MalzemeIstegi> = {}) => izli<MalzemeIstegi>({
  id, no: `ORN-MI-${String(id)}`, kaynakKimligi: `k${String(id)}`, malzemeId: 901, malzemeAd: `ORN çok uzun adlı paslanmaz mil malzemesi ${String(id)}`, miktar: '3.000', karsilanan: null,
  istasyonId: 4, istasyonAd: 'ORN Torna', uretimEmriId: null, aciklama: null, durum: 'acik', acilis: '2026-12-01T08:00:00+03:00', guncelleme: '2026-12-01T08:00:00+03:00', kisiAd: 'ORN Kişi',
  kapatanKisiAd: null, surum: 1, toplamaId: null, toplamaNo: null, ...ek,
});
const ISTEKLER = [istek(1, { istasyonId: null, istasyonAd: null }), ...Array.from({ length: 20 }, (_, i) => istek(i + 2))];
const sonPencere = (page: Page) => page.getByRole('dialog').last();

async function hazirla(page: Page) {
  await page.route(/\/api\/stok\/malzeme-istekleri(\?|$)/, (r) => r.fulfill({ json: { satirlar: ISTEKLER, toplam: ISTEKLER.length, sayfa: 1, sayfaBoyu: 50 } }));
  await page.route(/\/api\/stok\/toplamalar(\?|$)/, (r) => r.fulfill({ json: { satirlar: [], toplam: 0, sayfa: 1, sayfaBoyu: 50 } }));
  await page.route(/\/api\/stok\/malzemeler\/901\/cikis-onerisi/, (r) => r.fulfill({ json: { veriYetersiz: false, yeterli: true, mevcut: '9', oneriler: [{ bakiyeId: 2, konumId: 5, konumKod: 'ORN-A-01', partiId: 8, partiEtiketi: 'ORN-TP-8', miktar: '9' }] } }));
  await page.route(/\/api\/stok\/teslim-kutusu\/yerdeki-stok/, (r) => r.fulfill({ json: { satirlar: [{ malzemeId: 901, kod: 'ORN-1', ad: 'ORN sac', partiId: 8, partiEtiketi: 'ORN-TP-8', statuId: null, miktar: '9' }] } }));
  await page.route(/\/api\/stok\/ara\?/, (r) => r.fulfill({ json: { sonuclar: Array.from({ length: 6 }, (_, i) => ({ tur: 'konum', konumId: 50 + i, kod: `ORN-B-0${String(i)}`, ad: null, satirSayisi: 1 })) } }));
}
async function cubukYerinde(page: Page) {
  const boy = page.viewportSize()!.height, p = sonPencere(page);
  const cubuk = (await p.locator('.tc-ozf-ozet').boundingBox())!, dugme = (await p.locator('button[type=submit]').boundingBox())!;
  expect(cubuk.height).toBeLessThanOrEqual(boy / 3);
  expect(dugme.y + dugme.height).toBeLessThanOrEqual(boy);
  expect((await tasmaOlc(page)).belge).toBe(0);
}

for (const buyuk of [false, true]) {
  test(`yirmi kalemli liste: kaydet ekranda kalır, konum listesi çubuğun üstünde açılır${buyuk ? ' (yazı %130)' : ''}`, async ({ page, ac }) => {
    if (buyuk) { test.skip(page.viewportSize()!.width !== 360, 'büyük yazı telefonda ölçülür'); await yazi130(page); }
    await hazirla(page);
    await ac('/stok?pencere=istekler');
    await page.getByRole('button', { name: 'İsteksiz liste' }).click();
    const p = page.getByRole('dialog', { name: 'İsteksiz liste' });
    for (let i = 0; i < 19; i++) await p.getByRole('button', { name: 'Kalem ekle' }).click();
    await p.getByRole('textbox', { name: 'Miktar' }).nth(19).fill('4');
    await expect(p.locator('.tc-ozf-sonuc')).toContainText('1 kalem, sevk çıkışı');
    await p.locator('button[type=submit]').click();
    await expect(p.getByRole('textbox', { name: /Liste adı/ })).toBeFocused();
    await cubukYerinde(page);
    await p.getByRole('button', { name: /Konuma/ }).click();
    await p.getByRole('combobox', { name: /^Konum/ }).fill('ORN');
    const son = p.getByRole('option', { name: /ORN-B-05/ });
    await son.click();
    await expect(p.locator('.tc-ozf-sonuc')).toContainText('1 kalem, ORN-B-05');
  });
}

test('yirmi istekli liste ve iki teslim penceresi: düğme ekranda, girilenler istekten isteğe taşınmaz', async ({ page, ac }) => {
  await hazirla(page);
  await ac('/stok?pencere=istekler');
  const satir = (no: string) => page.locator('tr').filter({ has: page.getByText(no, { exact: true }) });
  for (let i = 2; i <= 21; i++) await page.getByRole('checkbox', { name: `ORN-MI-${String(i)} seç` }).check();
  await page.getByRole('button', { name: 'Liste aç', exact: true }).click();
  await expect(sonPencere(page).locator('.tc-ozf-sonuc')).toContainText('20 istek');
  await cubukYerinde(page);
  await sonPencere(page).getByRole('button', { name: 'Kapat' }).click();

  const elle = async (no: string) => { await satir(no).getByRole('button', { name: 'Teslim et' }).click(); await page.getByRole('button', { name: 'Konumu elle seç' }).click(); };
  await elle('ORN-MI-2');
  await expect(sonPencere(page).locator('.tc-ozf-sonuc')).toHaveText(/Gönderilen 3$/);
  await cubukYerinde(page);
  await sonPencere(page).getByRole('textbox', { name: /Gönderilen miktar/ }).fill('1');
  await sonPencere(page).getByRole('button', { name: 'Kapat' }).click();
  await page.getByRole('button', { name: 'Kaydetmeden çık' }).click();
  await elle('ORN-MI-3');
  await expect(sonPencere(page).getByRole('textbox', { name: /Gönderilen miktar/ })).toHaveValue('3');
  await sonPencere(page).getByRole('button', { name: 'Kapat' }).click();
  await satir('ORN-MI-1').getByRole('button', { name: 'Teslim et' }).click();
  await expect(sonPencere(page).locator('.tc-ozf-sonuc')).toHaveText(/Verilen 3$/);
  await cubukYerinde(page);
});

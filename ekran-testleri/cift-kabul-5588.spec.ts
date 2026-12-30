import { expect, tasmaOlc, test } from './ortak.ts';

// 5588: alım kaleminden açılan mal kabul beklediği sipariş satırlarıyla dolar; eski ekrandan siparişsiz gönderilip reddedilen form düğmeyle dolar.
test.use({ hesap: 'ornek.depo' });

const KALEM = {
  kalemId: 32, is: 'kabul', kaynak: 'alim', uretimEmriId: null, emirNo: null, isEmriId: null, opNo: null, malzemeId: null, malzemeAd: null, adet: null, kabulAdet: null,
  firmaId: 9, firmaAd: 'ORN Tedarikçi', tasima: 'firma', tetiklendi: '2026-12-22T09:00:00+03:00', erken: false, siparisSatirId: null,
};
const siparis = (id: number, malzemeId: number, kalemAdi: string, kalan: string) => ({
  id, siparisNo: 'ORN-SP-5588', talepNo: 'ORN-T-5588', tedarikciAdi: 'ORN Tedarikçi', malzemeId, malzemeTur: 'ticari_mal', kalemAdi, miktar: kalan, kalanMiktar: kalan, birim: 'adet',
  beklenenTeslim: null, getiren: 'firma', stokBirimi: 'adet', donusum: null, uretimEmriId: null, emirNo: null, projeId: null, projeAdi: null, isEmriId: null, parcaRevizyonu: null,
  yururlukRevizyonu: null, revizyonUyusmuyor: false, uygulananMalzeme: null,
});
const SIPARISLER = { satirlar: [siparis(41, 1, 'ORN Rulman', '50'), siparis(42, 2, 'ORN Segman', '8')] };

test('5588: alım kalemi sipariş satırlarıyla dolar, yana taşma yok', async ({ page, ac }) => {
  await page.route('**/api/stok/depo-sevk', (r) => r.fulfill({ json: { satirlar: [{ ...KALEM, siparisSatirIdleri: [41, 42] }] } }));
  await page.route('**/api/stok/acik-siparis-satirlari', (r) => r.fulfill({ json: SIPARISLER }));
  await ac('/stok/mal-kabul?sevkKalemi=32');
  await expect(page.getByRole('group', { name: /^Kalem \d+$/ })).toHaveCount(2, { timeout: 15_000 });
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
});

const RED = { kod: 'DOGRULAMA', alan: 'satirlar.0.sevkKalemiId', mesaj: 'Bu mal ORN-SP-5588 siparişiyle bekleniyor. Sipariş satırından kabul edin.', ayrinti: { alan: 'satirlar.0.sevkKalemiId', siparisSatirIdleri: [41, 42] } };

test('5588: reddedilen siparişsiz alım düğmeyle siparişine bağlanır, sayılan miktar kalır', async ({ page, ac }) => {
  await page.route('**/api/stok/depo-sevk', (r) => r.fulfill({ json: { satirlar: [{ ...KALEM, malzemeId: 1, malzemeAd: 'ORN Rulman', adet: '50' }] } }));
  await page.route('**/api/stok/acik-siparis-satirlari', (r) => r.fulfill({ json: SIPARISLER }));
  const miktarlar: string[] = [];
  await page.route('**/api/stok/mal-kabul', (r) => { miktarlar.push(...(r.request().postDataJSON() as { satirlar: { miktar: string }[] }).satirlar.map((s) => s.miktar)); return r.fulfill({ status: 400, json: RED }); });
  await ac('/stok/mal-kabul?sevkKalemi=32');
  await expect(page.getByRole('group', { name: /^Kalem \d+$/ })).toHaveCount(1, { timeout: 15_000 });
  await page.getByLabel(/Sayılan miktar/).fill('47');
  // Arkadaki iş listesinin satırlarında da aynı adlı düğme olabilir.
  const kabulEt = page.getByLabel('Mal kabul', { exact: true }).getByRole('button', { name: 'Kabul et' });
  await kabulEt.click();
  const dugme = page.getByRole('button', { name: 'Sipariş satırlarını doldur' });
  await expect(dugme).toBeInViewport({ ratio: 1 });
  await expect(dugme).toBeFocused();
  await expect(page.getByText('Sipariş satırından kabul edin.')).toHaveCount(1);
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  await dugme.click();
  await expect(dugme).toHaveCount(0);
  await expect(page.getByLabel(/Sayılan miktar/)).toBeFocused();
  await expect(page.getByLabel(/Sayılan miktar/)).toHaveValue('47');
  await kabulEt.click();
  await expect.poll(() => miktarlar).toEqual(['47', '47']);
});

test('5588: kart iki sipariş satırındaysa sayılan miktar kalemlerin üstünde, boş kutuyla birlikte görünür', async ({ page, ac }) => {
  await page.route('**/api/stok/depo-sevk', (r) => r.fulfill({ json: { satirlar: [{ ...KALEM, malzemeId: 1, malzemeAd: 'ORN Rulman', adet: '50' }] } }));
  await page.route('**/api/stok/acik-siparis-satirlari', (r) => r.fulfill({ json: { satirlar: [siparis(41, 1, 'ORN Rulman', '30'), siparis(42, 1, 'ORN Rulman', '20')] } }));
  await page.route('**/api/stok/mal-kabul', (r) => r.fulfill({ status: 400, json: RED }));
  await ac('/stok/mal-kabul?sevkKalemi=32');
  await expect(page.getByRole('group', { name: /^Kalem \d+$/ })).toHaveCount(1, { timeout: 15_000 });
  await page.getByLabel(/Sayılan miktar/).fill('47');
  await page.getByLabel('Mal kabul', { exact: true }).getByRole('button', { name: 'Kabul et' }).click();
  await page.getByRole('button', { name: 'Sipariş satırlarını doldur' }).click();
  const miktar = page.getByLabel(/Sayılan miktar/).first();
  await expect(miktar).toBeFocused();
  await expect(miktar).toHaveValue('');
  await expect(miktar).toBeInViewport({ ratio: 1 });
  await expect(page.getByText('Saydığınız miktar 47; satırlara bölerek yazın.')).toBeInViewport({ ratio: 1 });
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
});

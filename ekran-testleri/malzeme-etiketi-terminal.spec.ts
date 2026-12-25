import { expect, kontrolKutusu, kontroluOnayla, test } from './ortak.ts';
import type { Page, Route } from '@playwright/test';

// 4404: Üretim Terminali Çıkan tüpünden "Etiket bas ve teslim et": teslim rotadaki sonraki yere açılır ve malzeme etiketi bu
// cihazın yazıcısına bir kez basılır. Paket, sepet, teslim ve baskı cevapları tarayıcıda uydurulur (ORN-). 360, 768 ve 1280'de taşma yok.
test.use({ hesap: 'ornek.operator1' });
const paket = { id: 'orn-4404', no: 'IE-ORN-4404', opType: 'cnc', st: {}, partNo: 'ORN-FL-01', part: 'Ornek flans', rev: 'A', op: 'Op 10',
  machine: 'ORN-TORNA-1', target: 40, cycle: 90, due: '2026-12-12', priority: 'normal', material: '', note: '', files: [], primary: null,
  plan: [], steps: [{ id: 's1', t: 'Bagla', d: '', r: true }], tmi: { emirId: 9904, isEmriId: 99300, opNo: 10 }, status: 'published', version: 1, dirty: false, createdAt: 1, updatedAt: 2, publishedAt: 2, by: 'ORN' };
const sonuc = { id: paket.id, no: paket.no, state: 'running', good: 40, scrap: 0, meas: {}, pins: [], at: Date.now() - 42 * 60_000 };
const ucu = (konumId: number, kod: string, ad: string, istasyonId: number | null) => ({ konumId, kod, ad, istasyonId });
const gelenTeslim = {
  id: 117, no: 'TS-000117', malzemeId: 7, malzemeAd: 'ORN-CUBUK-40 · Örnek çubuk Ø40', miktar: '40', partiId: 3, statuId: null, kaliteDurumu: 'serbest',
  kaynak: ucu(21, 'ORN-ZEMIN-2', 'Depo zemini 2', null), hedef: ucu(11, 'IST-1', 'Örnek Torna 1', 1), uretimEmriId: 9904, istekId: null, aciklama: null, durum: 'yolda',
  alinan: null, redNedeni: null, gonderenAd: 'Örnek Depocu', kapatanAd: null, aliciAd: null, gonderim: '2026-12-11T10:05:00.000Z', kapanis: null, surum: 1,
};
const cikanSatir = {
  malzemeId: 8, kod: 'ORN-FL-01', ad: 'Örnek flanş', partiId: 3, partiEtiketi: 'LT-000123', statuId: null, miktar: '40', yolda: '0', uretimEmriId: 9904,
  getiren: 'Üretim · Örnek Operatör 1', gelis: '2026-12-11T11:40:00.000Z', koken: 'uretim', sonraki: { istasyonId: 3, kod: 'ORN-FREZE-1', ad: 'Örnek Freze 1', opNo: 20 }, sonrakiYok: null,
};
const yeniTeslim = { ...gelenTeslim, id: 124, no: 'TS-000124', kaynak: ucu(11, 'IST-1', 'Örnek Torna 1', 1), hedef: ucu(13, 'IST-3', 'Örnek Freze 1', 3), gonderenAd: 'Örnek Operatör 1', gonderim: '2026-12-11T12:05:00.000Z' };
const kutu = {
  gelenler: [], gonderdiklerim: [], isteklerim: [], istasyonlar: [{ id: 1, kod: 'ORN-TORNA-1', ad: 'Örnek Torna 1' }],
  hedefIstasyonlar: [{ id: 1, kod: 'ORN-TORNA-1', ad: 'Örnek Torna 1' }, { id: 3, kod: 'ORN-FREZE-1', ad: 'Örnek Freze 1' }, { id: 4, kod: 'ORN-KALITE', ad: 'Örnek Kalite alanı' }],
  depoKonumlari: [{ id: 21, kod: 'ORN-ZEMIN-2', ad: 'Depo zemini 2' }], araAlanlar: [], buradakiIstasyonId: 1, harita: null, zemin: null,
};
const yaziciSec = async (s: Page) => {
  await s.evaluate(() => localStorage.setItem('coremes.etiket-merkezi.cihaz-yazicisi', JSON.stringify({ teslim: { yaziciId: 1, yaziciAd: 'ORN-YAZICI-1', sablonAnahtar: 'teslim-100x50', sablonAd: 'Malzeme etiketi · teslim 100x50' } })));
};

// Terminalin sahte cevapları; sepetin çıkanı her okumada `cikan`dan gelir, gönderilen teslim ve basılan etiket listelere yazılır.
async function terminalAc(page: Page, ac: (yol: string) => Promise<unknown>, cikan: () => unknown[]) {
  const gonderilen: unknown[] = [];
  const basilan: unknown[] = [];
  const yanit = (json: unknown) => (r: Route) => r.fulfill({ json });
  await page.route('**/api/arkon/belgeler/pkgs**', yanit({ belgeler: [{ kimlik: paket.id, surum: 1, govde: paket }] }));
  await page.route('**/api/arkon/belgeler/results**', (r) => (r.request().method() === 'GET' ? r.fulfill({ json: { belgeler: [{ kimlik: paket.id, surum: 1, govde: sonuc }] } }) : r.fallback()));
  await page.route('**/api/tezgah-baglantisi/makine-paneli/**', yanit({ esli: false }));
  await page.route('**/api/adimli-emirler/9904/adim-durumu/terminal', yanit({ emirId: 9904, adimlar: [
    { isEmriId: 99300, opNo: 10, ad: 'Tornalama', statu: 'baslayabilir', elle: false, yuzde: 0, nedenler: [], tedarik: [] }] }));
  await page.route('**/api/adimli-emirler/9904/hazirlik', yanit({ maddeler: [], muafiyetler: [], isEmirleri: [] }));
  await page.route('**/api/uretim-emirleri/9904', yanit({ adimlar: [] }));
  await page.route('**/api/arkon/is-emirleri/*/sahne', yanit({ sahne: null }));
  await page.route('**/api/arkon/is-emirleri/*/talimat-medyasi', yanit({ adimlar: [] }));
  await page.route('**/api/uretim-emirleri/*/hatali-kayitlari/iptal-adayi*', yanit({ kayit: null, engel: null, bitis: null }));
  await page.route('**/api/adimli-emirler/9904/is-emirleri/*/giren-siniri', yanit({ giren: null, sayilan: 0, kesin: false }));
  await page.route('**/api/uretim-emirleri/9904/is-emirleri/*/sartnameler', yanit({ isEmriId: 0, sartnameler: [] }));
  await page.route('**/api/stok/teslim-kutusu/is-malzemeleri*', yanit({ isler: [] }));
  await page.route('**/api/stok/teslim-kutusu/istasyon-sepetleri*', (r) => r.fulfill({ json: { istasyon: { id: 1, kod: 'ORN-TORNA-1', ad: 'Örnek Torna 1' }, gelen: { bekleyen: [], yolda: [gelenTeslim] }, cikan: cikan(), edilen: [] } }));
  await page.route('**/api/stok/teslim-kutusu/sepet?*', (r) => r.fulfill({ json: { istasyon: { id: 1, kod: 'ORN-TORNA-1', ad: 'Örnek Torna 1' }, emirler: [], satirlar: cikan() } }));
  await page.route('**/api/stok/teslimler/gonder', (r) => { gonderilen.push(r.request().postDataJSON()); return r.fulfill({ json: { teslim: yeniTeslim } }); });
  await page.route('**/api/stok/teslim-kutusu', yanit(kutu));
  // Operatöre etiket-merkezi.bas ayrı dilimle (D3y, rol izni göçü) verilir; bu dilim ondan bağımsız birleşebilsin diye izin oturum
  // cevabına burada eklenir. Baskı ucu zaten uydurulur.
  await page.route('**/api/oturum', async (r) => {
    if (r.request().method() !== 'GET') return r.fallback();
    const c = await r.fetch();
    const j = await c.json() as { kullanici: { islemler: string[] } };
    return r.fulfill({ response: c, json: { ...j, kullanici: { ...j.kullanici, islemler: [...j.kullanici.islemler, 'etiket-merkezi.bas'] } } });
  });
  await page.route('**/api/etiket-merkezi/sablonlar/teslim-100x50/bas', (r) => { basilan.push(r.request().postDataJSON()); return r.fulfill({ json: { baskiId: 1, sonuc: 'gonderildi', ileti: null } }); });
  await ac('/uretim-terminali');
  await yaziciSec(page);
  return { gonderilen, basilan };
}

test('4404: Çıkan tüpünden Gönder teslimi açar ve malzeme etiketini bir kez basar', async ({ page, ag, ac }) => {
  const { gonderilen, basilan } = await terminalAc(page, ac, () => [cikanSatir]);
  await page.locator('button.tc-ay1-tup[data-yon="cikan"]').first().click();
  const dugme = page.getByRole('button', { name: /^Gönder: Örnek flanş/ }).first();
  await expect(dugme).toBeVisible({ timeout: 15_000 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  await dugme.click();
  await expect(kontrolKutusu(page)).toBeVisible();
  expect(gonderilen, 'onaydan önce yazılmaz').toEqual([]);
  await kontroluOnayla(page);
  await expect.poll(() => gonderilen.length).toBe(1);
  expect(gonderilen[0]).toMatchObject({ hedef: { istasyonId: 3 }, miktar: '40', uretimEmriId: 9904 });
  await expect.poll(() => basilan.length).toBe(1);
  expect(basilan[0]).toMatchObject({ yaziciId: 1, kayit: { tur: 'teslim', idler: [124] } });
  expect(ag.hatalar).toEqual([]);
});

// Gönder yeniden açılınca önce eldeki (30 sn'den eski) sepet çizilir, sonra yenisi gelir: satır eski adette kalırsa eksik adet gönderilir.
test('4698: 3 varken bakılıp 18 olunca yeniden açılan Gönder 18 yazar ve 18 gönderilir', async ({ page, ag, ac }) => {
  await page.clock.install();
  let miktar = '3';
  const { gonderilen } = await terminalAc(page, ac, () => [{ ...cikanSatir, miktar }]);
  const tup = page.locator('button.tc-ay1-tup[data-yon="cikan"]').first();
  const satir = page.locator('.tc-ay1-malzeme .tc-isim-satir').filter({ hasText: 'Örnek flanş', visible: true }).first();
  await tup.click();
  await expect(satir).toContainText('3 adet', { timeout: 15_000 });
  miktar = '18';
  const geri = page.locator('.tc-ay1-geri-basligi button').filter({ visible: true });
  await (await geri.count() > 0 ? geri : page.locator('.tc-ay1-yan-bas button').last()).click();
  await expect(satir).toBeHidden();
  await page.clock.fastForward(35_000);
  await tup.click();
  await expect(satir).toContainText('18 adet', { timeout: 15_000 });
  await satir.getByRole('button', { name: /^Gönder/ }).click();
  await kontroluOnayla(page);
  await expect.poll(() => gonderilen).toEqual([expect.objectContaining({ miktar: '18' })]);
  expect(ag.hatalar).toEqual([]);
});

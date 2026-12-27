import { expect, test } from './ortak.ts';

// ECN bölüm teyidi (3832): yalnız kendi bölümünün teyit işlemi olan hesap o satırda düğme görür, öteki satırda teyidi kimin
// vereceğini okur. Aşama 1'de modül yalnız yöneticide olduğu için kalite hesabının oturumuna sayfa ve kalite teyidi işlemi eklenir
// (bölüm rolü önerisi); emir sahte cevapla verilir (ortak veritabanındaki ECO'lara bağlı olmasın). Yazma isteği gitmez.
test.use({ hesap: 'ornek.kalite' });

const kisi = (ad: string, zaman: string) => ({ kisiId: 1, kisiAdi: ad, zaman });
const EMIR = {
  id: 9042, no: 'ORN-ECO-9042', baslik: 'Delik pahı eklenmesi', sinif: 'D2', durum: 'dogrulama', talep: null, musteriReferansi: null,
  kalemler: [{
    id: 11, malzeme: { malzemeId: 1, kod: 'ORN-PRC-1', ad: 'ORNEK parça' }, eskiCizimRevizyonu: { id: 5, etiket: 'B' }, yeniCizimRevizyonu: { id: 6, etiket: 'C' },
    eskiRotaRevizyonu: null, yeniRotaRevizyonu: null, eskiYeniyeUyar: 'evet', yeniEskiyeUyar: 'evet', yeniParcaNoGerekir: false, yeniParcaNo: null,
    yeniParcaAdi: null, yeniParcaRevizyonu: 'C', ogeler: ['cizim'], ozet: 'Pah eklendi.',
  }],
  gecerlilik: { tur: 'tum' }, kararlar: [], yayinBekleyen: [], fai: [],
  kapanisKosullari: [{ kosul: 'ecn', durum: 'eksik', ayrinti: '2 bölüm uygulamayı teyit etmedi.' }],
  ecn: { no: 'ORN-ECN-9042', teyitler: [
    { bolum: 'uretim', hal: 'bekliyor', okuyan: null, uygulayan: null, aciklama: null },
    { bolum: 'kalite', hal: 'okundu', okuyan: kisi('ORNEK Kalite', '2026-11-28T11:30:00Z'), uygulayan: null, aciklama: null },
  ] },
  ecnOnerisi: ['uretim', 'kalite'], gerekceyleKapanir: false, hurdaMaliyeti: null, reworkMaliyeti: null, koordinator: kisi('ORNEK Proses', '2026-11-20T09:00:00Z'), kapanis: null,
  gecmis: [], surum: 9,
};

test('başka bölümün teyit düğmesi görünmez, teyidi kimin vereceği yazar; kendi bölümü tek düğme; sayfa taşmaz', async ({ page, ag, ac }) => {
  await page.route('**/api/oturum', async (r) => {
    if (r.request().method() !== 'GET') return r.fallback();
    const cevap = await r.fetch();
    const govde = await cevap.json() as { kullanici: { islemler: string[] } };
    govde.kullanici.islemler = [...govde.kullanici.islemler.filter((i) => !i.startsWith('degisiklik-yonetimi.')), 'sayfa.degisiklik-yonetimi', 'degisiklik-yonetimi.ecn-teyit-kalite'];
    await r.fulfill({ response: cevap, json: govde });
  });
  await page.route('**/api/degisiklik-yonetimi/emirler/9042', (r) => r.fulfill({ json: EMIR }));
  await ac('/degisiklik-yonetimi/degisiklikler/emirler/9042?sekme=ecn');
  const tablo = page.getByRole('table', { name: 'Bölüm teyitleri' });
  await expect(page.getByText('0/2 uygulandı')).toBeVisible();
  await expect(tablo.getByText('Bu bölümün teyidini Üretim verir.').filter({ visible: true }).first()).toBeVisible();
  await expect(tablo.getByText('Bu bölümün teyidini Kalite verir.')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Uyguladım' }).filter({ visible: true })).toHaveCount(1);
  await expect(page.getByRole('button', { name: 'Okudum' })).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 'sayfa yatay taşmaz').toBeLessThanOrEqual(0);
  expect(ag.yazmalar).toEqual([]);
});

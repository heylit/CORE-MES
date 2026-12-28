import type { Page } from '@playwright/test';
import { expect, test } from './ortak.ts';
import { tasmaOlc } from './tasma.ts';

// 5411: stok kararının uygunsuzluğu karar hücresinde görünür. Kalite Merkezi'ni açamayan ve karar veremeyen kişi numarayı ve durumu okur,
// bağlantı ve düğme görmez. Emir sahte cevapla verilir; yazma isteği gitmez.
const kisi = { kisiId: 1, kisiAdi: 'ORNEK Kalite', zaman: '2026-12-28T05:10:00Z' };
const etki = (ek: object) => ({ birim: 'adet', toplam: '10', ayrilmayan: [], yolda: '0', iadeBekliyor: false, silinen: false, uygunsuzluklar: [], baskaKayitlar: [], ...ek });
const ncr = (no: string, ek: object = {}) => ({ kimlik: `ncr-degisiklik-${no}`, no, acik: true, sonuc: null, tutuyor: true, ayrilan: '10', birakilan: '0', baskaLot: null, ...ek });
const karar = (id: number, ek: object) => ({
  id, hedef: 'stok', hedefId: id, hedefEtiketi: `ORN-L-${String(id)}`, hedefDurumu: null, onerilenKod: 'eski_yedek', mod: 'mrb', gerekce: 'Stok eski revizyonda',
  izinliKodlar: ['eski_yedek', 'islem_yok', 'hurda', 'rework', 'beklet'], verilenKod: null, veren: null, sapmaReferansi: null, not: null, ...ek,
});
const EMIR = {
  id: 9411, no: 'ORN-ECO-9411', baslik: 'ORN delik çapı değişikliği', sinif: 'D1', durum: 'karar', talep: null, musteriReferansi: null, kalemler: [], gecerlilik: { tur: 'tum' },
  kararlar: [
    karar(101, { verilenKod: 'hurda', veren: kisi, stokEtkisi: etki({ uygunsuzluklar: [ncr('NCR-2026-0009', { acik: false, sonuc: 'Olduğu gibi kullan (müşteri onaylı)', birakilan: '10' }), ncr('NCR-2026-0012')] }) }),
    karar(102, { not: 'Uygunsuzluk kararı için ertelendi', stokEtkisi: etki({
      uygunsuzluklar: [ncr('NCR-2026-0013')], ayrilmayan: [{ parca: 'OP 10', miktar: '8' }], yolda: '4', baskaKayitlar: [{ kimlik: 'x', no: 'NCR-2026-0007', miktar: '6' }],
    }) }),
    karar(103, { verilenKod: 'rework', veren: kisi, stokEtkisi: etki({
      toplam: '40', uygunsuzluklar: [ncr('NCR-2026-0014', { acik: false, sonuc: 'Yeniden işle', tutuyor: false, ayrilan: '40', birakilan: '30' }), ncr('NCR-2026-0015', { ayrilan: '30' })],
    }) }),
  ],
  yayinBekleyen: [], fai: [], kapanisKosullari: [{ kosul: 'kararlar', durum: 'eksik', ayrinti: '1 karar bekliyor.' }], ecn: null, ecnOnerisi: [], gerekceyleKapanir: false,
  hurdaMaliyeti: null, reworkMaliyeti: null, koordinator: kisi, kapanis: null, gecmis: [], surum: 3,
};
const emriSun = (page: Page) => page.route('**/api/degisiklik-yonetimi/emirler/9411', (r) => r.fulfill({ json: EMIR }));
const YOL = '/degisiklik-yonetimi/degisiklikler/emirler/9411?sekme=karar';

// Karar hücresinin içeriği hücreden, sayfa ekrandan taşmaz (tablo kendi kutusunda kayar).
async function tasmaz(page: Page): Promise<void> {
  const tasan = await page.locator('.dy-stok-etkisi').evaluateAll((l) => l.flatMap((e) => {
    const sag = e.closest('td')!.getBoundingClientRect().right;
    return [e, ...e.querySelectorAll('*')].filter((x) => x.getBoundingClientRect().right > sag + 1).map((x) => x.textContent);
  }));
  expect(tasan).toEqual([]);
  const o = await tasmaOlc(page);
  expect([o.belgeFazla, o.anaFazla]).toEqual([0, 0]);
}

test.describe('karar veremeyen, Kalite Merkezi\'ni açamayan hesap', () => {
  test.use({ hesap: 'ornek.depo' });
  test('uygunsuzluğun numarasını ve ayrılanı okur; bağlantı ve karar düğmesi yoktur', async ({ page, ag, ac }) => {
    await page.route('**/api/oturum', async (r) => {
      if (r.request().method() !== 'GET') return r.fallback();
      const cevap = await r.fetch();
      const govde = await cevap.json() as { kullanici: { islemler: string[] } };
      govde.kullanici.islemler = [...govde.kullanici.islemler.filter((i) => !/^(degisiklik-yonetimi|kalite-merkezi)\./.test(i)), 'sayfa.degisiklik-yonetimi'];
      await r.fulfill({ response: cevap, json: govde });
    });
    await emriSun(page);
    await ac(YOL);
    const tablo = page.getByRole('table', { name: 'Etki kararları' });
    await expect(tablo.getByText('NCR-2026-0012', { exact: true })).toBeAttached();
    await expect(tablo.getByText('Kapalı: Olduğu gibi kullan', { exact: true })).toBeAttached();
    await expect(tablo.getByText('Lotta 8 adet daha var, ayrılmadı.')).toBeAttached();
    await expect(tablo.getByText('Kapalı: Yeniden işle', { exact: true })).toBeAttached();
    await expect(tablo.getByText('NCR-2026-0014 kaydından kırmızı kalan parçaya ne olacağı sonraki uygunsuzluk kapanırken sorulur.')).toBeAttached();
    await expect(tablo.getByText('Parça işlenip kontrolü geçince uygunsuzluğu kapatın.')).toBeAttached();
    await expect(tablo.getByRole('link', { name: /NCR-/ })).toHaveCount(0);
    await expect(tablo.getByRole('button', { name: 'Karar ver' })).toHaveCount(0);
    await tasmaz(page);
    expect(ag.yazmalar).toEqual([]);
  });
});

test.describe('karar veren hesap', () => {
  test.use({ hesap: 'ornek.yonetici' });
  test('numara uygunsuzluğu açar; bekletme ve yeniden işlem lota ne olacağını önce söyler', async ({ page, ag, ac }) => {
    await emriSun(page);
    await ac(YOL);
    const tablo = page.getByRole('table', { name: 'Etki kararları' });
    await expect(tablo.getByRole('link', { name: 'NCR-2026-0012' })).toHaveAttribute('href', '/kalite-merkezi/uygunsuzluklar?ac=ncr-degisiklik-NCR-2026-0012');
    await tasmaz(page);
    await tablo.getByLabel('Parti ORN-L-102 kararı').selectOption('beklet');
    await tablo.getByRole('button', { name: 'Karar ver' }).click();
    const pencere = page.getByRole('dialog');
    await expect(pencere.getByText('Karar NCR-2026-0013 kaydına yazılır. Lotta ayrılmamış 8 adet için yeni uygunsuzluk açılır.')).toBeVisible();
    await expect(pencere.getByRole('button', { name: 'Karantinada beklet' })).toBeVisible();
    await tasmaz(page);
    await pencere.getByRole('button', { name: 'Vazgeç' }).click();
    await tablo.getByLabel('Parti ORN-L-102 kararı').selectOption('rework');
    await tablo.getByRole('button', { name: 'Karar ver' }).click();
    await expect(pencere.getByText('İşlenip kontrolü geçen adet uygunsuzluk kapanırken yazılır ve serbest kalır.')).toBeVisible();
    await expect(pencere.getByRole('button', { name: 'İmzala ve uygula' })).toBeVisible();
    await tasmaz(page);
    expect(ag.yazmalar).toEqual([]);
  });
});

import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { modulAyariDegistir } from '../ayarlar/disari.ts';
import { yoneticiOlustur } from '../kisiler/disari.ts';
import { kopruIstemcisiKur } from './kopru.ts';
import { LOGO_AKISLARI } from './kurallar.ts';
import { sahteKopruAc } from './sahte-kopru.ts';
import type { SahteKopru } from './sahte-kopru.ts';
import { sahteSatisSiparisiKur } from './sahte-satis-siparisi.ts';
import type { SahteSatisVerisi } from './sahte-satis-siparisi.ts';
import { malzemeninAcikSatislariOku, satisSiparisiIcerigiOku, satisSiparisleriOku } from './satis-siparisi.ts';
import { acikSatislariAyikla, satisSiparisiIceriginiAyikla, satisSiparisiSayfasiniAyikla } from './satis-siparisi-sozlesmesi.ts';

// 4172-1: Logo satış siparişi okuması. Yalnız GET; kapalı anahtarda istek çıkmaz; fiyat görmeyene tutar gitmez. Ağ yalnız 127.0.0.1'deki
// sahte köprü; Logo yok. Saat kullanılmaz (tarih süzgeci istekteki from ile).

const SIPARIS = {
  logicalRef: 5, number: 'ORN-SS-1', date: '2026-11-01', docode: 'ORN-BLG', customerOrderNo: 'ORN-MSN-1', arpCode: 'ORN-ALICI-1', status: 4, cancelled: false,
  currencyType: 0, rate: 0, grossTotal: 1200, totalDiscounts: 0, totalVat: 200, netTotal: 1200, currencyNet: 0, sourceIndex: 0,
  paymentPlan: 'ORN-30G', project: 'ORN-PRJ', modifiedAt: '2026-11-20T10:00:00.000+03:00',
  lines: [{
    logicalRef: 51, lineNo: 1, type: 0, code: 'ORN-MLZ-1', unitCode: 'ADET', quantity: 10, shippedQuantity: 4, closed: false, cancelled: false,
    price: 100, total: 1000, vatRate: 20, dueDate: '2026-12-15',
    dispatches: [{ dispatchRef: 905, dispatchNo: 'ORN-IRS-5', dispatchType: 8, return: false, date: '2026-11-25', quantity: 4, invoiceNo: 'ORN-FAT-5' }],
  }],
};

describe('4172-1: satış siparişi okuması', () => {
  let ortam: TestVeritabani;
  let sahte: SahteKopru;
  let veri: SahteSatisVerisi;
  let kisiId: number;
  const kopru = () => kopruIstemcisiKur({ adres: sahte.adres, anahtar: sahte.anahtar }, { yardimciSurumDurumu: () => 'ayni' });
  const ayar = async (a: 'logo.baglanti' | 'logo.satis-siparisi-okumasi', deger: boolean): Promise<void> => {
    await ortam.vt.tx((db) => modulAyariDegistir(db, kisiId, a, deger, !deger, { modul: 'logo', yetki: 'ayarlar.yaz', yol: '/test' }));
  };
  const istekSayisi = () => sahte.istekler.filter((i) => i.yol.startsWith('/api/SalesOrder')).length;

  before(async () => {
    ortam = await testVeritabaniKur('logosatissiparisi');
    kisiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yonetici', kullaniciAdi: 'ss-yonetici', parola: 'dogru-parola-1' }));
    sahte = await sahteKopruAc();
    veri = sahteSatisSiparisiKur(sahte);
    veri.siparisler.push(SIPARIS, { ...SIPARIS, logicalRef: 7, number: 'ORN-SS-2', arpCode: 'ORN-ALICI-2', date: '2026-11-10' },
      { ...SIPARIS, logicalRef: 3, number: 'ORN-SS-0', date: '2026-09-01' });
    veri.acikSatirlar.set('ORN-MLZ-1', [{ orderRef: 5, number: 'ORN-SS-1', date: '2026-11-01', arpCode: 'ORN-ALICI-1', lineRef: 51, quantity: 10, shippedQuantity: 4, dueDate: '2026-12-15' }]);
  });
  after(async () => {
    await sahte.kapat();
    await ortam.kaldir();
  });

  test('Logo bağlantısı kapalıyken kendi anahtarı açık olsa da istek çıkmaz', async () => {
    const once = istekSayisi();
    await ayar('logo.satis-siparisi-okumasi', true);
    assert.equal((await satisSiparisleriOku(ortam.vt, kopru(), 0, '2026-10-01', null, true)).tur, 'kapali');
    assert.equal((await satisSiparisiIcerigiOku(ortam.vt, kopru(), 'ORN-SS-1', true)).tur, 'kapali');
    assert.equal((await malzemeninAcikSatislariOku(ortam.vt, kopru(), 'ORN-MLZ-1')).tur, 'kapali');
    assert.equal(istekSayisi(), once, 'bağlantı kapalıyken Logo\'ya istek gitmez');
    await ayar('logo.satis-siparisi-okumasi', false);
  });

  test('anahtar kapalıyken istek çıkmaz; yalnız Logo bağlantısı açık da yetmez', async () => {
    const once = istekSayisi();
    assert.equal((await satisSiparisleriOku(ortam.vt, kopru(), 0, '2026-10-01', null, true)).tur, 'kapali');
    await ayar('logo.baglanti', true);
    assert.equal((await satisSiparisiIcerigiOku(ortam.vt, kopru(), 'ORN-SS-1', true)).tur, 'kapali');
    assert.equal((await malzemeninAcikSatislariOku(ortam.vt, kopru(), 'ORN-MLZ-1')).tur, 'kapali');
    assert.equal(istekSayisi(), once, 'kapalıyken Logo\'ya istek gitmez');
  });

  test('açıkken liste from, cari ve imleçle süzülür; fiyat görene tutarlar gelir', async () => {
    await ayar('logo.satis-siparisi-okumasi', true);
    const r = await satisSiparisleriOku(ortam.vt, kopru(), 0, '2026-10-01', null, true);
    assert.equal(r.tur, 'basarili');
    if (r.tur !== 'basarili') return;
    assert.deepEqual(r.veri.kayitlar.map((k) => k.siparisNo), ['ORN-SS-1', 'ORN-SS-2']);
    assert.equal(r.veri.kayitlar[0]?.kdv, '200');
    assert.equal(r.veri.kayitlar[0]?.odemePlani, 'ORN-30G');
    const cari = await satisSiparisleriOku(ortam.vt, kopru(), 0, '2026-10-01', 'ORN-ALICI-2', true);
    assert.deepEqual(cari.tur === 'basarili' ? cari.veri.kayitlar.map((k) => k.siparisNo) : null, ['ORN-SS-2']);
    const imlec = await satisSiparisleriOku(ortam.vt, kopru(), 5, '2026-10-01', null, true);
    assert.deepEqual(imlec.tur === 'basarili' ? imlec.veri.kayitlar.map((k) => k.siparisNo) : null, ['ORN-SS-2']);
    assert.ok(sahte.istekler.filter((i) => i.yol.startsWith('/api/SalesOrder')).every((i) => i.yontem === 'GET'), 'yalnız GET');
  });

  test('fiyat görmeyene tutarlar null, miktarlar kalır (liste ve içerik)', async () => {
    const r = await satisSiparisleriOku(ortam.vt, kopru(), 0, '2026-10-01', null, false);
    assert.ok(r.tur === 'basarili' && r.veri.kayitlar.every((k) => k.brut === null && k.kdv === null && k.net === null && k.kur === null));
    const c = await satisSiparisiIcerigiOku(ortam.vt, kopru(), 'ORN-SS-1', false);
    assert.equal(c.tur, 'basarili');
    if (c.tur !== 'basarili' || c.veri === null) return;
    assert.equal(c.veri.net, null);
    assert.equal(c.veri.satirlar[0]?.fiyat, null);
    assert.equal(c.veri.satirlar[0]?.tutar, null);
    assert.equal(c.veri.satirlar[0]?.miktar, '10');
    assert.equal(c.veri.satirlar[0]?.sevkEdilen, '4');
  });

  test('içerik satırın irsaliye ve fatura bağını taşır; olmayan sipariş null', async () => {
    const c = await satisSiparisiIcerigiOku(ortam.vt, kopru(), 'ORN-SS-1', true);
    assert.ok(c.tur === 'basarili' && c.veri !== null);
    if (c.tur !== 'basarili' || c.veri === null) return;
    assert.equal(c.veri.satirlar[0]?.fiyat, '100');
    assert.deepEqual(c.veri.satirlar[0]?.sevkler, [{ irsaliyeKayitNo: 905, irsaliyeNo: 'ORN-IRS-5', iade: false, tarih: '2026-11-25', miktar: '4', faturaNo: 'ORN-FAT-5' }]);
    assert.deepEqual(await satisSiparisiIcerigiOku(ortam.vt, kopru(), 'ORN-YOK', true), { tur: 'basarili', veri: null });
  });

  test('malzemeyi taşıyan açık satış siparişleri', async () => {
    const r = await malzemeninAcikSatislariOku(ortam.vt, kopru(), 'ORN-MLZ-1');
    assert.deepEqual(r.tur === 'basarili' ? r.veri.map((x) => [x.siparisNo, x.miktar, x.sevkEdilen]) : null, [['ORN-SS-1', '10', '4']]);
  });

  test('akış Hazırlık\'ta bağlı: Siparişler > Logo\'dan al okur (4174)', () => {
    assert.equal(LOGO_AKISLARI.find((a) => a.anahtar === 'satis-siparisi-okuma')?.kaynak, 'bagli');
  });
});

describe('4172-1: satış siparişi cevabı ayıklama', () => {
  test('bozuk tek satır sayfayı okunmamış sayar; firma ve dönem zorunlu', () => {
    const { lines: _l, ...b } = SIPARIS;
    assert.equal(satisSiparisiSayfasiniAyikla({ data: [b], next: null, firm: 1, period: 1 })?.kayitlar.length, 1);
    assert.equal(satisSiparisiSayfasiniAyikla({ data: [b, { number: 'ORN-X' }], next: null, firm: 1, period: 1 }), null);
    assert.equal(satisSiparisiSayfasiniAyikla({ data: [b], next: null }), null);
  });
  test('içerikte bozuk sevk bağı içeriği okunmamış sayar', () => {
    assert.ok(satisSiparisiIceriginiAyikla(SIPARIS) !== null);
    const bozuk = { ...SIPARIS, lines: [{ ...SIPARIS.lines[0], dispatches: [{ dispatchNo: 'ORN-IRS' }] }] };
    assert.equal(satisSiparisiIceriginiAyikla(bozuk), null);
  });
  test('4464: satırın döviz fiyatı ve türü okunur; eski yardımcı (alan yok) geçerli, alanlar null', () => {
    const yeni = satisSiparisiIceriginiAyikla({ ...SIPARIS, lines: [{ ...SIPARIS.lines[0], currencyPrice: 12.5, currencyType: 1, lineRate: 36.42 }] });
    assert.deepEqual([yeni?.satirlar[0]?.dovizFiyati, yeni?.satirlar[0]?.dovizTuru, yeni?.satirlar[0]?.satirKuru], ['12.5', 1, '36.42']);
    const eski = satisSiparisiIceriginiAyikla(SIPARIS);
    assert.deepEqual([eski?.satirlar[0]?.dovizFiyati, eski?.satirlar[0]?.dovizTuru, eski?.satirlar[0]?.satirKuru], [null, null, null]);
  });
  test('açık satır listesi dizi olmalı', () => {
    assert.equal(acikSatislariAyikla({ data: [] }), null);
    assert.deepEqual(acikSatislariAyikla([]), []);
  });
});

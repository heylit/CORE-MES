import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { AdaySatiri, AdimSatiri, Icerik } from './sorgular.ts';
import { yururlukFarki, type FarkAdlari, type FarkIcerigi } from './yururluk-kurallari.ts';

type OperasyonKimligi = AdimSatiri['operasyonId'];
const op = (n: number): OperasyonKimligi => n as unknown as OperasyonKimligi;

const adim = (n: number, p: Partial<AdimSatiri> = {}): AdimSatiri => ({
  id: n, opNo: n * 10, operasyonId: op(n), sira: n, operasyonTipiId: 1, ad: `Adım ${n}`, kaynak: { tur: 'makine', id: 1 }, ayarSuresiDk: '30', birimSureDk: '2.50',
  islemSuresiDk: null, degisimSuresiDk: null, terminGun: null, bagimlilik: 'bekleyen', devirAdedi: null, firePayiYuzde: '0', makineKullanimi: 'tek', enKucukParca: null,
  cevrimdeParca: 1, girisKonumId: null, cikisKonumId: null, yenidenAyar: true, ilkParca: 'yok', kontrolTuru: null, muayeneSuresiSaat: null, kontrolDisi: false, fasonTuru: null,
  donusKontrolu: null, kontrolBeklemeGun: null, beklemeDk: null, hazirlikDk: '10', ayar: true, ayarDk: '20', dal: null, birlesen: [], adetCarpani: null, ciktiMalzemeId: null,
  ciktiYazili: true, ...p,
} as AdimSatiri);
const aday = (adimId: number, kaynakId: number, p: Partial<AdaySatiri> = {}): AdaySatiri =>
  ({ adimId, kaynak: { tur: 'makine', id: kaynakId }, ayarSuresiDk: '5', birimSureDk: '2', islemSuresiDk: null, degisimSuresiDk: null, ...p });
const icerik = (p: Partial<Icerik> = {}, sartnameler: FarkIcerigi['sartnameler'] = []): FarkIcerigi =>
  ({ icerik: { adimlar: [adim(1), adim(2)], adaylar: [], bilesenler: [], yanUrunler: [], ekipman: [], ...p }, sartnameler });
const ADLAR: FarkAdlari = {
  kaynak: (k) => `ORN-M${String(k.id)}`, tip: (id) => `Tip ${id}`, malzeme: (id) => (id === 99 ? null : `ORN-${id}`), konum: (id) => `Yer ${id}`, aletTuru: (id) => `Alet ${id}`, sartname: (id) => `ORN-S${id}`,
  sartnameAlanlari: () => [{ anahtar: 'sertlik', birim: 'HRC' }, { anahtar: 'yontem', birim: null }],
};
const fark = (eski: FarkIcerigi, yeni: FarkIcerigi) => yururlukFarki(eski, yeni, ADLAR);
const birinci = (p: Partial<AdimSatiri>): FarkIcerigi => icerik({ adimlar: [adim(1, p), adim(2)] });

describe('yürürlüğe alınan rota yürürlüktekinden neyle ayrılıyor (4952)', () => {
  test('A3: süre alanlarının her biri tek başına yalnız süredir; değerler birimiyle yazılır', () => {
    const sureler: [Partial<AdimSatiri>, string | null, string | null][] = [
      [{ birimSureDk: '3' }, '2,5 dk', '3 dk'], [{ ayarSuresiDk: '40' }, '30 dk', '40 dk'], [{ hazirlikDk: null }, '10 dk', null], [{ ayarDk: '25.5' }, '20 dk', '25,5 dk'],
      [{ islemSuresiDk: '1.25' }, null, '1,25 dk'], [{ degisimSuresiDk: '0.5' }, null, '0,5 dk'], [{ muayeneSuresiSaat: '2' }, null, '2 saat'], [{ terminGun: 4 }, null, '4 gün'],
    ];
    for (const [p, eski, yeni] of sureler) {
      const f = fark(icerik(), birinci(p));
      assert.deepEqual([f.yalnizSure, f.satirlar.map((s) => [s.yer, s.eski, s.yeni])], [true, [['OP 10 Adım 1', eski, yeni]]], JSON.stringify(p));
    }
  });

  test('A3: süre dışındaki her adım alanı operasyondur; süreyle birlikte değişse de', () => {
    const digerleri: Partial<AdimSatiri>[] = [
      { operasyonTipiId: 2 }, { ad: 'Başka' }, { kaynak: { tur: 'makine', id: 2 } }, { kaynak: null }, { bagimlilik: 'akisli' }, { devirAdedi: 5 }, { firePayiYuzde: '3' }, { makineKullanimi: 'paralel' },
      { enKucukParca: 5 }, { cevrimdeParca: 2 }, { girisKonumId: 7 }, { cikisKonumId: 7 }, { yenidenAyar: false }, { ilkParca: 'her_kurulum' }, { kontrolDisi: true },
      { kontrolBeklemeGun: 2 }, { beklemeDk: '60' }, { ayar: false }, { dal: 'A' }, { birlesen: ['A', 'B'] }, { adetCarpani: 2 }, { ciktiMalzemeId: 5 },
    ];
    for (const p of digerleri) {
      const f = fark(icerik(), birinci(p));
      assert.deepEqual([f.yalnizSure, f.satirlar.length], [false, 1], JSON.stringify(p));
      assert.deepEqual([fark(icerik(), birinci({ ...p, birimSureDk: '9' })).yalnizSure], [false], JSON.stringify(p));
    }
  });

  test('A4: rotaya sonradan eklenen ve burada tanınmayan alan operasyon sayılır, adıyla yazılır', () => {
    const f = fark(icerik(), birinci({ yeniSutun: 5 } as Partial<AdimSatiri>));
    assert.deepEqual(f, { yalnizSure: false, satirlar: [{ yer: 'OP 10 Adım 1', alan: 'yeniSutun', eski: null, yeni: '5' }] });
  });

  test('A5: aynı içerik fark değildir: satır kimlikleri, yeniden dizilen numaralar ve sayı yazımının sırası sayılmaz', () => {
    assert.deepEqual(fark(icerik(), icerik({ adimlar: [adim(1, { id: 71, opNo: 5, sira: 9 }), adim(2, { id: 72, ciktiYazili: false } as Partial<AdimSatiri>)] })), { yalnizSure: true, satirlar: [] });
  });

  test('A3: adım ekleme, çıkarma ve sıra operasyondur; yalnız sıra değişince tek satır yazılır', () => {
    assert.deepEqual(fark(icerik(), icerik({ adimlar: [adim(1), adim(2), adim(3)] })), { yalnizSure: false, satirlar: [{ yer: 'OP 30 Adım 3', alan: 'Adım', eski: null, yeni: 'Eklendi' }] });
    assert.deepEqual(fark(icerik(), icerik({ adimlar: [adim(2)] })), { yalnizSure: false, satirlar: [{ yer: 'OP 10 Adım 1', alan: 'Adım', eski: null, yeni: 'Çıkarıldı' }] });
    assert.deepEqual(fark(icerik(), icerik({ adimlar: [adim(2, { opNo: 10 }), adim(1, { opNo: 20 })] })),
      { yalnizSure: false, satirlar: [{ yer: null, alan: 'Adım sırası', eski: 'Adım 1, Adım 2', yeni: 'Adım 2, Adım 1' }] });
  });

  test('A3: aday tezgâhın süresi süredir; aday ekleme, çıkarma ve öncelik sırası operasyondur', () => {
    const eski = icerik({ adaylar: [aday(1, 2), aday(1, 3)] });
    const sure = fark(eski, icerik({ adaylar: [aday(1, 2, { birimSureDk: '4' }), aday(1, 3)] }));
    assert.deepEqual(sure, { yalnizSure: true, satirlar: [{ yer: 'OP 10 Adım 1', alan: 'ORN-M2: Birim süre', eski: '2 dk', yeni: '4 dk' }] });
    assert.deepEqual(fark(eski, icerik({ adaylar: [aday(1, 3), aday(1, 2)] })),
      { yalnizSure: false, satirlar: [{ yer: 'OP 10 Adım 1', alan: 'Aday tezgâh sırası', eski: 'ORN-M2, ORN-M3', yeni: 'ORN-M3, ORN-M2' }] });
    const f = fark(eski, icerik({ adaylar: [aday(1, 2), aday(1, 4)] }));
    assert.deepEqual([f.yalnizSure, f.satirlar.map((s) => [s.alan, s.eski, s.yeni])], [false, [['Aday tezgâh', null, 'ORN-M4'], ['Aday tezgâh', 'ORN-M3', null]]]);
  });

  test('A3: bileşen miktarı, yan ürün, ekipman ve şartname operasyondur; satır eski ve yeni değeriyle yazılır', () => {
    const bilesen = (miktar: string, fireYuzde = '0') => icerik({ bilesenler: [{ adimId: 1, malzemeId: 5, miktar, fireYuzde }] });
    assert.deepEqual(fark(bilesen('1'), bilesen('2.500', '4')), { yalnizSure: false, satirlar: [{ yer: 'OP 10 Adım 1', alan: 'Bileşen: ORN-5', eski: '1', yeni: '2,5, fire %4' }] });
    assert.deepEqual(fark(bilesen('1'), bilesen('1')).satirlar, []);
    assert.equal(fark(icerik(), icerik({ yanUrunler: [{ adimId: 1, malzemeId: 99, miktar: '1' }] })).satirlar[0]?.alan, 'Yan ürün: No 99');
    const ekipman = (adet: number) => icerik({ ekipman: [{ adimId: 2, tur: 'aparat', malzemeId: 6, aletTuruId: null, aciklama: null, adet, asama: 'ayar_isleme' }] });
    assert.deepEqual(fark(ekipman(1), ekipman(2)), { yalnizSure: false, satirlar: [{ yer: 'OP 20 Adım 2', alan: 'Ekipman: ORN-6', eski: '1 adet', yeni: '2 adet' }] });
    const f = fark(icerik({}, [{ opNo: 10, sartnameId: 3, degerler: {} }]), icerik());
    assert.deepEqual(f, { yalnizSure: false, satirlar: [{ yer: 'OP 10 Adım 1', alan: 'Şartname: ORN-S3', eski: 'Var', yeni: null }] });
  });

  test('5312 B: şartname değeri okunur yazılır; aralık birimiyledir, sürümden kalkan alanın değeri de görünür', () => {
    const s = (degerler: FarkIcerigi['sartnameler'][number]['degerler']) => icerik({}, [{ opNo: 10, sartnameId: 3, degerler }]);
    assert.deepEqual(fark(s({ yontem: 'Rockwell C', sertlik: [36, 40] }), s({ yontem: 'Rockwell C', sertlik: [38.5, 42] })).satirlar,
      [{ yer: 'OP 10 Adım 1', alan: 'Şartname: ORN-S3', eski: '36 – 40 HRC, Rockwell C', yeni: '38,5 – 42 HRC, Rockwell C' }]);
    assert.deepEqual(fark(s({}), s({ eski: 5 })).satirlar.map((x) => [x.eski, x.yeni]), [['Var', '5']]);
  });

  test('Adımda aynı kart iki satırsa satırlar sırasıyla eşlenir', () => {
    const iki = (a: string, b: string) => icerik({ bilesenler: [{ adimId: 1, malzemeId: 5, miktar: a, fireYuzde: '0' }, { adimId: 1, malzemeId: 5, miktar: b, fireYuzde: '0' }] });
    assert.deepEqual(fark(iki('1', '2'), iki('1', '2')).satirlar, []);
    assert.deepEqual(fark(iki('1', '2'), iki('1', '3')).satirlar.map((s) => [s.eski, s.yeni]), [['2', '3']]);
  });
});

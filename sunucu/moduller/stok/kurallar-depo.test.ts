import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
  cikisOnerisi,
  gozTamSayildiMi,
  irsaliyeBelgeAdi,
  kendiSayimiOnayaGiderMi,
  logoAmbari,
  logoEslesmeDurumu,
  logoyaGiderMi,
  malKabulGozOnerisi,
  partiSec,
  planaSayilirMi,
  sahipsizStatuluHesapla,
  sayimBekliyorMu,
  sayimFarki,
  sayimKarariEngeli,
  sayimOnayaGiderMi,
  stokDurumu,
  teslimLotlari,
} from './kurallar.ts';

describe('stok kuralları (saf)', () => {

  test('DEP-05/06/07/08 çıkış önerisi: en eski giriş önce, bölünebilir; fason, üretim çıkışı ve hurda dışında; bakiye yoksa veri yetersiz', () => {
    const s = (id: number, ilk: string, miktar: string, konumTur = 'raf_gozu') => ({ bakiyeId: id, konumId: id, konumKod: `K${id}`, konumTur, partiId: null, partiEtiketi: null, miktar, ilkGiris: ilk });
    const o = cikisOnerisi([s(1, '2026-10-05T10:00:00Z', '4'), s(2, '2026-10-01T10:00:00Z', '3'), s(3, '2026-09-01T10:00:00Z', '9', 'fason')], '5');
    assert.equal(o.yeterli, true);
    assert.deepEqual(o.oneriler.map((x) => [x.bakiyeId, x.miktar]), [[2, '3'], [1, '2']]);
    assert.equal(o.mevcut, '7');
    assert.deepEqual(cikisOnerisi([], '1'), { veriYetersiz: true, yeterli: false, mevcut: '0', oneriler: [] });
    assert.equal(cikisOnerisi([s(4, '2026-10-01T10:00:00Z', '-2')], '1').veriYetersiz, true);
    assert.equal(cikisOnerisi([s(5, '2026-10-01T10:00:00Z', '4', 'hurda')], '1').veriYetersiz, true, 'hurda öneriye girmez (#1304)');
    // Y1: üretim çıkışındaki parça başka emrindir; en eski olsa da önerilmez.
    const cikis = cikisOnerisi([s(5, '2026-09-01T10:00:00Z', '9', 'uretim_cikisi'), s(6, '2026-10-01T10:00:00Z', '2')], '3');
    assert.deepEqual(cikis.oneriler.map((x) => x.bakiyeId), [6]);
    assert.equal(cikis.mevcut, '2');
  });

  test('3187 a, 3191 a teslim lotları: bütün uygun lotlar seçilen sırayla, öneri payıyla; tarihi geçen hiçbir sırada verilmez', () => {
    const s = (id: number, ilk: string, miktar: string, sonKullanma: string | null = null, konumTur = 'raf_gozu') =>
      ({ bakiyeId: id, konumId: id, konumKod: `K${id}`, konumTur, partiId: id, partiEtiketi: `L${id}`, miktar, ilkGiris: ilk, sonKullanma });
    const lotlar = [s(1, '2026-10-01T10:00:00Z', '4'), s(2, '2026-10-05T10:00:00Z', '3', '2026-12-01'), s(3, '2026-10-09T10:00:00Z', '5', '2027-01-01'), s(4, '2026-09-01T10:00:00Z', '9', '2026-11-01'), s(5, '2026-08-01T10:00:00Z', '9', null, 'istasyon')];
    const sirayla = (sira?: 'fefo' | 'fifo' | 'lifo') => teslimLotlari(lotlar, '6', '2026-11-13', sira).lotlar.map((x) => [x.bakiyeId, x.onerilen]);
    assert.deepEqual(sirayla(), [[2, '3'], [3, '3'], [1, null]], 'verilmezse bugünkü kural: son kullanma tarihi olan önce');
    assert.deepEqual(sirayla('fefo'), sirayla());
    assert.deepEqual(sirayla('fifo'), [[1, '4'], [2, '2'], [3, null]], 'ilk giren önce, tarihe bakmadan');
    assert.deepEqual(sirayla('lifo'), [[3, '5'], [2, '1'], [1, null]], 'son giren önce');
    const o = teslimLotlari(lotlar, '20', '2026-11-13', 'lifo');
    assert.deepEqual([o.yeterli, o.mevcut, o.veriYetersiz], [false, '12', false]);
    assert.deepEqual(o.lotlar[0], { bakiyeId: 3, konumId: 3, konumKod: 'K3', partiId: 3, partiEtiketi: 'L3', miktar: '5', ilkGiris: '2026-10-09T10:00:00Z', sonKullanma: '2027-01-01', onerilen: '5' });
    assert.deepEqual(teslimLotlari([], '1'), { veriYetersiz: true, yeterli: false, mevcut: '0', lotlar: [] });
    assert.deepEqual(cikisOnerisi(lotlar, '6', '2026-11-13').oneriler.map((x) => x.bakiyeId), [2, 3], 'çıkış önerisinin sırası değişmedi (2099-4 a)');
  });

  test('DEP-23/24 parti seçimi: tek parti kendiliğinden, birden çoksa seçim; partisiz satır partiyi uydurmaz', () => {
    assert.deepEqual(partiSec([7], undefined), { tur: 'tamam', partiId: 7, secim: 'tek_parti' });
    assert.deepEqual(partiSec([7, 8], undefined), { tur: 'secim-gerekli', partiler: [7, 8] });
    assert.deepEqual(partiSec([7, 8], 8), { tur: 'tamam', partiId: 8, secim: 'kisi' });
    assert.deepEqual(partiSec([null], undefined), { tur: 'tamam', partiId: null, secim: null });
  });

  test('DEP-28 kritik durum: tanımsızsa sayı uydurulmaz; eksi önce gelir', () => {
    assert.equal(stokDurumu('5', null), 'tanimsiz');
    assert.equal(stokDurumu('5', '5'), 'kritik');
    assert.equal(stokDurumu('6', '5'), 'yeterli');
    assert.equal(stokDurumu('-1', null), 'eksi');
  });

  test('DEP-15 sayım bekleyen: süre tanımlı değilse kural çalışmaz (null)', () => {
    assert.equal(sayimBekliyorMu(null, '2026-10-07T00:00:00Z', null), null);
    assert.equal(sayimBekliyorMu(null, '2026-10-07T00:00:00Z', 30), true);
    assert.equal(sayimBekliyorMu('2026-09-01T00:00:00Z', '2026-10-07T00:00:00Z', 30), true);
    assert.equal(sayimBekliyorMu('2026-09-20T00:00:00Z', '2026-10-07T00:00:00Z', 30), false);
  });

  test('DEP-16 sayım farkı yönü ve miktarı', () => {
    assert.deepEqual(sayimFarki('10', '12.5'), { tur: 'sayim_fazla', miktar: '2.5' });
    assert.deepEqual(sayimFarki('10', '7'), { tur: 'sayim_eksik', miktar: '3' });
    assert.deepEqual(sayimFarki('10', '10.000'), { tur: 'yok' });
  });

  test('1279 a sayım farkı eşiği ve ikinci yetkili', () => {
    assert.equal(sayimOnayaGiderMi('10', '10', '0'), false, 'fark yoksa onay yok');
    assert.equal(sayimOnayaGiderMi('10', '9.999', '0'), true, 'eşik 0 her farkı onaya gönderir');
    assert.equal(sayimOnayaGiderMi('10', '9', '10'), false, 'eşiğe eşit fark yazılır');
    assert.equal(sayimOnayaGiderMi('10', '11.001', '10'), true);
    assert.equal(sayimOnayaGiderMi('200', '195', '2.5'), false);
    assert.equal(sayimOnayaGiderMi('200', '194.9', '2.5'), true);
    assert.equal(sayimOnayaGiderMi('0', '1', '100'), true, 'sistemde stok yoksa oran tanımsız');
    assert.equal(sayimOnayaGiderMi('-2', '0', '100'), true);
    // 4815: `herFark` eşiğe baktırmaz; fark yoksa yine onay yok.
    for (const [sistem, sayilan] of [['10', '9.999'], ['10', '10.001'], ['10', '0'], ['0', '1'], ['-2', '0']] as const) assert.equal(sayimOnayaGiderMi(sistem, sayilan, '100', true), true, `${sistem} > ${sayilan}`);
    for (const m of ['10', '0', '-2']) assert.equal(sayimOnayaGiderMi(m, m, '0', true), false);
    assert.equal(sayimOnayaGiderMi('10', '0', '100', false), false, 'yüzde 100 eşikte tamamı eksik sayılan göz de yazılır');
    assert.deepEqual([[true, true], [true, false], [false, true], [false, false]].map(([dortGoz, yetki]) => kendiSayimiOnayaGiderMi(dortGoz!, yetki!)), [true, false, false, false]);
    assert.equal(sayimKarariEngeli({ durum: 'bekliyor', sayanKisiId: 5 }, 7, true), null);
    assert.equal(sayimKarariEngeli({ durum: 'bekliyor', sayanKisiId: 5 }, 5, false), null, '4745 dört göz kapalıyken sayan da karar verir');
    assert.match(sayimKarariEngeli({ durum: 'bekliyor', sayanKisiId: 5 }, 5, true) ?? '', /kendi farkını/);
    assert.match(sayimKarariEngeli({ durum: 'onaylandi', sayanKisiId: 5 }, 5, false) ?? '', /karara bağlanmış/);
  });

  test('DEP-39 Logo eşleşme durumu sayılan ve irsaliye miktarından', () => {
    assert.equal(logoEslesmeDurumu('10', null), 'irsaliye_bekleniyor');
    assert.equal(logoEslesmeDurumu('10', '10.000'), 'eslesti');
    assert.equal(logoEslesmeDurumu('10', '9'), 'fark_var');
  });

  test('DEP-50/51 Logo: yalnız üretime sarf ve üretim girişi gider; ambar karşılığı yoksa uydurulmaz', () => {
    assert.equal(logoyaGiderMi({ tur: 'cikis', cikisNedeni: 'uretime_sarf', girisKaynagi: null }), true);
    assert.equal(logoyaGiderMi({ tur: 'giris', cikisNedeni: null, girisKaynagi: 'uretim' }), true);
    assert.equal(logoyaGiderMi({ tur: 'giris', cikisNedeni: null, girisKaynagi: 'mal_kabul' }), false);
    assert.equal(logoyaGiderMi({ tur: 'cikis', cikisNedeni: 'sevk', girisKaynagi: null }), false);
    assert.deepEqual(logoAmbari(null), { tur: 'karsilik-yok' });
    assert.deepEqual(logoAmbari(3), { tur: 'tamam', ambarNo: 3 });
  });

  test('DEP-34 mal kabul göz önerisi: malzemenin gözü, yoksa kolay kattaki boş göz, yoksa veri yetersiz (null)', () => {
    const a = (konumId: number, kod: string, katNo: number, bos: boolean, buMalzemeVar = false) => ({ konumId, kod, katNo, bos, buMalzemeVar });
    assert.equal(malKabulGozOnerisi([a(1, 'A-01-01', 1, true), a(2, 'A-01-03', 3, false, true)])?.konumId, 2);
    assert.equal(malKabulGozOnerisi([a(1, 'A-01-01', 1, true), a(3, 'A-01-02', 2, true)])?.konumId, 3);
    assert.equal(malKabulGozOnerisi([a(1, 'A-01-01', 1, false)]), null);
  });
});

describe('STK-3 a: göz tamamı sayılınca sayıldı', () => {
  test('boş ve kısmi sayım gözü kapatmaz; her dolu satır sayılınca kapatır; sıfır satır sayılmak zorunda değil', () => {
    const b = [{ malzemeId: 1, partiId: 7, miktar: '5' }, { malzemeId: 2, partiId: null, miktar: '1.500' }, { malzemeId: 3, partiId: null, miktar: '0' }];
    assert.equal(gozTamSayildiMi(b, []), false);
    assert.equal(gozTamSayildiMi(b, [{ malzemeId: 1, partiId: 7 }]), false);
    assert.equal(gozTamSayildiMi(b, [{ malzemeId: 1, partiId: null }, { malzemeId: 2, partiId: null }]), false, 'parti farklı satır sayılmış sayılmaz');
    assert.equal(gozTamSayildiMi(b, [{ malzemeId: 1, partiId: 7 }, { malzemeId: 2, partiId: null }]), true);
    assert.equal(gozTamSayildiMi([], []), true, 'boş göz');
    const durumlu = [{ malzemeId: 1, partiId: 7, statuId: null, kaliteDurumu: 'serbest' as const, miktar: '1' }, { malzemeId: 1, partiId: 7, statuId: 3, kaliteDurumu: 'red' as const, miktar: '1' }];
    assert.equal(gozTamSayildiMi(durumlu, [durumlu[0]!]), false, 'başka durum sayılmış sayılmaz');
    assert.equal(gozTamSayildiMi(durumlu, [durumlu[0]!, { ...durumlu[1]!, statuId: null }]), false);
    assert.equal(gozTamSayildiMi(durumlu, durumlu), true);
  });
  test('2547 a sahipsizStatuluHesapla: red sayılmaz, açık emre ayrılan önce serbest sonra şartlı kalemden düşer, kapanan emrin rezervesi düşmez', () => {
    const st = (statuId: number, kaliteDurumu: 'serbest' | 'sartli' | 'karar_bekliyor' | 'red', miktar: bigint) => ({ malzemeId: 1, statuId, kaliteDurumu, miktar, konumlar: ['K'] });
    const ozet = (x: ReturnType<typeof sahipsizStatuluHesapla>) => x.map((s) => [s.statuId, s.kaliteDurumu, s.ayrilan, s.sahipsiz]);
    const stoklar = [st(7, 'red', 5000n), st(7, 'sartli', 4000n), st(7, 'serbest', 3000n), st(7, 'karar_bekliyor', 2000n)];
    assert.deepEqual(ozet(sahipsizStatuluHesapla(stoklar, [])), [[7, 'serbest', 0n, 3000n], [7, 'sartli', 0n, 4000n], [7, 'karar_bekliyor', 0n, 2000n]], 'red listede yok');
    const acik = { malzemeId: 1, statuId: 7, miktar: 5000n, emirDurumu: 'basladi' };
    assert.deepEqual(ozet(sahipsizStatuluHesapla(stoklar, [acik])), [[7, 'sartli', 2000n, 2000n], [7, 'karar_bekliyor', 0n, 2000n]], 'serbest 3 tükenir, şartlıdan 2 düşer');
    assert.deepEqual(ozet(sahipsizStatuluHesapla(stoklar, [{ ...acik, miktar: 8000n }])), [[7, 'karar_bekliyor', 1000n, 1000n]], 'artan karar bekleyenden düşer');
    assert.deepEqual(ozet(sahipsizStatuluHesapla(stoklar, [{ ...acik, miktar: 20000n }])), [], 'red ayrılana karşılık sayılmaz, eksi uydurulmaz');
    assert.deepEqual(ozet(sahipsizStatuluHesapla(stoklar, [{ ...acik, emirDurumu: 'kapandi' }, { ...acik, emirDurumu: null }])).length, 3, 'kapanan ya da bulunamayan emrin rezervesi ayrılmış sayılmaz');
    assert.deepEqual(ozet(sahipsizStatuluHesapla([st(7, 'serbest', 1000n), st(8, 'serbest', 1000n)], [acik])), [[8, 'serbest', 0n, 1000n]], 'ayrılan yalnız kendi statüsünden düşer');
    assert.deepEqual(['serbest', 'sartli', 'karar_bekliyor', 'red'].map((k) => planaSayilirMi(k as 'serbest')), [true, true, false, false]);
  });

  test('3063 irsaliye belge adı: irsaliye no varsa ad onu taşır, ikinci belge sırasını alır, ad 120 karakteri geçmez', () => {
    assert.equal(irsaliyeBelgeAdi('MK-000001', 'ORN-1', 1), 'İrsaliye ORN-1 (MK-000001)');
    assert.equal(irsaliyeBelgeAdi('MK-000001', null, 1), 'İrsaliye (MK-000001)');
    assert.equal(irsaliyeBelgeAdi('MK-000001', null, 3), 'İrsaliye (MK-000001) · 3');
    assert.ok(irsaliyeBelgeAdi('MK-000001', 'X'.repeat(200), 2).length <= 120);
  });
});

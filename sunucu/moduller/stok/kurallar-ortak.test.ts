import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
  SAYIM_DISI_KONUMLAR,
  adetMiktari,
  binde,
  bindenMetin,
  bolmeNo,
  ciktininSonrakiYeri,
  dusumKarari,
  eksiKaliteEngeli,
  faturaliSevkEngeli,
  firmaKonumuMu,
  gidisGeriMiktari,
  gozKodu,
  ilkGirisBirlesik,
  kalanAmbalajAdedi,
  malKabulKonumuEngeli,
  partiDenetimi,
  partiGereksinimi,
  rafGozleri,
  rotaSirala,
  sevkAciklamasi,
  sevkTeslimIsi,
  statuAramasi,
  statuKartEngeli,
  statuKodlari,
  stoklanirMi,
  stoksuzStatuler,
  uretimGirisiDurumEngeli,
  uretimGirisiEngeli,
  uretimGirisiHedefi,
  uretimGirisiKartEngeli,
  uretimGirisiKesirEngeli,
} from './kurallar.ts';

describe('stok kuralları (saf)', () => {

  test('DEP-42 toplama rotası: önce rafsız konum, raflar sırayla, koridorda yılan, gözde kat yukarı', () => {
    const d = (konumKod: string, rafKod: string | null, bolmeNo: number | null, katNo: number | null) => ({ konumKod, rafKod, bolmeNo, katNo });
    const s = rotaSirala([d('B-01-01', 'B', 1, 1), d('A-02-01', 'A', 2, 1), d('KABUL', null, null, null), d('B-03-01', 'B', 3, 1), d('A-01-02', 'A', 1, 2), d('A-01-01', 'A', 1, 1)]);
    assert.deepEqual(s.map((x) => x.konumKod), ['KABUL', 'A-01-01', 'A-01-02', 'A-02-01', 'B-03-01', 'B-01-01']);
  });

  test('miktar binde tam sayıyla hesaplanır, ondalık hata payı olmaz', () => {
    assert.equal(binde('0.1') + binde('0.2'), binde('0.3'));
    assert.equal(bindenMetin(binde('12.500')), '12.5');
    assert.equal(bindenMetin(-binde('3')), '-3');
    assert.throws(() => binde('1.2345'));
  });

  test('DEP-14 raf adresi: Kod-Bölme-Kat; tek ve çift numaralama koridorun iki yüzü', () => {
    assert.equal(gozKodu('A', 3, 2), 'A-03-02');
    assert.deepEqual([0, 1, 2].map((k) => bolmeNo('tek', 1, k)), [1, 3, 5]);
    assert.deepEqual([0, 1, 2].map((k) => bolmeNo('cift', 1, k)), [2, 4, 6]);
    assert.deepEqual([0, 1].map((k) => bolmeNo('sirali', 7, k)), [7, 8]);
    const g = rafGozleri({ kod: 'B', numaralama: 'tek', ilkBolme: 1, bolmeSayisi: 2, katSayisi: 2 });
    assert.deepEqual(g.map((x) => x.kod), ['B-01-01', 'B-01-02', 'B-03-01', 'B-03-02']);
    assert.equal(new Set(g.map((x) => x.kod)).size, g.length);
  });

  test('DEP-02/03/04 düşüm: yeterliyse yazılır; yetmezse onay ister; onayla eksi yazılır; yeterliyken onay yok sayılır', () => {
    assert.deepEqual(dusumKarari('5', '3', false), { tur: 'yaz', onayliEksi: false });
    assert.deepEqual(dusumKarari('5', '8', false), { tur: 'onay-gerekli', mevcut: '5' });
    assert.deepEqual(dusumKarari('5', '8', true), { tur: 'yaz', onayliEksi: true });
    assert.deepEqual(dusumKarari('5', '5', true), { tur: 'yaz', onayliEksi: false });
  });

  test('DEP-20/48/49 parti türe göre: hammadde, yarı mamul ve mamul girişte lot alır (#1018); sarfta sertifika tek başına parti açmaz; demirbaş parti almaz', () => {
    assert.equal(partiGereksinimi('hammadde', 'mal_kabul'), 'lot');
    assert.equal(partiGereksinimi('sarf', 'mal_kabul'), 'lot');
    assert.equal(partiGereksinimi('mamul', 'uretim'), 'emir');
    assert.equal(partiGereksinimi('yarimamul', 'mal_kabul'), 'lot');
    assert.equal(partiGereksinimi('demirbas', 'mal_kabul'), 'yok');
    assert.equal(partiDenetimi('hammadde', 'mal_kabul', { parti: null }), null);
    assert.equal(partiDenetimi('hammadde', 'mal_kabul', { parti: { sertifikaNo: 'S1' } }), null);
    assert.equal(partiDenetimi('hammadde', 'mal_kabul', { parti: { dokumNo: 'D1' } }), null);
    assert.equal(partiDenetimi('sarf', 'mal_kabul', { parti: null }), null);
    assert.match(partiDenetimi('demirbas', 'mal_kabul', { parti: { tedarikciPartiNo: 'X' } }) ?? '', /Demirbaş/);
    assert.equal(partiDenetimi('mamul', 'mal_kabul', {}), null);
    assert.equal(partiDenetimi('sarf', 'mal_kabul', { parti: { sertifikaNo: 'S1' } }), null);
    assert.match(partiDenetimi('mamul', 'uretim', { parti: { sertifikaNo: 'S1' } }) ?? '', /Sertifika/);
  });

  test('DEP-09 taşımada ilk giriş ikisinin eskisi', () => {
    assert.equal(ilkGirisBirlesik('2026-10-05T10:00:00+03:00', '2026-10-01T10:00:00+03:00'), '2026-10-01T10:00:00+03:00');
  });

  test('DEP-27 ambalaj adedi miktarla orantılı azalır, kesir yukarı yuvarlanır', () => {
    assert.equal(kalanAmbalajAdedi(10, '100', '45'), 5);
    assert.equal(kalanAmbalajAdedi(10, '100', '41'), 5);
    assert.equal(kalanAmbalajAdedi(null, '100', '41'), null);
    assert.equal(kalanAmbalajAdedi(4, '10', '-2'), null);
  });

  test('MH1 hizmet stoklanmaz; malzeme türleri stoklanır', () => {
    assert.equal(stoklanirMi('hizmet'), false);
    for (const tur of ['hammadde', 'yarimamul', 'mamul', 'sarf', 'demirbas']) assert.equal(stoklanirMi(tur), true);
  });
});

describe('5115 kendi kartına çıkan ara parçanın sonraki yeri', () => {
  const a = (sira: number, istasyonId: number | null, ugramaz?: true) => ({ sira, opNo: sira * 10, istasyonId, statuId: null, ...(ugramaz ? { ugramaz } : {}) });
  const rota = [a(1, 1), a(2, null), a(3, 1), a(4, 2)];
  const yer = (r: ReturnType<typeof a>[], ist: number, ...op: number[]) => ciktininSonrakiYeri(r, ist, new Set(op));
  test('buradan çıkan parça çıktığı adımın ardına gider', () => {
    assert.deepEqual(yer(rota, 1, 10), { yok: 'fason', adim: { opNo: 20, ad: null }, cikisOpNo: 10 });
    assert.deepEqual(yer([...rota].reverse(), 1, 30), { istasyonId: 2, opNo: 40 });
    assert.deepEqual(yer([a(1, 1), a(2, 1), a(3, 2)], 1, 10), { yok: 'ayni-istasyon', adim: { opNo: 20, ad: null }, cikisOpNo: 10 });
    assert.deepEqual(yer([a(1, 1), a(2, 2), a(3, 1)], 1, 30), { yok: 'son-adim' });
    assert.deepEqual(yer(rota, 1, 10, 30), { istasyonId: 2, opNo: 40 }, 'aynı kart iki adımdan çıkıyorsa ayırt edilemez, son adım sayılır');
  });
  test('başka yerde çıkıp gelen parça burada işlenir, sonraki yer onun ardıdır', () => {
    assert.deepEqual(yer(rota, 1, 20), { istasyonId: 2, opNo: 40 });
    assert.deepEqual(yer([a(1, 1), a(2, 2), a(3, 1), a(4, 1), a(5, null), a(6, 1)], 1, 20), { yok: 'fason', adim: { opNo: 50, ad: null }, cikisOpNo: 40 });
  });
  test('dallı rotada adımın ardı onu öncül gösterendir; öteki dalın adımı sonraki yer olmaz', () => {
    const b = (sira: number, istasyonId: number | null, onculler: number[], ugramaz?: true) => ({ ...a(sira, istasyonId, ugramaz), onculler });
    const iki = [b(1, 1, []), b(2, 1, []), b(3, 2, [10, 20])];
    assert.deepEqual([yer(iki, 1, 10), yer(iki, 1, 20)], [{ istasyonId: 2, opNo: 30 }, { istasyonId: 2, opNo: 30 }]);
    const fasonlu = [b(1, 1, []), b(2, null, []), b(3, 1, [20]), b(4, 2, [10, 30])];
    assert.deepEqual([yer(fasonlu, 1, 10), yer(fasonlu, 1, 20), yer(fasonlu, 1, 30)], [{ istasyonId: 2, opNo: 40 }, { istasyonId: 2, opNo: 40 }, { istasyonId: 2, opNo: 40 }]);
    assert.deepEqual(yer([b(1, 1, []), b(2, 3, [10], true), b(3, null, [20]), b(4, 1, [30])], 1, 10), { yok: 'fason', adim: { opNo: 30, ad: null }, cikisOpNo: 10 });
    assert.deepEqual(yer([b(1, 1, []), b(2, 3, [10]), b(3, 2, [10]), b(4, 1, [20, 30])], 1, 10), { istasyonId: 3, opNo: 20 }, 'iki ardıldan sırası önde olan');
  });
  test('uğramadığı adım atlanır; çıkaran ya da buradan sonra gelen adım yoksa null', () => {
    assert.deepEqual(yer([a(1, 1), a(2, 3, true), a(3, null), a(4, 1)], 1, 10), { yok: 'fason', adim: { opNo: 30, ad: null }, cikisOpNo: 10 });
    assert.deepEqual([yer(rota, 1), yer(rota, 1, 40), yer(rota, 9, 10)], [null, null, null]);
  });
});

describe('stok kuralları: test bulguları 16.1, 21.4, 17.3 (saf)', () => {
  test('16.1 eksiKaliteEngeli: red ya da karar bekleyen parça varken eksi onayı açmaz; yalnız serbest ve şartlı kalite engellemez', () => {
    assert.equal(eksiKaliteEngeli([]), null);
    assert.equal(eksiKaliteEngeli([{ kaliteDurumu: 'sartli', miktar: '3.000' }]), null);
    assert.equal(eksiKaliteEngeli([{ kaliteDurumu: 'red', miktar: '0.000' }]), null);
    assert.match(eksiKaliteEngeli([{ kaliteDurumu: 'red', miktar: '10.000' }]) ?? '', /^Bu gözdeki parça serbest değil: 10 red \(karantinada\)\. Eksi onayı kalite kararını aşmaz/);
    assert.match(eksiKaliteEngeli([{ kaliteDurumu: 'karar_bekliyor', miktar: '2.500' }, { kaliteDurumu: 'red', miktar: '1' }]) ?? '',
      /1 red \(karantinada\), 2\.5 kalite kararı bekliyor/);
  });
  test('B-7 uretimGirisiDurumEngeli: açık ve bitmiş emre giriş yazılır; taslak, iptal ve kapanışı onaylanmış emre yazılmaz', () => {
    for (const d of ['planli', 'basladi', 'bitti']) assert.equal(uretimGirisiDurumEngeli(d, false), null, d);
    assert.equal(uretimGirisiDurumEngeli('iptal', false), 'İptal edilmiş emre üretim girişi yazılmaz.');
    assert.equal(uretimGirisiDurumEngeli('taslak', false), 'Emir henüz planlanmadı; üretim girişi yazılmaz.');
    assert.equal(uretimGirisiDurumEngeli('bitti', true), 'Emrin kapanışı onaylanmış; üretim girişi yazılmaz.');
    assert.equal(uretimGirisiDurumEngeli('planli', true), 'Emrin kapanışı onaylanmış; üretim girişi yazılmaz.', 'geri açılmamış kapanış her durumda kapatır');
  });
  test('21.4 uretimGirisiEngeli: girilenle birlikte adedi aşan giriş reddedilir, sınırdaki geçer; aşılmışsa kalan 0 yazılır', () => {
    assert.equal(uretimGirisiEngeli(5, '0', '5'), null);
    assert.equal(uretimGirisiEngeli(5, '4.000', '1'), null);
    assert.equal(uretimGirisiEngeli(5, '5.000', '5'), 'Üretim girişi emrin girilmemiş adedini (0) aşamaz.');
    assert.equal(uretimGirisiEngeli(5, '2.000', '3.001'), 'Üretim girişi emrin girilmemiş adedini (3) aşamaz.');
    assert.equal(uretimGirisiEngeli(5, '7.000', '1'), 'Üretim girişi emrin girilmemiş adedini (0) aşamaz.');
    assert.equal(uretimGirisiEngeli(5, '2.000', '1', 2), null, '4760: devreye almada girilmeyen parça kalandan düşer');
    assert.equal(uretimGirisiEngeli(5, '2.000', '2', 2), 'Üretim girişi emrin girilmemiş adedini (1) aşamaz; devreye alırken 2 parça için “girme” denmiş.');
  });
  test('17.3 sevkTeslimIsi: yalnız ürün sevkinin teslim çıkışı işini verir; yola çıkış, elle sevk ve başka açıklama null', () => {
    const teslim = sevkAciklamasi(42, 'UE-2026-0007', 'teslim');
    assert.equal(sevkTeslimIsi({ tur: 'cikis', cikisNedeni: 'sevk', aciklama: teslim }), 42);
    assert.equal(sevkTeslimIsi({ tur: 'cikis', cikisNedeni: 'sevk', aciklama: `${teslim} · red parça` }), 42);
    assert.equal(sevkTeslimIsi({ tur: 'transfer', cikisNedeni: null, aciklama: sevkAciklamasi(42, 'UE-2026-0007', 'yola') }), null);
    assert.equal(sevkTeslimIsi({ tur: 'cikis', cikisNedeni: 'sevk', aciklama: 'Elle sevk' }), null);
    assert.equal(sevkTeslimIsi({ tur: 'cikis', cikisNedeni: 'diger', aciklama: teslim }), null);
    assert.equal(sevkTeslimIsi({ tur: 'cikis', cikisNedeni: 'sevk', aciklama: null }), null);
  });
  test('Soru 186 a faturaliSevkEngeli: sevki bağlayan fatura varsa geri alma numarasıyla durur', () => {
    assert.equal(faturaliSevkEngeli([]), null);
    assert.equal(faturaliSevkEngeli(['FAT-1', '#4']), 'Sevk faturalandı (FAT-1, #4); stok çıkışı geri alınmaz. Önce faturayı iptal edin ya da iade kesin.');
  });

  test('statü arama ve tanımlı statüler (K-X8): ad, malzeme ve mamül koduyla bulunur; stoklu statü tanımlı satırına düşmez', () => {
    const st = [
      { id: 3, malzemeNo: 'ym-01', ad: 'OP 10 Torna', urunKodu: 'MM-9' },
      { id: 1, malzemeNo: 'YM-01', ad: 'OP 20 İşleme', urunKodu: null },
      { id: 2, malzemeNo: 'YM-02', ad: 'OP 10 Torna', urunKodu: 'MM-9' },
    ];
    assert.deepEqual(statuAramasi(st, ' op 10 '), [3, 2]);
    assert.deepEqual(statuAramasi(st, 'işleme'), [1]);
    assert.deepEqual(statuAramasi(st, 'mm-9'), [3, 2]);
    assert.deepEqual(statuAramasi(st, '  '), []);
    assert.deepEqual(statuKodlari(st), ['YM-01', 'YM-02']);
    assert.deepEqual(stoksuzStatuler(st, 'YM-01', [{ statuId: null }, { statuId: 3 }]), [{ statuId: 1 }]);
    assert.deepEqual(stoksuzStatuler(st, 'YM-01', []), [{ statuId: 1 }, { statuId: 3 }]);
    assert.deepEqual(stoksuzStatuler(st, 'HM-1', []), []);
  });
});

describe('1784: üretim girişi ve statü kartı', () => {
  test('K14 a: başlamamış emirde sınır kayıtlı sağlam adet (yoksa 0); başlamışta sağlam yoksa emir adedi', () => {
    assert.equal(uretimGirisiHedefi('planli', null, 10), 0);
    assert.equal(uretimGirisiHedefi('planli', 4, 10), 4);
    assert.equal(uretimGirisiHedefi('basladi', null, 10), 10);
    assert.equal(uretimGirisiHedefi('bitti', 7, 10), 7);
  });
  test('emrin ağacında olmayan mamul reddedilir; emrin ürünü, düğüm kartı ve yarı mamul geçer', () => {
    const agac = new Set([5, 9]);
    assert.equal(uretimGirisiKartEngeli('mamul', 5, agac), null);
    assert.equal(uretimGirisiKartEngeli('mamul', 9, agac), null);
    assert.equal(uretimGirisiKartEngeli('yarimamul', 3, agac), null);
    assert.ok(uretimGirisiKartEngeli('mamul', 3, agac));
  });
  test('adetle sayılan kart tam sayı ister; başkası ondalık alır', () => {
    assert.equal(uretimGirisiKesirEngeli('2', true), null);
    assert.equal(uretimGirisiKesirEngeli('2.000', true), null);
    assert.ok(uretimGirisiKesirEngeli('0.5', true));
    assert.equal(uretimGirisiKesirEngeli('0.5', false), null);
  });
  test('statü yalnız kendi kartına verilir (büyük-küçük harf ve boşluk farkı sayılmaz); listede olmayan statüye karışılmaz', () => {
    assert.equal(statuKartEngeli('HM-1', 'HM-1'), null);
    assert.equal(statuKartEngeli(' hm-1', 'HM-1'), null);
    assert.equal(statuKartEngeli(undefined, 'HM-1'), null);
    assert.ok(statuKartEngeli('HM-2', 'HM-1'));
    assert.ok(statuKartEngeli('HM-2', null));
  });
});

describe('STK-8: mal kabul konum türü', () => {
  test('depo, istasyon, fason ve karantina izinli; üretim çıkışı, hurda, yolda, sevkiyat reddedilir', () => {
    for (const t of ['kabul', 'raf_gozu', 'depo_zemini', 'ara_alan', 'karantina', 'palet', 'istasyon', 'fason'] as const) assert.equal(malKabulKonumuEngeli(t), null, t);
    for (const t of ['uretim_cikisi', 'hurda', 'yolda', 'sevkiyat'] as const) assert.ok(malKabulKonumuEngeli(t), t);
  });
});

describe('STK-9 a: sayım vadesi konumları', () => {
  test('yalnız fason ve yolda vadeye girmez; zemin, karantina, kabul ve raf gözü girer', () => {
    assert.deepEqual([...SAYIM_DISI_KONUMLAR].sort(), ['fason', 'yolda']);
    for (const t of ['raf_gozu', 'depo_zemini', 'karantina', 'kabul'] as const) assert.equal((SAYIM_DISI_KONUMLAR as readonly string[]).includes(t), false, t);
  });
});

test('4825: firma konumu yalnız yolda ve fasondur', () => {
  assert.deepEqual((['fason', 'yolda', 'kabul', 'raf_gozu', 'karantina', 'istasyon'] as const).filter((x) => firmaKonumuMu(x)), ['fason', 'yolda']);
});

describe('fason gidiş düzeltmesinde geri gelen miktar (4844)', () => {
  // Kayıt ve düzeltme adet, taşınan stok miktarıdır; kayıt gidişteki adetten yeni adede düzeltilir.
  const geri = (tasinan: string, onceki: number, yeni: number, birim = '1'): string => {
    const m = (adet: number) => adetMiktari(BigInt(adet) * 1000n, birim);
    return bindenMetin(gidisGeriMiktari({ tasinan: binde(tasinan), oncekiKayit: m(onceki), yeniKayit: m(yeni), duzeltilen: m(onceki - yeni) }));
  };
  test('önce taşınmamış adet düşer; kalan kaydın üstündeki parça döner', () => {
    assert.deepEqual([3, 2, 0].map((yeni) => geri('3', 4, yeni)), ['0', '1', '3']);
    assert.equal(geri('0', 4, 0), '0');
    assert.equal(geri('6', 4, 2, '2.5'), '1', 'taşınan tam adet tutmaz');
  });
  test('tam taşınan gidişte düzeltilen adedin miktarı döner; yuvarlanan birimde de', () => {
    assert.deepEqual([geri('4', 4, 3), geri('10', 4, 3, '2.5'), geri('1', 3, 2, '0.3333')], ['1', '2.5', '0.334']);
    assert.equal(geri('5', 4, 3), '1', 'kayıttan fazlası taşınmışsa da yalnız düzeltilen döner');
  });
  test('birim gidişten sonra büyüdüyse firmada yeni kaydın miktarı kalır', () => {
    assert.equal(geri('10', 4, 3, '3'), '1');
  });
});

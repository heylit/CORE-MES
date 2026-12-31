import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
  ACIK_DEGIL, ADIM_ACIK_DEGIL, FASON_VARSAYILAN_GUN, HATALI_ADET, HATALI_AYRILAMAZ, HATALI_KALITE_BASLAMIS, HATALI_KARAR_VERILMIS, HATALI_ROTASIZ,
  REWORK_BASLAMIS, REWORK_KARARSIZ, araOpNolari, kokOpNolari, kolOpNolari, hataliDurduMu, parcaKalmadiHali, hataliIhlali, hataliPayIletisi, hataliMakinesi, payIstasyonu, hataliKarariIhlali, hataliYolu, kaliteIstasyonuSec, kaliteTipiSec, reworkAdimiIhlali,
  reworkTermini, HATALI_IPTAL_EDILMIS, HATALI_IPTAL_KALITEDEN, HATALI_IPTAL_SURESI_DK, hataliIptalIhlali,
  KISMI_AYRILAMAZ, KISMI_AYRILAN, kismiKararIhlali, kismiKolKaynagi,
} from './kurallar.ts';
import type { BolmeDurumu, HataliIptalDurumu } from './kurallar.ts';

const emir = (adet: number, adimlar: BolmeDurumu['isEmirleri'], islenen = 0): BolmeDurumu => ({
  durum: 'basladi', arsiv: false, adet, isEmirleri: adimlar, ayniSiradanBolunen: 0, bolunenIslenen: islenen,
});
const ucAdim = (ikinci: 'bekliyor' | 'calisiyor' | 'tamam' = 'calisiyor', ucuncu: 'bekliyor' | 'calisiyor' = 'bekliyor') => [
  { sira: 1, opNo: 10, durum: 'tamam' as const, saglamAdet: 10 },
  { sira: 2, opNo: 20, durum: ikinci, saglamAdet: null },
  { sira: 3, opNo: 30, durum: ucuncu, saglamAdet: null },
];

describe('hatalı parça kuralları (1034, 1036 a, 4 a)', () => {
  test('çalışan adımın sayılmamış parçası kola ayrılır; bütünü hatalıysa emre adım girer', () => {
    const d = emir(10, ucAdim(), 3);
    assert.equal(hataliIhlali(d, 2, 1, true), null);
    assert.equal(hataliYolu(d, 2, 1), 'kol');
    assert.equal(hataliIhlali(d, 2, 7, true), null);
    assert.equal(hataliIhlali(d, 2, 8, true), HATALI_ADET);
    const tek = emir(1, [{ sira: 1, opNo: 10, durum: 'calisiyor', saglamAdet: null }]);
    assert.equal(hataliIhlali(tek, 1, 1, true), null);
    assert.equal(hataliYolu(tek, 1, 1), 'kok');
  });

  test('5180 ileriki adımdan ayrılmış partinin parçası da bu adımın elindedir; hatalı ana işin payını aşamaz', () => {
    const ilk = (d: Partial<BolmeDurumu>, carpan = 1): BolmeDurumu => ({ ...emir(3, [{ sira: 1, opNo: 10, durum: 'calisiyor', saglamAdet: null, adetCarpani: carpan }]), kolIcin: 5, ...d });
    assert.equal(hataliIhlali(ilk({}), 1, 3, true), null);
    assert.equal(hataliYolu(ilk({}), 1, 3), 'kol');
    assert.equal(hataliIhlali(ilk({}), 1, 4, true), hataliPayIletisi(3));
    assert.equal(hataliIhlali(ilk({}), 1, 9, true), HATALI_ADET);
    assert.equal(hataliIhlali(ilk({ bolunenIslenen: 5 }), 1, 3, true), null);
    assert.equal(hataliIhlali(ilk({ bolunenIslenen: 6 }), 1, 3, true), HATALI_ADET);
    assert.equal(hataliIhlali(ilk({}, 3), 1, 9, true), null);
    assert.equal(hataliIhlali(ilk({}, 3), 1, 10, true), hataliPayIletisi(9));
    assert.equal(hataliIhlali(ilk({ bolunenIslenen: 1, bolunenKayip: 1 }), 1, 3, true), hataliPayIletisi(2));
    assert.equal(hataliIhlali(ilk({ bolunenIslenen: 4, bolunenKayip: 4 }), 1, 1, true), hataliPayIletisi(0));
    // Parça kolunun parçası kendi adedinden düşer; bütünü ayrılamaz.
    assert.equal(hataliIhlali(ilk({ kolParcasi: true }), 1, 3, true), hataliPayIletisi(2));
  });

  test('reddedilen: sonraki adım başlamış, adım çalışmıyor, adet geçersiz, emir kapalı, rotasız emirde kısmi hata', () => {
    assert.equal(hataliIhlali(emir(10, ucAdim('calisiyor', 'calisiyor')), 2, 1, true), HATALI_AYRILAMAZ);
    assert.equal(hataliIhlali(emir(10, ucAdim('bekliyor')), 2, 1, true), ADIM_ACIK_DEGIL);
    for (const adet of [0, -1, 1.5, 11]) assert.equal(hataliIhlali(emir(10, ucAdim()), 2, adet, true), HATALI_ADET, String(adet));
    assert.equal(hataliIhlali({ ...emir(10, ucAdim()), durum: 'bitti' }, 2, 1, true), ACIK_DEGIL);
    assert.equal(hataliIhlali(emir(10, ucAdim()), 2, 1, false), HATALI_ROTASIZ);
    assert.equal(hataliIhlali(emir(10, ucAdim()), 2, 10, false), null);
  });

  test('op numaraları komşuların arasından, ortadan açılır', () => {
    assert.deepEqual(araOpNolari(20, 30, 2), [25, 26]);
    assert.deepEqual(araOpNolari(30, 40, 3), [35, 36, 37]);
    assert.deepEqual(araOpNolari(20, 23, 2), [21, 22]);
    assert.deepEqual(araOpNolari(0, 10, 2), [5, 6]);
    assert.deepEqual(araOpNolari(30, null, 3), [35, 36, 37]);
    assert.equal(araOpNolari(20, 22, 2), null);
    assert.equal(araOpNolari(0, 1, 2), null);
  });

  test('5085: 10 aralıkta bütün parçası hatalı adım üç kez tekrar edilir; geniş aralıkta yer ortadan açılır', () => {
    assert.deepEqual(kokOpNolari(20, 30), [21, 22, 23]);
    assert.deepEqual(kokOpNolari(23, 30), [24, 25, 26]);
    assert.deepEqual(kokOpNolari(26, 30), [27, 28, 29]);
    assert.equal(kokOpNolari(29, 30), null);
    assert.equal(kokOpNolari(27, 30), null);
    assert.deepEqual(kokOpNolari(100, 200), [150, 151, 152]);
    assert.deepEqual(kokOpNolari(20, null), [25, 26, 27]);
    // Partide öteki dalın ve üst emrin numaraları doludur.
    assert.deepEqual(kokOpNolari(25, 30, [10, 20, 25, 27, 30]), [26, 28, 29]);
    // 5783: sonraki adımın numarası küçükse sondan sonra gibi: montajdan önceki son alt parça, "Rotayı güncelle"nin eklediği adım (10, 40, 20, 30).
    assert.deepEqual(kokOpNolari(1020, 10, [1010, 1020, 10, 20]), [1025, 1026, 1027]);
    assert.deepEqual(kokOpNolari(40, 20, [10, 40, 20, 30]), [45, 46, 47]);
    assert.deepEqual(kokOpNolari(40, 20, [10, 40, 20, 46]), [45, 47, 48]);
    assert.deepEqual(kokOpNolari(25, null, [10, 20, 25, 27, 30], 30), [26, 28, 29], 'katılacağı adımdan önceye sığar');
    assert.deepEqual(kokOpNolari(25, null, [10, 20, 25, 27, 28, 30], 30), [31, 32, 33], 'arası dolu: katılma adımının numarasını almaz');
    assert.deepEqual(kokOpNolari(20, null, [10, 20, 25], null), [26, 27, 28]);
    assert.deepEqual(kokOpNolari(20, 30, [10, 20, 25, 30]), [21, 22, 23]);
    assert.deepEqual(kokOpNolari(20, 30, [10, 20, 30]), [21, 22, 23], 'çakışma yoksa numaralar değişmez');
    assert.deepEqual(kokOpNolari(25, 30, [25, 27, 28, 30]), [26, 27, 28], 'üç boş numara yoksa bugünkü üçlü');
  });

  test('5085: kolun başına giren adımlar yer kalmayınca üstte ve kolda olmayan daha küçük numarayı alır', () => {
    assert.deepEqual(kolOpNolari(10, 20, [10, 20, 30]), [15, 16]);
    assert.deepEqual(kolOpNolari(26, 27, [10, 20, 25, 26, 27, 30]), [22, 23]);
    assert.deepEqual(kolOpNolari(19, 20, [18, 19, 20, 10, 30]), [15, 16]);
    assert.deepEqual(kolOpNolari(16, 20, [15, 16, 20, 18]), [13, 14]);
    // 10 numaralı adım üstte: rework 16'da kalır, orada bütün parça yeniden ayrılırsa 17-19 boştur.
    assert.deepEqual(kolOpNolari(0, 20, [10, 20, 30]), [15, 16]);
    assert.notEqual(kokOpNolari(16, 20), null);
    // Üç numara bırakan çift yoksa en yakın çift.
    assert.deepEqual(kolOpNolari(3, 5, [1, 5]), [3, 4]);
    assert.equal(kolOpNolari(0, 2, [2]), null);
  });

  test('kalite adımının tipi ve istasyonu', () => {
    const tipler = [
      { kod: 'BM', grup: 'KAL', aktif: true, varsayilanIstasyonId: null }, { kod: 'GM', grup: 'KAL', aktif: true, varsayilanIstasyonId: 7 },
      { kod: 'TOR', grup: 'TAL', aktif: true, varsayilanIstasyonId: null },
    ];
    assert.equal(kaliteTipiSec(tipler)?.kod, 'GM');
    assert.equal(kaliteTipiSec(tipler.map((t) => (t.kod === 'GM' ? { ...t, aktif: false } : t)))?.kod, 'BM');
    assert.equal(kaliteTipiSec(tipler.filter((t) => t.grup !== 'KAL')), null);
    const istasyonlar = [{ id: 5, tip: 'kalite', aktif: true }, { id: 7, tip: 'kalite', aktif: true }, { id: 9, tip: 'uretim', aktif: true }];
    assert.equal(kaliteIstasyonuSec({ varsayilanIstasyonId: 7 }, istasyonlar), 7);
    assert.equal(kaliteIstasyonuSec({ varsayilanIstasyonId: 9 }, istasyonlar), 5);
    assert.equal(kaliteIstasyonuSec({ varsayilanIstasyonId: null }, istasyonlar.filter((i) => i.tip !== 'kalite')), null, '4694: hatanın çıktığı istasyona düşmez');
  });

  test('karar bir kez, bekleyen kalite adımına yazılır; rework adımı yalnız rework kararından sonra', () => {
    const acik = { durum: 'planli' as const, arsiv: false };
    assert.equal(hataliKarariIhlali({ karar: null }, { durum: 'bekliyor' }, acik), null);
    assert.equal(hataliKarariIhlali({ karar: 'hurda' }, { durum: 'bekliyor' }, acik), HATALI_KARAR_VERILMIS);
    assert.equal(hataliKarariIhlali({ karar: null }, { durum: 'calisiyor' }, acik), HATALI_KALITE_BASLAMIS);
    assert.equal(hataliKarariIhlali({ karar: null }, null, acik), HATALI_KALITE_BASLAMIS);
    assert.equal(hataliKarariIhlali({ karar: null }, { durum: 'bekliyor' }, { durum: 'iptal', arsiv: false }), ACIK_DEGIL);
    assert.equal(reworkAdimiIhlali({ karar: 'rework' }, { durum: 'bekliyor' }), null);
    assert.equal(reworkAdimiIhlali({ karar: null }, { durum: 'bekliyor' }), REWORK_KARARSIZ);
    assert.equal(reworkAdimiIhlali({ karar: 'hurda' }, null), REWORK_KARARSIZ);
    assert.equal(reworkAdimiIhlali({ karar: 'rework' }, { durum: 'calisiyor' }), REWORK_BASLAMIS);
  });

  test('7 a: fason rework termini girilmezse 7 gün; girilen ve iç kaynak değişmez', () => {
    assert.equal(reworkTermini({ kaynak: { tur: 'fason' as const }, terminGun: null }).terminGun, FASON_VARSAYILAN_GUN);
    assert.equal(reworkTermini({ kaynak: { tur: 'fason' as const }, terminGun: 3 }).terminGun, 3);
    assert.equal(reworkTermini({ kaynak: { tur: 'makine' as const }, terminGun: null }).terminGun, null);
    assert.equal(reworkTermini({ kaynak: null, terminGun: null }).terminGun, null);
  });

  test('1045 b: emir yalnız kendi kalite adımı hurda ya da redle sağlamsız kapandıysa durur', () => {
    const adimlar = [
      { id: 1, sira: 1, opNo: 10, durum: 'tamam', saglamAdet: 0 }, { id: 2, sira: 2, opNo: 20, durum: 'tamam', saglamAdet: 0 }, { id: 3, sira: 3, opNo: 30, durum: 'bekliyor', saglamAdet: null },
    ];
    const kayit = (karar: string | null, hedefEmirId = 7) => ({ uretimEmriId: 7, hedefEmirId, isEmriId: 1, kaliteIsEmriId: 2, karar });
    assert.equal(hataliDurduMu(adimlar, [kayit('red')], []), true);
    assert.equal(hataliDurduMu(adimlar, [kayit('hurda')], [], 3), true);
    assert.equal(hataliDurduMu(adimlar, [kayit('hurda')], [], 1), false);
    assert.equal(hataliDurduMu(adimlar, [kayit('rework')], []), false);
    assert.equal(hataliDurduMu(adimlar, [kayit(null)], []), false);
    assert.equal(hataliDurduMu(adimlar, [kayit('red', 8)], []), false, 'kolda karar ana emri durdurmaz');
    assert.equal(hataliDurduMu([...adimlar.slice(0, 2), { id: 3, sira: 3, opNo: 30, durum: 'calisiyor', saglamAdet: null }], [kayit('red')], []), false);
    assert.equal(hataliDurduMu([{ ...adimlar[0]!, saglamAdet: 6 }, ...adimlar.slice(1)], [kayit('hurda')], []), false, 'hatalı adımda sonradan sağlam sayıldı');
  });

  test('5015: koldan parça gelecek adım ve ondan öncekiler durmaz; geçilmiş adımda katılmış kol durmayı kaldırmaz', () => {
    const adimlar = [
      { id: 2, sira: 2, opNo: 25, durum: 'tamam', saglamAdet: 0 }, { id: 3, sira: 3, opNo: 30, durum: 'bekliyor', saglamAdet: null }, { id: 4, sira: 4, opNo: 40, durum: 'bekliyor', saglamAdet: null },
    ];
    const kayit = [{ uretimEmriId: 7, hedefEmirId: 7, isEmriId: 1, kaliteIsEmriId: 2, karar: 'hurda' }];
    assert.equal(hataliDurduMu(adimlar, kayit, [30]), false);
    assert.equal(hataliDurduMu(adimlar, kayit, [40], 3), false, 'OP 40\'ta katılacak kol, OP 30 başlamazsa yolda kalırdı');
    assert.equal(hataliDurduMu(adimlar, kayit, [20, 25]), true);
  });

  test('5015: 0 sağlamla geçilen adım durma zincirini koparmaz; ona sağlam kol katıldıysa koparır', () => {
    const adimlar = [
      { id: 2, sira: 2, opNo: 25, durum: 'tamam', saglamAdet: 0 }, { id: 3, sira: 3, opNo: 30, durum: 'tamam', saglamAdet: 0 }, { id: 4, sira: 4, opNo: 40, durum: 'bekliyor', saglamAdet: null },
    ];
    const kayit = [{ uretimEmriId: 7, hedefEmirId: 7, isEmriId: 1, kaliteIsEmriId: 2, karar: 'hurda' }];
    assert.equal(hataliDurduMu(adimlar, kayit, []), true);
    assert.equal(hataliDurduMu(adimlar, kayit, [40]), false);
    assert.equal(hataliDurduMu(adimlar, kayit, [30]), false);
    assert.equal(hataliDurduMu([adimlar[0]!, { ...adimlar[1]!, saglamAdet: 1 }, adimlar[2]!], kayit, []), false);
  });

  test('5015: kol başka dalda katılacaksa ölü daldaki adım durur; katıldığı adımın öncülleri durmaz', () => {
    const oncul = (...idler: number[]) => idler.map((id) => ({ id }));
    const adimlar = [
      { id: 1, sira: 1, opNo: 10, durum: 'tamam', saglamAdet: 0, onculler: oncul() }, { id: 2, sira: 2, opNo: 20, durum: 'bekliyor', saglamAdet: null, onculler: oncul(1) },
      { id: 3, sira: 3, opNo: 30, durum: 'bekliyor', saglamAdet: null, onculler: oncul() }, { id: 4, sira: 4, opNo: 40, durum: 'bekliyor', saglamAdet: null, onculler: oncul(2, 3) },
    ];
    const kayit = [{ uretimEmriId: 7, hedefEmirId: 7, isEmriId: 1, kaliteIsEmriId: 1, karar: 'hurda' }];
    assert.equal(hataliDurduMu(adimlar, kayit, [30], 2), true);
    assert.equal(hataliDurduMu(adimlar, kayit, [40], 2), false);
  });

  test('5312: parça hiç kalmadıysa hepsi, yalnız bir dalda kalmadıysa dal; durmayan emirde null', () => {
    const oncul = (...idler: number[]) => idler.map((id) => ({ id }));
    type A = Parameters<typeof parcaKalmadiHali>[0][number];
    const a = (id: number, durum: string, onculler: { id: number }[]): A => ({ id, sira: id, opNo: id * 10, durum, saglamAdet: durum === 'tamam' ? 0 : null, onculler });
    const kayit = [{ uretimEmriId: 7, hedefEmirId: 7, isEmriId: 1, kaliteIsEmriId: 1, karar: 'hurda' }];
    // OP 10 ile 20 A dalı, OP 30 B dalı, OP 40 birleşme, OP 50 onun ardı.
    const dalli = (b: string): A[] => [a(1, 'tamam', oncul()), a(2, 'bekliyor', oncul(1)), { ...a(3, b, oncul()), saglamAdet: b === 'tamam' ? 4 : null }, a(4, 'bekliyor', oncul(2, 3)), a(5, 'bekliyor', oncul(4))];
    assert.equal(parcaKalmadiHali(dalli('bekliyor'), kayit, []), 'dal', 'B dalı başlamadı');
    assert.equal(parcaKalmadiHali(dalli('calisiyor'), kayit, []), 'dal', 'B dalı çalışıyor');
    assert.equal(parcaKalmadiHali(dalli('tamam'), kayit, []), 'hepsi', 'birleşme ve ardı A dalını bekler');
    assert.equal(parcaKalmadiHali(dalli('tamam'), kayit, [30]), 'hepsi', 'kol B dalına katılmış');
    assert.equal(parcaKalmadiHali(dalli('tamam'), kayit, [40]), null, 'birleşmeye koldan parça gelecek');
    assert.equal(parcaKalmadiHali(dalli('tamam'), kayit, [50]), null, 'kol daha ileride katılacak');
    assert.equal(parcaKalmadiHali(dalli('tamam'), [], []), null);
    assert.equal(parcaKalmadiHali(dalli('bekliyor'), [], [], [1]), 'dal', 'parçasız geçilen adım da keser');
    // Düz rota: öncül listesi yok, sıra bağlar.
    const duz = [{ id: 1, sira: 1, opNo: 10, durum: 'tamam', saglamAdet: 0 }, { id: 2, sira: 2, opNo: 20, durum: 'bekliyor', saglamAdet: null }, { id: 3, sira: 3, opNo: 30, durum: 'bekliyor', saglamAdet: null }];
    assert.equal(parcaKalmadiHali(duz, kayit, []), 'hepsi');
    // Duran adımdan başka dalda, öncülü duran ikinci bir adım da kesiktir; ama koldan beslenen bekleyen adım emri açık tutar.
    assert.equal(parcaKalmadiHali([...dalli('tamam'), a(6, 'bekliyor', oncul(3))], kayit, [60]), 'dal');
  });

  test('4019 hataliMakinesi: pay verilirse payın makinesi, yoksa adımın ataması; kişi payında kişinin açık makinesi, başkasınınki değil', () => {
    const paylar = [{ no: 1, adet: 5, makineId: 11, kisiId: null }, { no: 2, adet: 5, makineId: null, kisiId: 7 }];
    const acik = [{ makineId: 21, kisiId: 7 }, { makineId: 22, kisiId: 8 }];
    const g = { paylar, atanan: 30, acik, kisiId: 7 };
    assert.equal(hataliMakinesi({ ...g, payNo: 1 }), 11);
    assert.equal(hataliMakinesi({ ...g, payNo: null }), 30);
    assert.equal(hataliMakinesi({ ...g, payNo: 2 }), 21, 'kişi payı: kişinin açık makinesi');
    assert.equal(hataliMakinesi({ ...g, payNo: 2, acik: [{ makineId: 22, kisiId: 8 }] }), null, 'kişinin makinesi yoksa başkasınınki yazılmaz');
    assert.equal(hataliMakinesi({ ...g, payNo: null, atanan: null, acik: [{ makineId: 22, kisiId: 8 }], paylar: [] }), 22, 'paysız adımda tek açık makine');
    assert.equal(hataliMakinesi({ ...g, payNo: 9 }), 30, 'adımda olmayan pay: adımın ataması');
    assert.equal(hataliMakinesi({ ...g, payNo: 1, paylar: [] }), 30, 'bölünmemiş adımda pay numarası: adımın ataması');
  });

  test('4027 payIstasyonu: komutun makineleri payın makinesiyse ve tek istasyondaysa o istasyon; pay dışı, karışık ya da paysızda null', () => {
    const paylar = [{ no: 1, adet: 5, makineId: 11, kisiId: null }, { no: 2, adet: 5, makineId: 12, kisiId: null }, { no: 3, adet: 5, makineId: null, kisiId: 7 }];
    const ist = new Map<number, number | null>([[11, 100], [12, 200], [13, 200], [14, null]]);
    assert.equal(payIstasyonu(paylar, [12], ist), 200);
    assert.equal(payIstasyonu(paylar, [11, 12], ist), null, 'iki istasyon');
    assert.equal(payIstasyonu(paylar, [12, 13], ist), null, 'pay dışı makine karışınca');
    assert.equal(payIstasyonu(paylar, [], ist), null);
    assert.equal(payIstasyonu([], [12], ist), null, 'bölünmemiş adım');
    assert.equal(payIstasyonu([{ no: 1, adet: 5, makineId: 14, kisiId: null }], [14], ist), null, 'istasyonsuz makine');
  });
});

describe('4637 D6: hatalı kaydı iptali (Hatalı −1)', () => {
  const an = '2026-12-20T10:15:00.000Z';
  const durum = (ek: Partial<HataliIptalDurumu> = {}, kayit: Partial<HataliIptalDurumu['kayit']> = {}): HataliIptalDurumu => ({
    kayit: { id: 5, kisiId: 7, zaman: '2026-12-20T10:00:00.000Z', karar: null, iptalZamani: null, uretimEmriId: 1, hedefEmirId: 2, ...kayit },
    kisiId: 7, sonKayitId: 5, ust: { durum: 'basladi', arsiv: false, ustEmirId: null }, hataliAdimDurumu: 'calisiyor',
    kol: { durum: 'planli', arsiv: false, ustEmirId: 1 }, kolAdimlari: [{ durum: 'bekliyor' }, { durum: 'bekliyor' }], koldaIz: false, an, ...ek,
  });
  test('kol yolunda, kararsız, kişinin son kaydı, 15 dk içinde ve kolda iz yoksa iptal edilir', () => {
    assert.equal(hataliIptalIhlali(durum()), null);
    assert.equal(HATALI_IPTAL_SURESI_DK, 15);
    const kolda = { durum: 'basladi', arsiv: false, ustEmirId: 9 } as const;
    assert.equal(hataliIptalIhlali(durum({ ust: kolda, kol: { durum: 'planli', arsiv: false, ustEmirId: 9 } })), null, 'kolun kardeşi (4735)');
    assert.equal(hataliIptalIhlali(durum({ kol: { durum: 'planli', arsiv: false, ustEmirId: null } })), HATALI_IPTAL_KALITEDEN, 'üstsüz emir kardeş sayılmaz');
  });
  test('başka her durumda kaliteden düzeltilir; iptalli kayıt ayrı iletiyle', () => {
    const kapali: [string, HataliIptalDurumu][] = [
      ['15 dk geçti', durum({ an: '2026-12-20T10:15:00.001Z' })],
      ['karar verilmiş', durum({}, { karar: 'hurda' })],
      ['başka kişi', durum({ kisiId: 8 })],
      ['son kayıt değil', durum({ sonKayitId: 6 })],
      ['emir yolu', durum({ kol: null }, { hedefEmirId: 1 })],
      ['kol başka emrin', durum({ kol: { durum: 'planli', arsiv: false, ustEmirId: 9 } })],
      ['üst bitti', durum({ ust: { durum: 'bitti', arsiv: false, ustEmirId: null } })],
      ['üst arşivde', durum({ ust: { durum: 'basladi', arsiv: true, ustEmirId: null } })],
      ['hatalı adım bitti', durum({ hataliAdimDurumu: 'tamam' })],
      ['kol başladı', durum({ kol: { durum: 'basladi', arsiv: false, ustEmirId: 1 } })],
      ['kol adımı çalışıyor', durum({ kolAdimlari: [{ durum: 'calisiyor' }] })],
      ['kolda iz', durum({ koldaIz: true })],
    ];
    for (const [ad, d] of kapali) assert.equal(hataliIptalIhlali(d), HATALI_IPTAL_KALITEDEN, ad);
    assert.equal(hataliIptalIhlali(durum({}, { iptalZamani: an })), HATALI_IPTAL_EDILMIS);
    assert.equal(hataliIptalIhlali(durum({}, { ilkAdet: 5 })), HATALI_IPTAL_KALITEDEN, 'bir kısmına karar verilmiş kayıt (4877)');
    assert.equal(hataliKarariIhlali({ karar: null, iptalZamani: an }, { durum: 'bekliyor' }, { durum: 'planli', arsiv: false }), HATALI_IPTAL_EDILMIS);
  });

  test('4877: kısmi karar, kayıttan sonra adımı başlamış ya da adedi değişmiş parçada verilmez', () => {
    const hedef = (adet: number) => ({ adet, durum: 'basladi' as const, arsiv: false, kaynakRotaRevizyonId: 1 });
    const adimlar = (sonraki: 'bekliyor' | 'calisiyor') => [{ id: 1, sira: 1, durum: 'tamam' as const }, { id: 2, sira: 2, durum: sonraki }];
    const kolAdimlari = (kalite: 'bekliyor' | 'calisiyor') => [{ id: 7, sira: 1, durum: kalite }, { id: 8, sira: 2, durum: 'bekliyor' as const }];
    const kayit = { adet: 5, isEmriId: 1 };
    assert.equal(kismiKararIhlali(kayit, hedef(5), adimlar('bekliyor'), 2, false), null);
    assert.equal(kismiKararIhlali(kayit, hedef(8), adimlar('bekliyor'), 2, false), null, 'emrin adedi kayıttan büyük olabilir');
    assert.equal(kismiKararIhlali(kayit, hedef(5), adimlar('calisiyor'), 2, false), KISMI_AYRILAMAZ);
    assert.equal(kismiKararIhlali(kayit, hedef(4), adimlar('bekliyor'), 2, false), KISMI_AYRILAMAZ);
    assert.equal(kismiKararIhlali(kayit, hedef(5), kolAdimlari('bekliyor'), 2, true), null);
    assert.equal(kismiKararIhlali(kayit, hedef(5), kolAdimlari('calisiyor'), 2, true), KISMI_AYRILAMAZ);
    assert.equal(kismiKararIhlali(kayit, hedef(6), kolAdimlari('bekliyor'), 2, true), KISMI_AYRILAMAZ, 'kolun adedi kaydınkidir');
    assert.equal(kismiKararIhlali({ ...kayit, bolunenKayitId: 9 }, hedef(5), kolAdimlari('bekliyor'), 2, true), KISMI_AYRILAN, 'kurulun geri çevirdiği ayrılmış parça');
  });
});

// 5181: 1 (OP 10), 2 kalite, 3 rework, 4 tekrar; 5 kalite, 6 rework tekrar adımının; 7 öteki dal; 8 sıradaki; 9 birleşme.
test('kismiKolKaynagi: çıkan adıma bağlı adım kendi kaydının hatalı adımına bağlanır; zincir izlenir, bağ yinelenmez', () => {
  const o = (id: number, tur = 'bekleyen', devirAdedi: number | null = null) => ({ id, tur, devirAdedi });
  const a = (id: number, onculler: ReturnType<typeof o>[] | null, yaziliCarpan = 1) => ({ id, sira: id, onculler, yaziliCarpan });
  const adimlar = [a(1, [], 2), a(2, []), a(3, [o(2)]), a(4, [o(3)]), a(5, []), a(6, [o(5)]), a(7, [], 3), a(8, [o(6, 'akisli', 5)], 2), a(9, [o(8), o(4), o(1), o(7)])];
  const bag = (cikan: [number, number | null][]) => kismiKolKaynagi(adimlar, new Map(cikan)).map((i) => [i.id, i.sira, i.onculler?.map((x) => x.id)]);
  assert.deepEqual(bag([[2, 1], [3, 1], [4, 1], [5, 4], [6, 4]]), [[1, 1, []], [7, 2, []], [8, 3, [1]], [9, 4, [8, 1, 7]]]);
  const sekiz = kismiKolKaynagi(adimlar, new Map([[2, 1], [3, 1], [4, 1], [5, 4], [6, 4]])).find((i) => i.id === 8)!;
  assert.deepEqual([sekiz.onculler, sekiz.yaziliCarpan], [[o(1, 'akisli', 5)], 2], 'bağın türü, devri ve adımın çarpanı kalır');
  assert.deepEqual(bag([[2, null], [3, null]]).slice(0, 2), [[1, 1, []], [4, 2, []]], 'karşılığı olmayan bağ düşer');
  // Kendine ya da birbirine dönen kayıt sunucuyu durdurmaz.
  assert.deepEqual(bag([[6, 6]]).find((x) => x[0] === 8), [8, 7, []]);
  assert.deepEqual(bag([[5, 6], [6, 5]]).find((x) => x[0] === 8), [8, 6, []]);
  assert.deepEqual(kismiKolKaynagi([{ id: 1, sira: 1, onculler: null }, { id: 3, sira: 3, onculler: null }], new Map([[2, 1]]), 4).map((i) => [i.sira, i.onculler]), [[4, null], [5, null]]);
});

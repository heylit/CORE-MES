import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { dalBasiAdedi } from './is-emri-servis.ts';
import { DAL_KOLU_AYRILAMAZ, acilanParcaKolu, adetOnculleri, adimAdetleri, ardiliBasladi, ayriIlerleyenAdet, katilanKollar, eldekiAdet, fasonBeklemesi, gkkFasonu, hataliDurduMu, kartSiniri, kolAdimlari, kolOtekiDalIhlali, malzemeIhtiyaci } from './kurallar.ts';
import type { BolmeDurumu } from './kurallar.ts';

// Dallı rota (1248 a): A dalı OP10 -> OP20, B dalı OP30 (dal başı), OP40 ikisini birleştirir. Sıradaki önceki adım başka dalın adımı
// olabildiği için adet, bekleme ve sınır hesapları öncülü listeden okur (kart 1402, B-1..B-3). Listesi olmayan eski emir sıra ile kalır.
const dal = (id: number, sira: number, onculler: number[] | null, ek: Record<string, unknown> = {}) => ({ id, sira, opNo: sira * 10, onculler: onculler?.map((o) => ({ id: o })) ?? null, ...ek });

describe('1402 B-1: malzemeIhtiyaci fire çarpanı öncül zinciriyle', () => {
  const bilesen = [{ isEmriId: 3, malzemeNo: 7, miktar: 1, fireYuzde: 0 }, { isEmriId: 1, malzemeNo: 8, miktar: 1, fireYuzde: 0 }];

  test('A dalının firesi B dalının ihtiyacını büyütmez; A dalı kendi ve ardıllarının firesini taşır', () => {
    const ie = [
      { ...dal(1, 1, []), firePayiYuzde: 0 }, { ...dal(2, 2, [1]), firePayiYuzde: 50 },
      { ...dal(3, 3, []), firePayiYuzde: 0 }, { ...dal(4, 4, [2, 3]), firePayiYuzde: 0 },
    ];
    const m = malzemeIhtiyaci(10, ie, bilesen);
    // Eski hesap B dalına (OP30) A'nın OP20 firesini de katıyordu: 20.
    assert.deepEqual(m.map((x) => [x.opNo, x.brut]), [[10, 20], [30, 10]]);
  });

  test('birleşme adımının firesi iki dala da geçer', () => {
    const ie = [{ ...dal(1, 1, []), firePayiYuzde: 0 }, { ...dal(3, 2, []), firePayiYuzde: 0 }, { ...dal(4, 3, [1, 3]), firePayiYuzde: 50 }];
    assert.deepEqual(malzemeIhtiyaci(10, ie, bilesen).map((x) => x.brut), [20, 20]);
  });

  test('dal çarpanı malzemeyi çarpmaz (1333 a, 1407 a): bileşen miktarı mamul başınadır', () => {
    const ie = [{ ...dal(3, 1, [], { adetCarpani: 2 }), firePayiYuzde: 0 }, { ...dal(4, 2, [3]), firePayiYuzde: 0 }];
    assert.deepEqual(malzemeIhtiyaci(10, ie, bilesen).map((x) => x.brut), [10]);
  });

  test('listesi olmayan eski emirde sonraki bütün adımların firesi (değişmedi)', () => {
    const ie = [{ ...dal(1, 1, null), firePayiYuzde: 0 }, { ...dal(2, 2, null), firePayiYuzde: 50 }, { ...dal(3, 3, null), firePayiYuzde: 0 }];
    assert.deepEqual(malzemeIhtiyaci(10, ie, bilesen).map((x) => [x.opNo, x.brut]), [[10, 20], [30, 10]]);
  });

  test('dallı emrin kolu yalnız bölünen daldan kopyalar; paralel dalın adımı alt partinin adedini de taşır', () => {
    const ie = [
      { ...dal(1, 1, []), firePayiYuzde: 0 }, { ...dal(3, 2, []), firePayiYuzde: 0 }, { ...dal(2, 3, [1]), firePayiYuzde: 0 }, { ...dal(4, 4, [2, 3]), firePayiYuzde: 0 },
    ];
    // OP10 (A) adımından 4 adet kola bölünmüş, OP40'ta birleşir: kol OP10 ve OP20'yi yapar; OP30 (B) ana partide 10 adet için yapılır.
    const m = malzemeIhtiyaci(6, ie, bilesen, [{ bolunmeSira: 1, adet: 4, birlesmeSira: 4 }]);
    assert.deepEqual(m.map((x) => [x.opNo, x.brut]), [[10, 6], [20, 10]]);
  });
});

describe('1402 B-1: dal başına giren adet çarpanla (1257 a)', () => {
  test('dalBasiAdedi', () => {
    assert.equal(dalBasiAdedi(10, { adetCarpani: 2 }), 20);
    assert.equal(dalBasiAdedi(10, { adetCarpani: null }), 10);
  });
});

describe('1402 B-2: fasonBeklemesi öncül zinciriyle', () => {
  const ie = (bitti: boolean) => [
    { ...dal(1, 1, []), fasonFirmaId: null, terminGun: null, durum: bitti ? 'tamam' : 'bekliyor' },
    { ...dal(2, 2, [1]), fasonFirmaId: 5, terminGun: 7, durum: 'bekliyor' },
    { ...dal(3, 3, [1]), fasonFirmaId: null, terminGun: null, durum: 'bekliyor' },
    { ...dal(4, 4, [2, 3]), fasonFirmaId: null, terminGun: null, durum: 'bekliyor' },
  ];

  test('paralel dal fasonu beklemez, birleşme adımı fasonu bekler (rapordaki senaryo)', () => {
    assert.equal(fasonBeklemesi(ie(true), 3), 0, 'eski hesap 7 veriyordu');
    assert.equal(fasonBeklemesi(ie(true), 4), 7, 'eski hesap 0 veriyordu');
  });

  test('zincirdeki ardışık fasonlar toplanır, iki dalda en uzunu', () => {
    const a = [
      { ...dal(1, 1, []), fasonFirmaId: 5, terminGun: 3, durum: 'bekliyor' },
      { ...dal(2, 2, [1]), fasonFirmaId: 6, terminGun: 4, durum: 'bekliyor' },
      { ...dal(3, 3, []), fasonFirmaId: 7, terminGun: 6, durum: 'bekliyor' },
      { ...dal(4, 4, [2, 3]), fasonFirmaId: null, terminGun: null, durum: 'bekliyor' },
    ];
    assert.equal(fasonBeklemesi(a, 4), 7);
  });

  test('eski emirde sıra ile (değişmedi)', () => {
    const a = [
      { ...dal(1, 1, null), fasonFirmaId: null, terminGun: null, durum: 'tamam' },
      { ...dal(2, 2, null), fasonFirmaId: 5, terminGun: 7, durum: 'bekliyor' },
      { ...dal(3, 3, null), fasonFirmaId: null, terminGun: null, durum: 'bekliyor' },
      { ...dal(4, 4, null), fasonFirmaId: null, terminGun: null, durum: 'bekliyor' },
    ];
    assert.equal(fasonBeklemesi(a, 3), 7);
    assert.equal(fasonBeklemesi(a, 4), 0);
  });
});

describe('1402 B-3: sıra varsayan hesaplar öncül listesiyle', () => {
  test('adetOnculleri: listeli adımda liste, eski adımda sırası bir küçük olan', () => {
    const a = [dal(1, 1, []), dal(3, 2, []), dal(4, 3, [1, 3])];
    assert.deepEqual(adetOnculleri(a, a[1]!), []);
    assert.deepEqual(adetOnculleri(a, a[2]!).map((x) => x.id), [1, 3]);
    assert.deepEqual(adetOnculleri([dal(1, 1, null), dal(2, 2, null)], dal(2, 2, null)).map((x) => x.id), [1]);
  });

  test('eldekiAdet: birleşmede en az gelen dal, çarpan mamule çevrilir', () => {
    const d: BolmeDurumu = {
      durum: 'basladi', arsiv: false, adet: 10, ayniSiradanBolunen: 0,
      isEmirleri: [
        { ...dal(1, 1, []), durum: 'tamam', saglamAdet: 8 },
        { ...dal(3, 2, [], { adetCarpani: 2 }), durum: 'tamam', saglamAdet: 20 },
        { ...dal(4, 3, [1, 3]), durum: 'bekliyor', saglamAdet: null },
      ],
    };
    // Eski hesap sırası bir küçük olan B dalını (20 parça) görüp 10 veriyordu.
    assert.equal(eldekiAdet(d, 3), 8);
    assert.equal(eldekiAdet(d, 2), 10, 'dal başı: emir adedi');
  });

  test('kartSiniri: dal başında sınır yok, birleşmede en az gelen', () => {
    const a = [dal(1, 1, []), dal(3, 2, [], { adetCarpani: 2 }), dal(4, 3, [1, 3])];
    const saglam = (id: number): number => (id === 1 ? 9 : 14);
    assert.equal(kartSiniri(a, 3, [], { malzemeNo: null, verilen: 0 }, saglam), null, 'eski hesap OP10 sağlamını sınır alıyordu');
    assert.equal(kartSiniri(a, 4, [], { malzemeNo: null, verilen: 0 }, saglam), 7);
  });

  test('hataliDurduMu: sağlamsız kalite adımı yalnız kendi ardılını durdurur', () => {
    const a = [
      { ...dal(1, 1, []), durum: 'tamam', saglamAdet: 0 },
      { ...dal(3, 2, []), durum: 'bekliyor', saglamAdet: null },
      { ...dal(2, 3, [1]), durum: 'bekliyor', saglamAdet: null },
    ];
    const kayit = [{ uretimEmriId: 1, hedefEmirId: 1, isEmriId: 9, kaliteIsEmriId: 1, karar: 'hurda' }];
    assert.equal(hataliDurduMu(a, kayit, [], 3), false, 'paralel dal durmaz; eski hesap durduruyordu');
    assert.equal(hataliDurduMu(a, kayit, [], 2), true);
  });

  test('gkkFasonu: GKK öncülü fasonsa, arada paralel dal adımı olsa da', () => {
    const a = [
      { ...dal(1, 1, []), operasyonTipiId: 1, fasonFirmaId: 5 },
      { ...dal(3, 2, []), operasyonTipiId: 1, fasonFirmaId: null },
      { ...dal(2, 3, [1]), operasyonTipiId: 9, fasonFirmaId: null },
    ];
    assert.equal(gkkFasonu(a, a[2]!, 9)?.id, 1, 'eski hesap paralel dal adımını görüp null veriyordu');
    assert.equal(gkkFasonu(a, a[1]!, 9), null);
  });

  test('kolAdimlari: dallı emirde yalnız bölünen adımdan zincirle ulaşılanlar; eski emirde sıra aralığı', () => {
    const a = [dal(1, 1, []), dal(3, 2, []), dal(2, 3, [1]), dal(4, 4, [2, 3])];
    assert.deepEqual(kolAdimlari(a, 1, 4).map((x) => x.id), [1, 2]);
    assert.deepEqual(kolAdimlari(a, 1, null).map((x) => x.id), [1, 3, 2, 4], 'birleşmesiz bölme değişmedi');
    const eski = [dal(1, 1, null), dal(2, 2, null), dal(3, 3, null)];
    assert.deepEqual(kolAdimlari(eski, 1, 3).map((x) => x.id), [1, 2]);
  });

  test('5537 kolAdimlari: hepsi hatalı ayrılan adımın tekrar zinciri onun yerini tutar, öteki dalın adımı tutmaz', () => {
    // 1 hatalı, 5 ve 6 tekrarı; 3 öteki dal; 4 birleşme.
    const a = [dal(1, 1, []), dal(5, 2, []), dal(6, 3, [5]), dal(3, 4, []), dal(4, 5, [3, 6])];
    assert.deepEqual(kolAdimlari(a, 1, 5).map((x) => x.id), [1, 5, 6]);
    assert.deepEqual(kolAdimlari(a, 4, 5).map((x) => x.id), [3]);
    // Tekrarın parçaları da hepsi hatalı ayrılırsa zincir uzar.
    const iki = [dal(1, 1, []), dal(5, 2, []), dal(7, 3, []), dal(4, 4, [7])];
    assert.deepEqual(kolAdimlari(iki, 1, 4).map((x) => x.id), [1, 5, 7]);
    // Öncülü olan adım, önünde ardılsız adım dursa da onun yerini tutmaz.
    assert.deepEqual(kolAdimlari([dal(3, 1, []), dal(1, 2, []), dal(4, 3, [3]), dal(5, 4, [4])], 2, 4).map((x) => x.id), [1]);
  });
});

describe('5164: dalın içinden ayrılan kol parça sayar', () => {
  // A: 10 -> 20, B: 30, 50 birleştirir, 60 son.
  const rota = (carpan = 1) => [dal(1, 1, []), dal(2, 2, [1]), dal(3, 3, [], { adetCarpani: carpan }), dal(5, 4, [2, 3]), dal(6, 5, [5])]
    .map((a, n) => ({ ...a, opNo: [10, 20, 30, 50, 60][n]!, adetCarpani: (a as { adetCarpani?: number }).adetCarpani ?? null, onculler: a.onculler ?? null }));
  const is = { id: 9, parcaEmirId: null, parcaCarpani: null };
  const kol = (adimSira: number, birlesmeOpNo: number | null, hatali = false, carpan = 1, r = rota(carpan)) => acilanParcaKolu(is, r, { adimSira, birlesmeOpNo, hatali });

  test('dalda kalan kol parça, birleşme adımını da yapan ya da daldan sonra ayrılan kol mamul sayar', () => {
    assert.deepEqual(kol(1, 50), { emirId: 9, carpan: 1 });
    assert.deepEqual(kol(1, 20, true), { emirId: 9, carpan: 1 }, 'hatalı parça dalın içinde katılır');
    assert.deepEqual(kol(3, 50, false, 3), { emirId: 9, carpan: 3 });
    assert.equal(kol(1, 60), null, 'birleşme adımını kol yapar');
    assert.equal(kol(4, 60), null, 'birleşmeden sonra');
    assert.equal(kol(1, null), null);
    assert.deepEqual(acilanParcaKolu({ id: 4, parcaEmirId: 9, parcaCarpani: 1 }, rota(), { adimSira: 1, birlesmeOpNo: null, hatali: true }), { emirId: 9, carpan: 1 }, 'kolun kolu aynı emrin parçasıdır');
  });

  test('düz rota, listesiz eski iş, çatalın başı ve hatalı parçanın adımları dal sayılmaz', () => {
    const satir = (id: number, sira: number, onculler: number[] | null) => ({ ...dal(id, sira, onculler), adetCarpani: null, onculler: onculler === null ? null : onculler.map((o) => ({ id: o })) });
    const dene = (r: ReturnType<typeof satir>[], adimSira: number, op: number) => acilanParcaKolu(is, r, { adimSira, birlesmeOpNo: op, hatali: false });
    assert.equal(dene([satir(1, 1, []), satir(2, 2, [1]), satir(3, 3, [2])], 1, 30), null);
    assert.equal(dene([satir(1, 1, null), satir(2, 2, null), satir(3, 3, null)], 1, 30), null);
    assert.equal(dene([satir(1, 1, []), satir(2, 2, [1]), satir(3, 3, [1]), satir(4, 4, [2, 3])], 1, 40), null, 'kol iki dalı da taşır');
    // 1 hatalı adım; 2, 3, 4 kalite, rework ve tekrarı: 1 artık kimseye parça vermez.
    assert.equal(dene([satir(1, 1, []), satir(2, 2, []), satir(3, 3, [2]), satir(4, 4, [3]), satir(5, 5, [4]), satir(6, 6, [5])], 5, 60), null);
  });

  test('açık kolda yalnız kendi dalının hedefi düşer; gelince birleşme tamamlanır, öteki dalın kaybına eklenmez', () => {
    const adimlar = rota().map((a) => ({ ...a, durum: 'bekliyor', saglamAdet: null as number | null }));
    const acik = { kaynak: true, gelir: true, sira: 1, birlesmeOpNo: 50, adet: 1, carpan: 1, acik: true, cikan: null as number | null, siralar: [1, 2] };
    const hedef = (k: typeof acik, a = adimlar) => [...adimAdetleri(a, () => 4, katilanKollar(9, a, [], [k])).values()];
    assert.deepEqual(hedef(acik), [3, 3, 4, 3, 3]);
    assert.deepEqual(hedef({ ...acik, acik: false, cikan: 1 }), [3, 3, 4, 4, 4]);
    const bHurda = adimlar.map((a) => (a.opNo === 30 ? { ...a, durum: 'tamam', saglamAdet: 3 } : a));
    assert.deepEqual(hedef(acik, bHurda), [3, 3, 4, 3, 3], 'iki dalda birer eksik bir mamuldür');
  });

  test('öteki dalın başlamış olması ayırmaya engel değildir; ardılının başlamış olması engeldir', () => {
    const basla = (...op: number[]) => rota().map((a) => ({ ...a, durum: op.includes(a.opNo) ? 'calisiyor' as const : 'bekliyor' as const }));
    assert.equal(ardiliBasladi(basla(30), 1), false);
    assert.equal(ardiliBasladi(basla(20), 1), true);
    assert.equal(ardiliBasladi(basla(50), 1), true);
    assert.equal(ardiliBasladi([1, 2, 3].map((sira) => ({ sira, durum: sira === 3 ? 'calisiyor' as const : 'bekliyor' as const })), 1), true, 'listesiz iş sırayla');
  });

  test('ayrı ilerleyen dal kolu mamule çevrilir; tam mamul etmiyorsa ya da üstte mamul kalmıyorsa çevrilmez', () => {
    assert.equal(ayriIlerleyenAdet({ adet: 6, parcaCarpani: 3 }, 3), 2);
    assert.equal(ayriIlerleyenAdet({ adet: 5, parcaCarpani: 3 }, 3), DAL_KOLU_AYRILAMAZ);
    assert.equal(ayriIlerleyenAdet({ adet: 1, parcaCarpani: 1 }, 1), DAL_KOLU_AYRILAMAZ);
  });
  // 5532. Dallar 1 -> 2 ve 3, birleşme 4: kol 2'den bölünmüş, birleşmeden sonrasını da kendisi yapıyor.
  const ayri = [{ ...dal(1, 1, []), dal: 'A' }, { ...dal(2, 2, [1]), dal: 'A' }, { ...dal(3, 3, []), dal: 'B' }, { ...dal(4, 4, [2, 3]), dal: null }].map((x) => ({ ...x, opNo: x.id * 10, tur: 'rota' }));
  test('kolAdimlari: birleşmesiz kolun adımları ulaştıklarıdır; paralel dal ana işte kalır, kolda varsa kolundur', () => {
    const kolda = (oplar: number[]): number[] => kolAdimlari(ayri, 2, null, oplar).map((x) => x.id);
    assert.deepEqual(kolda([20, 40]), [2, 4]);
    assert.deepEqual(kolda([40]), [2, 4], 'kolda silinmiş ama ulaşılan adım kolundur');
    assert.deepEqual(kolda([20, 30, 40]), [2, 3, 4], 'dağıtılan parti iki dalı da taşır');
  });
  test('kolAdimlari: araya giren adım, kendi dalında önündeki rota adımı kiminse onundur', () => {
    const ek = (sira: number, d: string | null) => ({ ...dal(9, sira, []), dal: d, opNo: 99, tur: 'rework' });
    const araya = (sira: number, d: string | null): number[] => kolAdimlari([...ayri.map((x) => (x.sira >= sira ? { ...x, sira: x.sira + 1 } : x)), ek(sira, d)], 2, null, [20, 40]).map((x) => x.id);
    assert.deepEqual(araya(3, 'A'), [2, 9, 4]);
    assert.deepEqual(araya(4, 'B'), [2, 4]);
  });
  test('kolOtekiDalIhlali: birleşme adımı, kolda olmayan dalın adımı bitmeden başlamaz', () => {
    const hal = (durum: string) => ayri.map((x) => ({ ...x, durum: x.id === 3 ? durum : 'bekliyor' })) as unknown as Parameters<typeof kolOtekiDalIhlali>[1];
    assert.match(kolOtekiDalIhlali(2, hal('calisiyor'), [20, 40], 40) ?? '', /OP 30 operasyonu bitmeden başlamaz/);
    assert.equal(kolOtekiDalIhlali(2, hal('tamam'), [20, 40], 40), null);
    assert.equal(kolOtekiDalIhlali(2, hal('bekliyor'), [20, 30, 40], 40), null, 'iki dalı da taşıyan parti kendi dalını bekler');
    assert.equal(kolOtekiDalIhlali(null, hal('bekliyor'), [20, 40], 40), null);
  });
});

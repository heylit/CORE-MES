import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { PROSES_HALKALARI } from '#paylasilan/sozlesme/proses.ts';
import {
  onRotaKritiklikReddi, onRotaMaddeReddi, kuralParametreReddi, kuralTipReddi,
  akisSayilari, ayniRevizyon, cizimHalkasi, gecerliProgramlar, ilkParcaHalkasi, kontrolHalkasi, ncHalkalari, operasyonlar, planKarakteristigi, plansizOperasyonlar,
  ncOnayReddi, ncYazimDurumu, revizyonKoduGecerliMi, revizyonListesi, revizyonSec, rotaHalkasi, zincir, zincirNolariVer, onRotaIstasyonu, onRotaNcGerekir, onRotaOzeti, agacReddi, agacSirasi, aktarimGirdisi, aktarimReddi,
} from './kurallar.ts';

describe('proses: halka durumları (3290)', () => {
  test('çizim: alınmış resim yoksa yok; yayındaki belge alınmadıysa eksik; hepsi alındıysa tamam', () => {
    assert.equal(cizimHalkasi({ revizyonlar: [], alinmamis: 0 }).durum, 'yok');
    assert.equal(cizimHalkasi({ revizyonlar: [], alinmamis: 2 }).durum, 'eksik');
    assert.equal(cizimHalkasi({ revizyonlar: ['C'], alinmamis: 1 }).durum, 'eksik');
    const t = cizimHalkasi({ revizyonlar: ['C', 'C'], alinmamis: 0 });
    assert.equal(t.durum, 'tamam');
    assert.equal(t.ozet, 'Rev C alındı');
  });

  test('rota: yürürlükte yoksa yok (taslak varsa eksik); yürürlükteyse tamam ve açık taslak özetinde', () => {
    assert.equal(rotaHalkasi({ yururlukte: null, acikTaslak: false }).durum, 'yok');
    assert.equal(rotaHalkasi({ yururlukte: null, acikTaslak: true }).durum, 'eksik');
    const r = rotaHalkasi({ yururlukte: { harf: 'B', adimSayisi: 6 }, acikTaslak: true });
    assert.equal(r.durum, 'tamam');
    assert.equal(r.ozet, 'Rev B yürürlükte · 6 op · açık taslak var');
  });

  test('kontrol planı: karakteristik yoksa yok; numune planı olmayan fason dışı operasyon eksik yapar', () => {
    assert.equal(kontrolHalkasi({ karakteristik: 0, plansizOplar: [] }).durum, 'yok');
    const adimlar = [
      { opNo: 10, ad: 'Kesim', fason: false, tezgah: null, ayarSuresiDk: null, birimSureDk: null, gercek: null },
      { opNo: 20, ad: 'Kaplama', fason: true, tezgah: null, ayarSuresiDk: null, birimSureDk: null, gercek: null },
    ];
    assert.deepEqual(plansizOperasyonlar(adimlar, new Set()), [10]);
    assert.deepEqual(plansizOperasyonlar(adimlar, new Set([10])), []);
    assert.equal(kontrolHalkasi({ karakteristik: 4, plansizOplar: [10] }).ozet, '4 karakteristik · numune planı yok: OP 10');
    assert.equal(kontrolHalkasi({ karakteristik: 4, plansizOplar: [] }).durum, 'tamam');
  });

  test('ilk parça: açık emir yoksa henüz gerekmez; ret ya da kararsız emir eksik; hepsi onaylıysa tamam', () => {
    assert.equal(ilkParcaHalkasi({ acikEmir: 0, onay: 0, ret: 0 }).durum, 'gerekmez');
    assert.equal(ilkParcaHalkasi({ acikEmir: 2, onay: 1, ret: 1 }).ozet, '1 emirde ret');
    assert.equal(ilkParcaHalkasi({ acikEmir: 3, onay: 1, ret: 0 }).ozet, '2/3 açık emirde karar yok');
    assert.equal(ilkParcaHalkasi({ acikEmir: 2, onay: 2, ret: 0 }).durum, 'tamam');
  });

  test('zincir Atölye sırasıyla bütün halkaları verir; NC kaydı yoksa NC, takım, bağlama yok, yalnız kurulum kaynak-yok', () => {
    const z = zincir({
      cizim: cizimHalkasi({ revizyonlar: [], alinmamis: 0 }),
      rota: rotaHalkasi({ yururlukte: null, acikTaslak: false }),
      ...ncHalkalari([]),
      kontrol: kontrolHalkasi({ karakteristik: 0, plansizOplar: [] }),
      ilkParca: ilkParcaHalkasi({ acikEmir: 0, onay: 0, ret: 0 }),
    });
    assert.deepEqual(z.map((h) => h.anahtar), [...PROSES_HALKALARI]);
    assert.deepEqual(z.filter((h) => h.durum === 'kaynak-yok').map((h) => h.anahtar), ['kurulum']);
    assert.deepEqual(z.filter((h) => h.durum === 'yok').map((h) => h.anahtar).filter((a) => ['nc', 'takim', 'baglama'].includes(a)), ['nc', 'takim', 'baglama']);
  });
  test('operasyonun karakteristiği numune planının kapsadığı ayrı balonlardır; planı olmayan op null', () => {
    const balonlar = [{ no: 1, kritik: true }, { no: 2, kritik: false }, { no: 3, kritik: true }];
    assert.equal(planKarakteristigi([{ balonlar: 'hepsi' }], balonlar), 3);
    assert.equal(planKarakteristigi([{ balonlar: 'kritik' }, { balonlar: [1, 2] }], balonlar), 3);
    assert.equal(planKarakteristigi([{ balonlar: [2] }, { balonlar: [2] }], balonlar), 1);
    const op = operasyonlar([{ opNo: 10, ad: 'Kesim', fason: false, tezgah: 'ORN-T1', ayarSuresiDk: null, birimSureDk: null, gercek: null },
      { opNo: 20, ad: 'Freze', fason: false, tezgah: null, ayarSuresiDk: null, birimSureDk: null, gercek: null }], new Set([20]), new Map([[10, 2]]));
    assert.deepEqual(op.map((o) => [o.opNo, o.karakteristik, o.numunePlani, o.talimat]), [[10, 2, true, false], [20, null, false, true]]);
  });
});

describe('proses: NC/CAM programı ve teknik resim revizyonu (3800)', () => {
  test('revizyon listesi: kodsuz ve yinelenen düşer, yeniden eskiye; yürürlükteki işaretlenir, çizimde yoksa başa eklenir', () => {
    const cizim = [{ kod: 'A', durum: 'eski', sira: 1 }, { kod: 'b', durum: 'eski', sira: 2 }, { kod: 'C', durum: 'yayinda', sira: 3 }, { kod: null, durum: 'eski', sira: 4 }, { kod: 'B ', durum: 'eski', sira: 2 }] as const;
    assert.deepEqual(revizyonListesi(cizim, 'B'), [{ kod: 'C', durum: 'yayinda' }, { kod: 'b', durum: 'yururlukte' }, { kod: 'A', durum: 'eski' }]);
    assert.deepEqual(revizyonListesi([], 'D').map((r) => r.durum), ['yururlukte']);
    assert.deepEqual(revizyonListesi([], null), []);
  });

  test('revizyon seçimi: istenen varsa o, yoksa yürürlükteki, yoksa en yeni; revizyonsuz parçada null', () => {
    const l = [{ kod: 'C', durum: 'yayinda' }, { kod: 'B', durum: 'yururlukte' }, { kod: 'A', durum: 'eski' }] as const;
    assert.equal(revizyonSec(l, 'a'), 'A');
    assert.equal(revizyonSec(l, 'Z'), 'B');
    assert.equal(revizyonSec(l, null), 'B');
    assert.equal(revizyonSec([{ kod: 'C', durum: 'yayinda' }], null), 'C');
    assert.equal(revizyonSec([], 'C'), null);
    assert.equal(revizyonKoduGecerliMi(l, ' c '), 'C');
    assert.equal(revizyonKoduGecerliMi(l, 'X'), false);
    assert.equal(revizyonKoduGecerliMi([], null), null);
    assert.ok(ayniRevizyon('b ', 'B'));
  });

  test('geçerli programlar: revizyona özel program varsa genel gizlenir; yoksa genel "genel yerine"; başka revizyon görünmez; eski sonda', () => {
    const p = [
      { id: 1, opNo: 20, revizyonKodu: null, durum: 'onayli' },
      { id: 2, opNo: 30, revizyonKodu: null, durum: 'onayli' },
      { id: 3, opNo: 30, revizyonKodu: 'C', durum: 'eski' },
      { id: 4, opNo: 30, revizyonKodu: 'c', durum: 'taslak' },
      { id: 5, opNo: 30, revizyonKodu: 'B', durum: 'onayli' },
    ] as const;
    assert.deepEqual(gecerliProgramlar(p, 'C').map((x) => [x.id, x.genelYerine]), [[1, false], [4, false], [3, false]]);
    assert.deepEqual(gecerliProgramlar(p, 'A').map((x) => [x.id, x.genelYerine]), [[1, false], [2, true]]);
    assert.deepEqual(gecerliProgramlar(p, null).map((x) => x.id), [1, 2]);
    // Yalnız eski özel program genel olanı gizlemez.
    assert.deepEqual(gecerliProgramlar([{ id: 1, opNo: 30, revizyonKodu: null, durum: 'onayli' }, { id: 2, opNo: 30, revizyonKodu: 'C', durum: 'eski' }], 'C').map((x) => x.id), [1, 2]);
  });

  test('NC halkaları: program yoksa yok; onaysız program NC eksik; takımsız ya da aparatsız program kendi halkasını eksik yapar; eski sayılmaz', () => {
    assert.equal(ncHalkalari([]).nc.durum, 'yok');
    assert.equal(ncHalkalari([{ ad: 'P1', durum: 'eski', takimSayisi: 0, aparatSayisi: 0 }]).takim.durum, 'yok');
    const h = ncHalkalari([{ ad: 'P1', durum: 'onayli', takimSayisi: 3, aparatSayisi: 1 }, { ad: 'P2', durum: 'taslak', takimSayisi: 0, aparatSayisi: 2 }]);
    assert.deepEqual([h.nc.durum, h.takim.durum, h.baglama.durum], ['eksik', 'eksik', 'tamam']);
    assert.equal(h.nc.ozet, '2 program · 1 onaysız');
    assert.equal(ncHalkalari([{ ad: 'P1', durum: 'dogrulandi', takimSayisi: 3, aparatSayisi: 1 }]).nc.durum, 'eksik', 'doğrulandı henüz onaylı değil');
    const t = ncHalkalari([{ ad: 'P1', durum: 'onayli', takimSayisi: 3, aparatSayisi: 1 }]);
    assert.deepEqual([t.nc.durum, t.takim.ozet, t.baglama.ozet], ['tamam', '3 takım satırı', '1 aparat satırı']);
  });
});

describe('proses: akış şeması sayıları (3848-6)', () => {
  test('op kimliği başına oluşturulan ve kontrol edilen; balon numarası resim içinde; aynı balon iki grupta bir kez; olmayan balon sayılmaz; kimliksiz op null', () => {
    const s = akisSayilari([
      { balonlar: [{ no: 1, olusturanOperasyonId: 101 }, { no: 2, olusturanOperasyonId: 101 }, { no: 3, olusturanOperasyonId: null }],
        gruplar: [{ balonlar: [1, 2, 9], operasyonlar: [{ operasyonId: 102 }] }, { balonlar: [2, 3], operasyonlar: [{ operasyonId: 102 }, { operasyonId: 101 }] }] },
      { balonlar: [{ no: 1, olusturanOperasyonId: 102 }], gruplar: [{ balonlar: [1], operasyonlar: [{ operasyonId: 102 }] }] },
    ]);
    assert.notEqual(s, null);
    assert.deepEqual(Object.fromEntries(s ?? []), { 101: { olusan: 2, kontrolEdilen: 2 }, 102: { olusan: 1, kontrolEdilen: 4 } });
    const adim = (opNo: number) => ({ opNo, ad: `Op ${String(opNo)}`, fason: false, tezgah: null, ayarSuresiDk: null, birimSureDk: null, gercek: null });
    const o = operasyonlar([adim(10), adim(20), adim(30)], new Set(), new Map(), s, new Map([[10, 101], [20, 103]]));
    assert.deepEqual(o.map((x) => [x.opNo, x.olusan, x.kontrolEdilen]), [[10, 2, 2], [20, 0, 0], [30, null, null]]);
    assert.equal(akisSayilari([]), null, 'etkin resim yoksa sayı bilinmez');
    const r = operasyonlar([adim(10)], new Set(), new Map(), akisSayilari([]), new Map([[10, 101]]));
    assert.deepEqual(r.map((x) => [x.olusan, x.kontrolEdilen]), [[null, null]], 'resimsiz parçada 0 uydurulmaz');
    const b = operasyonlar([adim(10)], new Set(), new Map(), akisSayilari([{ balonlar: [] }]), new Map([[10, 101]]));
    assert.deepEqual(b.map((x) => [x.olusan, x.kontrolEdilen]), [[0, 0]], 'resim var, balon yok: gerçek 0');
  });
});

describe('NC onay kuralı (3923-5)', () => {
  test('yazma onaylı yazamaz; onaylı program kaydedilince doğrulandıya iner; yalnız doğrulanmış onaylanır', () => {
    assert.deepEqual(ncYazimDurumu(null, 'taslak'), { durum: 'taslak' });
    assert.ok('red' in ncYazimDurumu(null, 'onayli'));
    assert.ok('red' in ncYazimDurumu('dogrulandi', 'onayli'));
    assert.deepEqual(ncYazimDurumu('onayli', 'onayli'), { durum: 'dogrulandi' });
    assert.deepEqual(ncYazimDurumu('onayli', 'eski'), { durum: 'eski' });
    assert.equal(ncOnayReddi('dogrulandi'), null);
    for (const d of ['taslak', 'onayli', 'eski'] as const) assert.notEqual(ncOnayReddi(d), null, d);
  });
});

describe('Zincir numarası (3966)', () => {
  test('yeni zincir sayaçtan sırayla; var olan numara korunur; sayaç üstü ve yinelenen numara reddedilir', () => {
    const r = zincirNolariVer([{ zincirNo: 3 }, { zincirNo: null }, { zincirNo: 1 }, { zincirNo: null }], 5);
    assert.deepEqual(r, { tamam: true, satirlar: [{ zincirNo: 3 }, { zincirNo: 6 }, { zincirNo: 1 }, { zincirNo: 7 }], son: 7 });
    assert.deepEqual(zincirNolariVer([], 4), { tamam: true, satirlar: [], son: 4 });
    assert.equal(zincirNolariVer([{ zincirNo: 6 }], 5).tamam, false);
    const y = zincirNolariVer([{ zincirNo: 2 }, { zincirNo: 2 }], 5);
    assert.ok(!y.tamam && y.alan === 'satirlar.1.zincirNo');
  });
});

describe('proses: ön rota matrisi (3958-4 a)', () => {
  const op = { disIslem: null, disTur: null, standart: null, makineler: [], aparat: null, takim: null, olcumAleti: null, ayarDk: null, birimDk: null, ncGerekir: true, onayliNc: null } as const;
  test('yeni NC: kartlı parçada onaylı programı olmayan iç operasyonlar; dış operasyon sayılmaz; süre yoksa toplam null', () => {
    const o = onRotaOzeti([
      { ...op, opNo: 10, sinif: 'torna', onayliNc: true },
      { ...op, opNo: 20, sinif: 'bes-eksen', onayliNc: false },
      { ...op, opNo: 30, sinif: 'dis', disIslem: 'Isıl işlem', disTur: 'isil-islem', ncGerekir: false },
    ], true);
    assert.deepEqual([o.yeniNc, o.besEksen, o.dis.islemler, o.isilIslem, o.yuzeyKaplama, o.ayarDk, o.birimDk, o.sureEksik], [1, 1, ['Isıl işlem'], ['Isıl işlem'], [], null, null, 3]);
    assert.equal(onRotaOzeti([{ ...op, opNo: 10, sinif: 'torna' }], false).yeniNc, null);
  });
  test('NC yalnız talaşlı imalatta (4183): kaynak, boya, kalite gibi iç operasyon yeni NC saymaz; tipsiz satırda talaşlı sınıf', () => {
    const o = onRotaOzeti([
      { ...op, opNo: 10, sinif: 'torna', onayliNc: false },
      { ...op, opNo: 20, sinif: 'diger', ncGerekir: false },
      { ...op, opNo: 30, sinif: 'olcum', ncGerekir: false },
    ], true);
    assert.equal(o.yeniNc, 1);
    assert.deepEqual(
      [onRotaNcGerekir('diger', 'TAL'), onRotaNcGerekir('torna', 'KYN'), onRotaNcGerekir('dis', 'TAL'), onRotaNcGerekir('freze', null), onRotaNcGerekir('olcum', null), onRotaNcGerekir('capak', null)],
      [true, false, false, true, false, false],
    );
    assert.deepEqual(
      (['torna', 'freze', 'bes-eksen', 'taslama', 'diger', 'dis'] as const).map((s) => onRotaNcGerekir(s, null)),
      [true, true, true, true, false, false],
    );
  });
  test('süreler kuruş hassasiyetiyle toplanır', () => {
    const o = onRotaOzeti([{ ...op, opNo: 10, sinif: 'torna', ayarDk: '0.10', birimDk: '0.20' }, { ...op, opNo: 20, sinif: 'freze', ayarDk: '0.20', birimDk: '0.10' }], false);
    assert.deepEqual([o.ayarDk, o.birimDk, o.sureEksik], ['0.30', '0.30', 0]);
  });
  test('istasyon makineden dolar: tek ortak istasyon varsa o; farklı istasyonlarda ya da dış operasyonda boş kalır', () => {
    const m = new Map<number, number | null>([[1, 7], [2, 7], [3, 8]]);
    assert.equal(onRotaIstasyonu(null, [1, 2], m, 'torna'), 7);
    assert.equal(onRotaIstasyonu(null, [1, 3], m, 'torna'), null);
    assert.equal(onRotaIstasyonu(null, [1], m, 'dis'), null);
    assert.equal(onRotaIstasyonu(9, [1], m, 'torna'), 9);
  });
});

describe('proses: ön rota ağacı (3958-5 b)', () => {
  test('döngü, derinlik ve miktar kuralları', () => {
    assert.equal(agacReddi({ id: null, ustId: null, miktar: null, ustZinciri: [], altDerinlik: 0 }), null);
    assert.equal(agacReddi({ id: null, ustId: null, miktar: 2, ustZinciri: [], altDerinlik: 0 })?.alan, 'miktar');
    assert.equal(agacReddi({ id: null, ustId: 5, miktar: null, ustZinciri: [5], altDerinlik: 0 })?.alan, 'miktar');
    assert.equal(agacReddi({ id: 3, ustId: 5, miktar: 1, ustZinciri: [5, 3, 1], altDerinlik: 0 })?.ileti, 'Parça kendi altına bağlanamaz.');
    assert.equal(agacReddi({ id: 9, ustId: 5, miktar: 1, ustZinciri: [5, 4, 3], altDerinlik: 3 })?.alan, 'ustId', 'kök + 2 üst + düğüm + 3 alt = 7 seviye');
    assert.equal(agacReddi({ id: 9, ustId: 5, miktar: 1, ustZinciri: [5, 4, 3], altDerinlik: 2 }), null, '6 seviye');
  });
  test('sıra: kökün ardından altları balon sırasıyla; seviye derinliktir', () => {
    const s = agacSirasi([
      { id: 1, ustId: null, balonNo: null }, { id: 2, ustId: 1, balonNo: 2 }, { id: 3, ustId: 1, balonNo: 1 }, { id: 4, ustId: 3, balonNo: null }, { id: 5, ustId: null, balonNo: null },
    ], (a, b) => a.id - b.id);
    assert.deepEqual(s.map((x) => [x.id, x.seviye]), [[1, 0], [3, 1], [4, 2], [2, 1], [5, 0]]);
  });
});

describe('proses: rotaya aktarım (3958-6 b)', () => {
  test('yalnız onaylı, kartlı ve alım olmayan ön rota aktarılır', () => {
    assert.equal(aktarimReddi({ durum: 'onayli', malzemeNo: 5, teminTipi: 'uretim' }), null);
    assert.equal(aktarimReddi({ durum: 'onayli', malzemeNo: 5, teminTipi: 'fason' }), null);
    assert.match(aktarimReddi({ durum: 'taslak', malzemeNo: 5, teminTipi: 'uretim' }) ?? '', /onaylı/);
    assert.match(aktarimReddi({ durum: 'aktarildi', malzemeNo: 5, teminTipi: 'uretim' }) ?? '', /zaten/);
    assert.match(aktarimReddi({ durum: 'onayli', malzemeNo: null, teminTipi: 'uretim' }) ?? '', /kart/);
    assert.match(aktarimReddi({ durum: 'onayli', malzemeNo: 5, teminTipi: 'alim' }) ?? '', /Alım/);
  });

  test('operasyonlar OP sırasıyla adım olur; dış operasyon istasyonsuz, işlemiyle; kartlı alt parça bileşen, kartsız uyarı', () => {
    const g = aktarimGirdisi([
      { opNo: 20, sinif: 'dis', operasyonTipiId: 4, tanim: null, istasyonId: null, disIslem: 'ORN eloksal', disTur: 'yuzey-kaplama', makineIdleri: [], ayarDk: null, birimDk: null },
      { opNo: 10, sinif: 'torna', operasyonTipiId: 3, tanim: 'Kaba torna', istasyonId: 7, disIslem: null, disTur: null, makineIdleri: [1, 2], ayarDk: '30.00', birimDk: '4.50' },
    ], [{ tanim: 'ORN pim', malzemeNo: 9, miktar: '2.000' }, { tanim: 'ORN conta', malzemeNo: null, miktar: '1.000' }]);
    assert.deepEqual(g.adimlar, [
      { opNo: 10, operasyonTipiId: 3, tanim: 'Kaba torna', istasyonId: 7, makineIdleri: [1, 2], ayarDk: 30, birimDk: 4.5, dis: null },
      { opNo: 20, operasyonTipiId: 4, tanim: null, istasyonId: null, makineIdleri: [], ayarDk: null, birimDk: null, dis: { islem: 'ORN eloksal', tur: 'yuzey-kaplama' } },
    ]);
    assert.deepEqual(g.bilesenler, [{ malzemeId: 9, miktar: 2 }]);
    assert.deepEqual(g.uyarilar, ['ORN conta: parça kartı yok, girdi olarak aktarılmaz.']);
  });
});

describe('proses: eBOM madde listesi (4187 a)', () => {
  test('madde numarası parça içinde tekildir; boş liste ve sırasız numaralar geçer', () => {
    assert.equal(onRotaMaddeReddi([]), null);
    assert.equal(onRotaMaddeReddi([{ maddeNo: 3 }, { maddeNo: 1 }, { maddeNo: 2 }]), null);
    assert.equal(onRotaMaddeReddi([{ maddeNo: 1 }, { maddeNo: 2 }, { maddeNo: 1 }]), 'Madde numarası tekrar ediyor: 1.');
  });
});

describe('proses: ön rota kritiklik düzeyi (4313 madde 4)', () => {
  test('yeni ya da değişen maddede yalnız 1-3 ve boş; aynı madde no\'da aynen kalan eski serbest sayı geçer', () => {
    const ileti = (no: number) => `Madde ${String(no)}: kritiklik 1, 2 ya da 3 olmalı (1 Kritik, 2 Önemli, 3 Standart).`;
    assert.equal(onRotaKritiklikReddi([{ maddeNo: 1, kritiklik: 1 }, { maddeNo: 2, kritiklik: 3 }, { maddeNo: 3, kritiklik: null }], []), null);
    assert.equal(onRotaKritiklikReddi([{ maddeNo: 1, kritiklik: 4 }], []), ileti(1));
    assert.equal(onRotaKritiklikReddi([{ maddeNo: 4, kritiklik: 37 }], [{ maddeNo: 4, kritiklik: 37 }]), null);
    assert.equal(onRotaKritiklikReddi([{ maddeNo: 4, kritiklik: 50 }], [{ maddeNo: 4, kritiklik: 37 }]), ileti(4));
    assert.equal(onRotaKritiklikReddi([{ maddeNo: 5, kritiklik: 37 }], [{ maddeNo: 4, kritiklik: 37 }]), ileti(5));
  });
});

describe('proses: operasyon kuralı parametresi ve tipi (4406, PRS-K2-1, PRS-K2-2)', () => {
  const red = (kosul: Parameters<typeof kuralParametreReddi>[0]['kosul'], esik: number | null, deger: string | null) => kuralParametreReddi({ kosul, esik, deger })?.alan ?? null;

  test('PRS-K2-1: her koşul türünde eksik ve fazla parametre reddedilir, doğrusu geçer', () => {
    // [koşul, geçerli eşik, geçerli değer]
    const dogru: [Parameters<typeof red>[0], number | null, string | null][] = [
      ['tip', null, 'donel'], ['delik-ld', 5, 'kor'], ['delik-cap-alti', 3, null], ['delik-cap-ustu', 20, null], ['dis-adayi', null, null],
      ['ic-radyus-alti', 0.5, null], ['pah', null, null], ['havsa', null, null], ['metin', null, 'ısıl'], ['sertifika', null, 'fai'],
    ];
    for (const [kosul, esik, deger] of dogru) {
      assert.equal(red(kosul, esik, deger), null, `${kosul} doğru parametreyle geçmeli`);
      assert.equal(red(kosul, esik === null ? 4 : null, deger), 'esik', `${kosul}: eşik ${esik === null ? 'fazla' : 'eksik'}`);
      assert.equal(red(kosul, esik, deger === null ? 'x' : null), 'deger', `${kosul}: değer ${deger === null ? 'fazla' : 'eksik'}`);
    }
  });

  test('PRS-K2-1: değer listesi, L/D sınırı ve metin uzunluğu', () => {
    assert.equal(red('tip', null, 'silindir'), 'deger');
    assert.equal(red('delik-ld', 5, 'kör'), 'deger');
    assert.equal(red('sertifika', null, 'FAI'), 'deger');
    assert.equal(red('delik-ld', 1, 'hepsi'), null);
    assert.equal(red('delik-ld', 50, 'gecis'), null);
    assert.equal(red('delik-ld', 0.9, 'kor'), 'esik');
    assert.equal(red('delik-ld', 50.1, 'kor'), 'esik');
    assert.equal(red('metin', null, 'ı'), 'deger');
    assert.equal(red('metin', null, 'ıs'), null);
  });

  test('PRS-K2-2: pasif tiple yeni kural ve başka pasif tipe taşıma reddedilir; tipi kalkmış kural yalnız pasif yapılarak kaydedilir', () => {
    assert.equal(kuralTipReddi(true, null, { operasyonTipiId: 1, aktif: true }), null);
    assert.equal(kuralTipReddi(null, null, { operasyonTipiId: 1, aktif: true }), 'Operasyon tipi bulunamadı.');
    assert.notEqual(kuralTipReddi(false, null, { operasyonTipiId: 1, aktif: true }), null);
    assert.notEqual(kuralTipReddi(false, { operasyonTipiId: 1 }, { operasyonTipiId: 1, aktif: true }), null);
    assert.notEqual(kuralTipReddi(false, { operasyonTipiId: 2 }, { operasyonTipiId: 1, aktif: false }), null);
    assert.equal(kuralTipReddi(false, { operasyonTipiId: 1 }, { operasyonTipiId: 1, aktif: false }), null);
  });
});

import assert from 'node:assert/strict';
import { SEKIL_KOSULLARI } from '#paylasilan/sozlesme/proses-kural-sabitleri.ts';
import { describe, test } from 'node:test';
import { PROSES_HALKALARI } from '#paylasilan/sozlesme/proses.ts';
import {
  AZAMI_FREZE_ONERISI, kesmeKapsamReddi, takimGereksinimleri, takimKesmeDegerleri, type KesmeKapsami, type OnerilecekTakim,
  onRotaKritiklikReddi, onRotaMaddeReddi, kuralParametreReddi, kuralTipReddi, kuralEslesmesi,
  akisSayilari, ayniRevizyon, sureOnerileriEsle, sureOrtancasi, SURE_AZ_OLCUM, type SureAdayAdimi, type SureAdayi, cakisanKesmeSatiri, cizimHalkasi, gecerliProgramlar, ilkParcaHalkasi, kontrolHalkasi, ncHalkalari, ncOnayYeriReddi, ncOperasyonBagiReddi, ncSayilanDurum, ncYeri, operasyonlar, planKarakteristigi, plansizOperasyonlar,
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
    assert.equal(ilkParcaHalkasi({ acikEmir: 0, taslak: 0, onay: 0, ret: 0 }).durum, 'gerekmez');
    assert.equal(ilkParcaHalkasi({ acikEmir: 2, taslak: 0, onay: 1, ret: 1 }).ozet, '1 emirde ret');
    assert.equal(ilkParcaHalkasi({ acikEmir: 3, taslak: 0, onay: 1, ret: 0 }).ozet, '2/3 açık emirde karar yok');
    assert.equal(ilkParcaHalkasi({ acikEmir: 2, taslak: 0, onay: 2, ret: 0 }).durum, 'tamam');
    // Taslak karar beklemez, yalnız ayrı yazılır.
    assert.deepEqual([0, 1].map((onay) => ilkParcaHalkasi({ acikEmir: onay, taslak: 2, onay, ret: 0 })).map((h) => [h.durum, h.ozet]),
      [['gerekmez', 'Açık emir yok · 2 taslak'], ['tamam', '1 açık emirde onay · 2 taslak']]);
  });

  test('zincir Atölye sırasıyla bütün halkaları verir; NC kaydı yoksa NC, takım, bağlama yok, yalnız kurulum kaynak-yok', () => {
    const z = zincir({
      cizim: cizimHalkasi({ revizyonlar: [], alinmamis: 0 }),
      rota: rotaHalkasi({ yururlukte: null, acikTaslak: false }),
      ...ncHalkalari([]),
      kontrol: kontrolHalkasi({ karakteristik: 0, plansizOplar: [] }),
      ilkParca: ilkParcaHalkasi({ acikEmir: 0, taslak: 0, onay: 0, ret: 0 }),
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
    assert.deepEqual(revizyonListesi([{ kod: 'B', durum: 'yayinda', sira: 1 }], null, ['b', null, 'Z', 'z']), [{ kod: 'B', durum: 'yayinda' }, { kod: 'Z', durum: 'eski' }], '4945: programı olan revizyon listede kalır');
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
      { id: 1, operasyonId: 2, opNo: 20, revizyonKodu: null, durum: 'onayli' },
      { id: 2, operasyonId: 3, opNo: 30, revizyonKodu: null, durum: 'onayli' },
      { id: 3, operasyonId: 3, opNo: 30, revizyonKodu: 'C', durum: 'eski' },
      { id: 4, operasyonId: 3, opNo: 30, revizyonKodu: 'c', durum: 'taslak' },
      { id: 5, operasyonId: 3, opNo: 30, revizyonKodu: 'B', durum: 'onayli' },
    ] as const;
    assert.deepEqual(gecerliProgramlar(p, 'C').map((x) => [x.id, x.genelYerine]), [[1, false], [4, false], [3, false]]);
    assert.deepEqual(gecerliProgramlar(p, 'A').map((x) => [x.id, x.genelYerine]), [[1, false], [2, true]]);
    assert.deepEqual(gecerliProgramlar(p, null).map((x) => x.id), [1, 2]);
    // Yalnız eski özel program genel olanı gizlemez.
    assert.deepEqual(gecerliProgramlar([{ id: 1, operasyonId: 3, opNo: 30, revizyonKodu: null, durum: 'onayli' }, { id: 2, operasyonId: 3, opNo: 30, revizyonKodu: 'C', durum: 'eski' }], 'C').map((x) => x.id), [1, 2]);
    // 4996: numarası aynı olsa da belirsiz ya da başka operasyonun özel programı ötekinin genel programını gizlemez.
    const ayni = [{ id: 1, operasyonId: 3, opNo: 30, revizyonKodu: null, durum: 'onayli' }, { id: 2, operasyonId: null, opNo: 30, revizyonKodu: 'C', durum: 'onayli' }, { id: 3, operasyonId: 4, opNo: 30, revizyonKodu: 'C', durum: 'taslak' }] as const;
    assert.deepEqual(gecerliProgramlar(ayni, 'C').map((x) => [x.id, x.genelYerine]), [[1, false], [2, false], [3, false]]);
  });
  test('NC programının yeri (4996): numara bugünkü rotadan; belirsiz ve kalkan ayrı; belirsizin onayı sayılmaz ve verilmez; rotadaki program taşınmaz', () => {
    const bugun = new Map([[7, 20]]);
    assert.deepEqual([{ operasyonId: 7, opNo: 10 }, { operasyonId: 8, opNo: 10 }, { operasyonId: null, opNo: 10 }, { operasyonId: null, opNo: null }].map((p) => ncYeri(p, bugun)), [
      { opNo: 20, operasyonDurumu: 'rotada' }, { opNo: 10, operasyonDurumu: 'kalkan' }, { opNo: 10, operasyonDurumu: 'belirsiz' }, { opNo: null, operasyonDurumu: null },
    ]);
    assert.deepEqual((['rotada', 'kalkan', 'belirsiz', null] as const).map((y) => ncSayilanDurum('onayli', y)), ['onayli', 'onayli', 'dogrulandi', 'onayli']);
    assert.deepEqual((['rotada', 'kalkan', 'belirsiz', null] as const).map((y) => ncOnayYeriReddi({ malzemeId: 1 }, y) === null), [true, false, false, false]);
    const red = (durum: 'onayli' | 'eski', malzemeId: number | null = 1) => (['rotada', 'kalkan', 'belirsiz', null] as const).map((y) => ncOperasyonBagiReddi({ malzemeId, durum }, y) === null);
    assert.deepEqual([red('onayli'), red('eski'), red('onayli', null)], [[false, true, true, true], [false, false, false, false], [false, false, false, false]]);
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
      ['cep', null, null], ['cep-derinlik-orani', 5, null], ['kanal', null, null], ['cevresel-kanal', null, null], ['isleme-yonu', 3, null], ['serbest-yuzey', 20, null],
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
    for (const [esik, beklenen] of [[2, null], [12, null], [1, 'esik'], [13, 'esik'], [2.5, 'esik']] as const) assert.equal(red('isleme-yonu', esik, null), beklenen, `yön ${String(esik)}`);
    assert.equal(red('serbest-yuzey', 100, null), null);
    assert.equal(red('serbest-yuzey', 100.1, null), 'esik');
    assert.equal(red('cep-derinlik-orani', 100, null), null);
    assert.equal(red('cep-derinlik-orani', 100.1, null), 'esik');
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

describe('proses: kuralın parçaya uyması (4406, PRS-K2-4)', () => {
  type Delik = { capMm: number | null; derinlikMm: number | null; gecis: boolean | null; ldOrani: number | null; disAdayi: string | null; adet: number };
  const delik = (x: Partial<Delik>): Delik => ({ capMm: 8, derinlikMm: 20, gecis: false, ldOrani: 2.5, disAdayi: null, adet: 1, ...x });
  const cepsiz: NonNullable<Parameters<typeof kuralEslesmesi>[1]['cep']> = { cepler: [], kanallar: [], cevreselKanallar: [], islemeYonu: 0 };
  const sekil = (delikler: Delik[], ek: Partial<{ icRadyusEnKucukMm: number | null; pahSayisi: number; havsaSayisi: number }> = {}): Parameters<typeof kuralEslesmesi>[1] => ({
    tip: 'prizmatik', ozellik: { delikler, icRadyusEnKucukMm: null, pahSayisi: 0, havsaSayisi: 0, ...ek }, tanima: 'guncel', cep: cepsiz, serbestYuzeyYuzde: 0,
  });
  const yok: Parameters<typeof kuralEslesmesi>[1] = { tip: null, ozellik: null, tanima: null, cep: null, serbestYuzeyYuzde: null };
  const bos = { hamMalzeme: null, sartnameNotu: null, notlar: null };
  type K = Parameters<typeof kuralEslesmesi>[0];
  type S = Parameters<typeof kuralEslesmesi>[1];
  type M = Parameters<typeof kuralEslesmesi>[2];
  const es = (k: K, s: S = sekil([]), m: M = bos, sert: string[] = []) => kuralEslesmesi(k, s, m, sert);
  const neden = (k: K, s: S = sekil([]), m: M = bos, sert: string[] = []) => { const r = es(k, s, m, sert); return r.tur === 'tuttu' ? r.neden : r.tur; };

  test('sınırda eşitlik tutar: L/D ≥, çap ≤ ve ≥, iç radyüs ≤', () => {
    assert.equal(neden({ kosul: 'delik-ld', esik: 5, deger: 'kor' }, sekil([delik({ ldOrani: 5, capMm: 8, derinlikMm: 40 })])), 'Kör delik Ø8, derinlik 40: L/D 5 ≥ 5');
    assert.equal(es({ kosul: 'delik-ld', esik: 5, deger: 'kor' }, sekil([delik({ ldOrani: 4.99 })])).tur, 'tutmadi');
    assert.equal(neden({ kosul: 'delik-cap-alti', esik: 3, deger: null }, sekil([delik({ capMm: 3, adet: 4 })])), 'Delik Ø3 ≤ 3 mm (4 adet)');
    assert.equal(es({ kosul: 'delik-cap-alti', esik: 3, deger: null }, sekil([delik({ capMm: 3.01 })])).tur, 'tutmadi');
    assert.equal(neden({ kosul: 'delik-cap-ustu', esik: 20, deger: null }, sekil([delik({ capMm: 20 })])), 'Delik Ø20 ≥ 20 mm');
    assert.equal(neden({ kosul: 'ic-radyus-alti', esik: 0.5, deger: null }, sekil([], { icRadyusEnKucukMm: 0.5 })), 'İç köşe radyüsü R0,5 ≤ 0,5 mm');
    assert.equal(es({ kosul: 'ic-radyus-alti', esik: 0.5, deger: null }, sekil([], { icRadyusEnKucukMm: 0.6 })).tur, 'tutmadi');
  });

  test('kör / geçiş ayrımı; geçişi bilinmeyen delik kör ve geçişte atlanır, "hepsi"de sayılır (Risk k2)', () => {
    const s = sekil([delik({ gecis: true, ldOrani: 6 }), delik({ gecis: null, ldOrani: 9 })]);
    assert.equal(es({ kosul: 'delik-ld', esik: 5, deger: 'kor' }, s).tur, 'tutmadi');
    assert.match(neden({ kosul: 'delik-ld', esik: 5, deger: 'gecis' }, s), /^Geçiş deliği .*L\/D 6 ≥ 5$/);
    assert.match(neden({ kosul: 'delik-ld', esik: 5, deger: 'hepsi' }, s), /^Delik .*L\/D 9 ≥ 5$/);
  });

  test('çok grupta tutan kural tek sonuç verir, neden en uç değerle; ölçüsü bilinmeyen delik tutmaz ve hata vermez (Test 1, 7)', () => {
    const s = sekil([delik({ capMm: 8, derinlikMm: 50, ldOrani: 6.25, adet: 2 }), delik({ capMm: 6, derinlikMm: 48.6, ldOrani: 8.1 }), delik({ capMm: null, ldOrani: null, derinlikMm: 30 })]);
    assert.equal(neden({ kosul: 'delik-ld', esik: 5, deger: 'kor' }, s), 'Kör delik Ø6, derinlik 48,6: L/D 8,1 ≥ 5');
    assert.equal(neden({ kosul: 'delik-cap-alti', esik: 10, deger: null }, s), 'Delik Ø6 ≤ 10 mm');
    assert.equal(neden({ kosul: 'delik-cap-ustu', esik: 1, deger: null }, s), 'Delik Ø8 ≥ 1 mm (2 adet)');
    assert.equal(es({ kosul: 'delik-ld', esik: 1, deger: 'hepsi' }, sekil([delik({ capMm: null, derinlikMm: null, ldOrani: null })])).tur, 'tutmadi');
    assert.equal(es({ kosul: 'delik-cap-alti', esik: 100, deger: null }, sekil([delik({ capMm: null })])).tur, 'tutmadi');
  });

  test('diş adayı, pah, havşa ve tip; özellik yoksa tutmaz', () => {
    assert.equal(neden({ kosul: 'dis-adayi', esik: null, deger: null }, sekil([delik({ disAdayi: 'M8', adet: 4 }), delik({ disAdayi: 'M6' })])), 'Diş adayı delik: M8, M6 (5 adet)');
    assert.equal(es({ kosul: 'dis-adayi', esik: null, deger: null }, sekil([delik({})])).tur, 'tutmadi');
    assert.equal(neden({ kosul: 'pah', esik: null, deger: null }, sekil([], { pahSayisi: 3 })), '3 pah');
    assert.equal(es({ kosul: 'pah', esik: null, deger: null }).tur, 'tutmadi');
    assert.equal(neden({ kosul: 'havsa', esik: null, deger: null }, sekil([], { havsaSayisi: 1 })), '1 havşa ya da kademe');
    assert.equal(neden({ kosul: 'tip', esik: null, deger: 'prizmatik' }), 'Parça tipi prizmatik');
    assert.equal(es({ kosul: 'tip', esik: null, deger: 'donel' }).tur, 'tutmadi');
  });

  test('şekil verisi yoksa şekil kuralı değerlendirilmedi (tutmadı değil); tip ayrı okunur (Risk k1)', () => {
    for (const kosul of SEKIL_KOSULLARI) {
      assert.deepEqual(es({ kosul, esik: 1, deger: 'kor' }, yok), { tur: 'degerlendirilmedi', neden: 'sekil' }, kosul);
    }
    const tanimasiz = { ...yok, tip: 'donel' as const };
    assert.equal(es({ kosul: 'pah', esik: null, deger: null }, tanimasiz).tur, 'degerlendirilmedi');
    assert.equal(neden({ kosul: 'tip', esik: null, deger: 'donel' }, tanimasiz), 'Parça tipi dönel');
  });

  const cepli = (ek: Partial<typeof cepsiz>, tip: 'prizmatik' | 'donel' = 'prizmatik') => ({ ...sekil([]), tip, cep: { ...cepsiz, ...ek } });
  const cep = (derinlikMm: number | null, koseRadyusuMm: number | null, x: Partial<(typeof cepsiz)['cepler'][number]> = {}) => ({ derinlikMm, koseRadyusuMm, keskin: false, kapali: true, delikIcinde: false, ...x });
  const kosulu = (kosul: K['kosul'], esik: number | null = null): K => ({ kosul, esik, deger: null });

  test('PRS-K4-1: cep, kanal ve çevresel kanal; neden en derin cebi ve en dar kanalı söyler; çevresel kanal yalnız dönel parçada', () => {
    assert.equal(neden(kosulu('cep'), cepli({ cepler: [cep(10, 5), cep(24, 3)] })), 'Cep derinlik 24, köşe R3 (2 adet, en derini)');
    assert.equal(neden(kosulu('cep'), cepli({ cepler: [cep(12, null, { keskin: true })] })), 'Cep derinlik 12, köşe keskin');
    assert.equal(es(kosulu('cep'), cepli({})).tur, 'tutmadi');
    const k = [{ genislikMm: 12, derinlikMm: 4, delikIcinde: false }, { genislikMm: 6, derinlikMm: 3.5, delikIcinde: false }];
    assert.equal(neden(kosulu('kanal'), cepli({ kanallar: k })), 'Kanal 6 mm, derinlik 3,5 (2 adet, en darı)');
    assert.equal(es(kosulu('kanal'), cepli({ cepler: [cep(10, 5)], cevreselKanallar: k })).tur, 'tutmadi');
    assert.equal(neden(kosulu('cevresel-kanal'), cepli({ cevreselKanallar: [{ genislikMm: 2, derinlikMm: 1, delikIcinde: false }] }, 'donel')), 'Çevresel kanal 2 mm, derinlik 1');
    assert.equal(neden(kosulu('kanal'), cepli({ kanallar: [{ genislikMm: 8, derinlikMm: 3.69, delikIcinde: true }] })), 'Kanal (delik içinde) 8 mm, derinlik 3,69');
    assert.equal(neden(kosulu('cep'), cepli({ cepler: [cep(6, 2, { delikIcinde: true })] })), 'Cep (delik içinde) derinlik 6, köşe R2');
    assert.equal(es(kosulu('cevresel-kanal'), cepli({ cevreselKanallar: k })).tur, 'tutmadi');
  });

  test('PRS-K4-2: cep derinliği / köşe radyüsü sınırda tutar; keskin köşe her eşikte tutar; ölçülemeyen cep "tutmadı" değildir', () => {
    assert.equal(neden(kosulu('cep-derinlik-orani', 5), cepli({ cepler: [cep(25, 5), cep(10, 5)] })), 'Cep derinlik 25, köşe R5: oran 5 ≥ 5');
    assert.equal(es(kosulu('cep-derinlik-orani', 5), cepli({ cepler: [cep(24.9, 5)] })).tur, 'tutmadi');
    assert.equal(neden(kosulu('cep-derinlik-orani', 100), cepli({ cepler: [cep(12, null, { keskin: true })] })), 'Cep: derinlik 12, köşe keskin');
    assert.deepEqual(es(kosulu('cep-derinlik-orani', 5), cepli({ cepler: [cep(10, 5), cep(null, 5)] })), { tur: 'degerlendirilmedi', neden: 'olcu' });
    assert.deepEqual(es(kosulu('cep-derinlik-orani', 5), cepli({ cepler: [cep(30, null)] })), { tur: 'degerlendirilmedi', neden: 'olcu' });
    assert.equal(es(kosulu('cep-derinlik-orani', 5), cepli({ cepler: [cep(30, null, { kapali: false })] })).tur, 'tutmadi', 'köşesi olmayan açık cep');
    assert.equal(neden(kosulu('cep-derinlik-orani', 5), cepli({ cepler: [cep(null, 5), cep(30, 5)] })), 'Cep derinlik 30, köşe R5: oran 6 ≥ 5', 'tutan cep varsa ölçülemeyen engel olmaz');
  });

  test('PRS-K4-3: işleme yönü ve serbest yüzey sınırda tutar; serbest yüzey tanıma beklemez, IGES\'te bakılmaz', () => {
    assert.equal(neden(kosulu('isleme-yonu', 3), cepli({ islemeYonu: 3 })), '3 işleme yönü (delik, cep, kanal) ≥ 3');
    assert.equal(es(kosulu('isleme-yonu', 4), cepli({ islemeYonu: 3 })).tur, 'tutmadi');
    const s = { ...sekil([]), tanima: 'bekliyor' as const, cep: null };
    assert.equal(neden(kosulu('serbest-yuzey', 20), { ...s, serbestYuzeyYuzde: 20 }), 'Serbest yüzey %20 ≥ %20');
    assert.equal(es(kosulu('serbest-yuzey', 20), { ...s, serbestYuzeyYuzde: 19.9 }).tur, 'tutmadi');
    assert.deepEqual(es(kosulu('serbest-yuzey', 20), { ...s, serbestYuzeyYuzde: null }), { tur: 'degerlendirilmedi', neden: 'iges' });
  });

  test('PRS-K4-4: eski modelde ve düz yüzü olmayan modelde cep koşulları "tutmadı" değil bakılmadı; eski koşullar etkilenmez', () => {
    for (const [tanima, beklenen] of [['bekliyor', 'yeniden-okunuyor'], ['okunamadi', 'okunamadi'], ['guncel', 'duz-yuz-yok']] as const) {
      const s = { ...sekil([], { pahSayisi: 1 }), tanima, cep: null };
      for (const kosul of ['cep', 'cep-derinlik-orani', 'kanal', 'cevresel-kanal', 'isleme-yonu'] as const) {
        assert.deepEqual(es(kosulu(kosul, 2), s), { tur: 'degerlendirilmedi', neden: beklenen }, kosul);
      }
      assert.equal(neden(kosulu('pah'), s), '1 pah');
    }
  });

  test('metin Türkçe harf ve büyük/küçük farkı gözetmez, ilk tutan alanı söyler; sertifika formdaki seçimden', () => {
    const m = { hamMalzeme: 'ORN 42CrMo4', sartnameNotu: 'ISIL İŞLEM sonrası taşlama', notlar: 'ısıl işlem' };
    assert.equal(neden({ kosul: 'metin', esik: null, deger: 'ısıl işlem' }, sekil([]), m), 'Şartname notunda "ısıl işlem"');
    assert.equal(neden({ kosul: 'metin', esik: null, deger: '42crmo4' }, sekil([]), m), 'Ham malzemede "42crmo4"');
    assert.equal(es({ kosul: 'metin', esik: null, deger: 'nitrasyon' }, sekil([]), m).tur, 'tutmadi');
    assert.equal(neden({ kosul: 'metin', esik: null, deger: 'ısıl' }, yok, m), 'Şartname notunda "ısıl"', 'metin şekilsiz de çalışır');
    assert.equal(neden({ kosul: 'sertifika', esik: null, deger: 'fai' }, sekil([]), bos, ['ppap', 'fai']), 'Sertifika gereksinimi: FAI (AS9102)');
    assert.equal(es({ kosul: 'sertifika', esik: null, deger: 'fai' }, sekil([]), bos, ['ppap']).tur, 'tutmadi');
  });
});

// 4407 (CAPP K3) süre önerisi: benzer parçanın ölçülmüş süresi ön rotanın iç operasyonuna tip ve sırayla eşlenir.
describe('proses: süre önerisi eşlemesi (4407, PRS-K3)', () => {
  const TORNA = 1;
  const FREZE = 2;
  const KAPLAMA = 3;
  const x = (opNo: number, operasyonTipiId: number, islemDk: number | null, islemAdedi = 5, ek: Partial<SureAdayAdimi> = {}): SureAdayAdimi =>
    ({ opNo, operasyonTipiId, disarida: false, islemDk, islemAdedi: islemDk === null ? 0 : islemAdedi, hazirlikDk: null, hazirlikAdedi: 0, ...ek });
  const aday = (id: number, benzerlik: number, adimlar: SureAdayAdimi[]): SureAdayi => ({ malzeme: { id, kod: `ORN-${String(id)}`, ad: null }, benzerlik, adimlar });

  test('PRS-K3-2 ortanca: tek sayıda ortadaki, çift sayıda ortadaki ikisinin ortalaması (T5); iki hane; boş ve 0,00 null', () => {
    assert.equal(sureOrtancasi([6, 4]), 5);
    assert.equal(sureOrtancasi([10, 3, 6, 4]), 5);
    assert.equal(sureOrtancasi([7, 1, 3]), 3);
    assert.equal(sureOrtancasi([1.236, 1.238]), 1.24);
    assert.equal(sureOrtancasi([]), null);
    assert.equal(sureOrtancasi([0.004]), null, 'sıfıra yuvarlanan öneri null (Risk 3); ön rota sütunu > 0 ister');
  });

  test('PRS-K3-1: k\'ıncı Freze adayın k\'ıncı Freze adımıyla eşleşir; adayda o sırada adım yoksa katkı vermez; sıra ve tekrar korunur', () => {
    const s = sureOnerileriEsle([FREZE, TORNA, FREZE, FREZE], [
      aday(1, 0.9, [x(10, TORNA, 8), x(20, FREZE, 4), x(30, FREZE, 10)]),
      aday(2, 0.8, [x(10, FREZE, 6), x(20, TORNA, 12)]),
    ]);
    assert.deepEqual(s.map((r) => [r.sira, r.operasyonTipiId, r.birim?.dk ?? null, r.birim?.kaynaklar.map((k) => [k.malzeme.id, k.opNo]) ?? null, r.neden]), [
      [0, FREZE, 5, [[1, 20], [2, 10]], null],
      [1, TORNA, 10, [[1, 10], [2, 20]], null],
      [2, FREZE, 10, [[1, 30]], null],
      [3, FREZE, null, null, 'operasyon-yok'],
    ]);
  });

  test('PRS-K3-3: fason ve dış kontrol adımı eşleşmez, sırayı da tüketmez; adaylarda olmayan tip operasyon-yok', () => {
    const s = sureOnerileriEsle([FREZE, KAPLAMA], [aday(1, 0.9, [x(10, FREZE, 9, 5, { disarida: true }), x(20, FREZE, 3), x(30, KAPLAMA, 2, 5, { disarida: true })])]);
    assert.deepEqual(s.map((r) => [r.birim?.dk ?? null, r.birim?.kaynaklar[0]?.opNo ?? null, r.neden]), [[3, 20, null], [null, null, 'operasyon-yok']]);
  });

  test('PRS-K3-2: ayar hazırlık ölçümünden, birim işlem ölçümünden; karışmaz; ölçümü olmayan adım sayılmaz; adım var ölçüm yok olcum-yok', () => {
    const s = sureOnerileriEsle([TORNA, FREZE], [
      aday(1, 0.9, [x(10, TORNA, 4, 5, { hazirlikDk: 30, hazirlikAdedi: 2 }), x(20, FREZE, null)]),
      aday(2, 0.7, [x(10, TORNA, null, 0, { hazirlikDk: 20, hazirlikAdedi: 2 })]),
    ]);
    assert.deepEqual([s[0]!.ayar?.dk, s[0]!.ayar?.olcumAdedi, s[0]!.birim?.dk, s[0]!.birim?.olcumAdedi, s[0]!.birim?.kaynaklar.length], [25, 4, 4, 5, 1]);
    assert.deepEqual([s[1]!.ayar, s[1]!.birim, s[1]!.neden], [null, null, 'olcum-yok'], 'sıfır uydurulmaz');
  });

  test('PRS-K3-5 az ölçüm (T4): 2 ölçüm uyarır, 3 ölçüm uyarmaz (n < 3); adet eşleşen adımların toplamı', () => {
    assert.equal(SURE_AZ_OLCUM, 3);
    const iki = sureOnerileriEsle([TORNA], [aday(1, 0.9, [x(10, TORNA, 4, 2)])])[0]!.birim!;
    const uc = sureOnerileriEsle([TORNA], [aday(1, 0.9, [x(10, TORNA, 4, 2)]), aday(2, 0.8, [x(10, TORNA, 6, 1)])])[0]!.birim!;
    assert.deepEqual([iki.olcumAdedi, iki.azOlcum], [2, true]);
    assert.deepEqual([uc.olcumAdedi, uc.azOlcum, uc.dk], [3, false, 5]);
  });

  test('Risk 3: ortancası 0,00 olan birim önerisi null; aday yoksa her satır operasyon-yok', () => {
    const s = sureOnerileriEsle([TORNA], [aday(1, 0.9, [x(10, TORNA, 0.004)])]);
    assert.deepEqual([s[0]!.birim, s[0]!.neden], [null, 'olcum-yok']);
    assert.deepEqual(sureOnerileriEsle([TORNA, FREZE], []).map((r) => r.neden), ['operasyon-yok', 'operasyon-yok']);
  });
});

describe('proses: kesme değeri kapsamı (4409, PRS-K5-1)', () => {
  const red = (takimSinifi: 'matkap' | 'kesici-uc', capAlt: number | null, capUst: number | null) => kesmeKapsamReddi({ takimSinifi, capAlt, capUst })?.alan ?? null;
  test('PRS-K5-1: çaplı sınıfta iki uç gerekir ve uçlar eşit olabilir; kesici uçta aralık yazılmaz', () => {
    assert.equal(red('matkap', 5, 10), null);
    assert.equal(red('matkap', 8, 8), null);
    assert.equal(red('matkap', 10, 5), 'capUst');
    assert.equal(red('matkap', null, 5), 'capAlt');
    assert.equal(red('matkap', 5, null), 'capUst');
    assert.equal(red('kesici-uc', null, null), null);
    assert.equal(red('kesici-uc', 5, null), 'capAlt');
    assert.equal(red('kesici-uc', null, 5), 'capUst');
  });
});

describe('proses: takım önerisi (4409, PRS-K5-2..5)', () => {
  const takim = (kod: string, capMm: number, ek: Partial<OnerilecekTakim> = {}): OnerilecekTakim => ({
    kod, ad: kod, sinif: 'matkap', capMm, kesiciSayisi: null, malzemeGruplari: ['P'], yenidenBilenir: false, raf: 1, ...ek,
  });
  const freze = (kod: string, capMm: number, ek: Partial<OnerilecekTakim> = {}) => takim(kod, capMm, { sinif: 'freze', kesiciSayisi: 4, ...ek });
  const deger = (ek: Partial<KesmeKapsami> = {}): KesmeKapsami => ({
    malzemeGrubu: 'P', takimSinifi: 'matkap', capAlt: 5, capUst: 10, takimMalzemesi: 'karbur', isleme: 'ayrimsiz', vc: 100, ilerleme: 0.2, kaynak: 'ORN deneme', ...ek,
  });
  const delik = (capMm: number | null) => ({ capMm, derinlikMm: 20, gecis: false, ldOrani: 2.5, disAdayi: null, adet: 4 });
  const oner = (delikler: ReturnType<typeof delik>[], r: number | null, t: OnerilecekTakim[], grup: 'P' | null = 'P', k: KesmeKapsami[] = []) =>
    takimGereksinimleri({ delikler, icRadyusEnKucukMm: r }, t, grup, k);

  test('T11 matkap payı iki yanda 0,05 mm, uçlar dahil; en az farklı üstte, fark yazılır', () => {
    const [g] = oner([delik(8)], null, [takim('a', 7.949), takim('b', 7.95), takim('c', 8), takim('d', 8.05), takim('e', 8.051)]);
    assert.deepEqual(g!.takimlar.map((t) => [t.kod, t.farkMm]), [['c', 0], ['b', -0.05], ['d', 0.05]]);
  });

  test('rafta olmayan tam çaplı matkap, rafta olan 0,05 mm farklıdan sonra gelir', () => {
    const [g] = oner([delik(8)], null, [takim('tam', 8, { raf: 0 }), takim('farkli', 8.05)]);
    assert.deepEqual(g!.takimlar.map((t) => t.kod), ['farkli', 'tam']);
  });

  test('T16 iç köşe R5: en çok Ø10 freze; büyük üstte, rafta olmayan sonda; matkap freze yerine önerilmez', () => {
    const [g] = oner([], 5, [freze('8', 8), freze('10', 10, { raf: 0 }), freze('10,001', 10.001), freze('6', 6), takim('m8', 8)]);
    assert.deepEqual([g!.tur, g!.takimlar.map((t) => [t.kod, t.raf])], ['freze', [['8', 1], ['6', 1], ['10', 0]]]);
  });

  test('freze listesi sınırlı, gösterilmeyen sayılır; iç köşe yoksa freze gereksinimi yok', () => {
    const cok = Array.from({ length: AZAMI_FREZE_ONERISI + 3 }, (_, i) => freze(`f${String(i)}`, 1 + i / 10));
    const [g] = oner([], 5, cok);
    assert.deepEqual([g!.takimlar.length, g!.gosterilmeyen], [AZAMI_FREZE_ONERISI, 3]);
    assert.deepEqual(oner([], null, cok), []);
  });

  test('T17 kartta yazılı malzeme grubu seçileni içermeli; yazılı olmayan işaretiyle gelir; grup seçilmediyse süzülmez ve değer dönmez', () => {
    const t = [takim('pm', 8, { malzemeGruplari: ['P', 'M'] }), takim('k', 8, { malzemeGruplari: ['K'] }), takim('bos', 8, { malzemeGruplari: [] })];
    assert.deepEqual(oner([delik(8)], null, t)[0]!.takimlar.map((x) => [x.kod, x.grupYazili]), [['bos', false], ['pm', true]]);
    const grupsuz = oner([delik(8)], null, t, null, [deger()])[0]!.takimlar;
    assert.deepEqual(grupsuz.map((x) => x.kesme.length), [0, 0, 0]);
  });

  test('çapı okunamayan delik gereksinim kalır, takım önerilmez', () => {
    assert.deepEqual(oner([delik(null)], null, [takim('a', 8)])[0]!.takimlar, []);
  });

  test('T18 aralığı tutan bütün değerler döner, uçlar dahil; başka grup ve sınıf dönmez', () => {
    const k = [deger({ capAlt: 5, capUst: 10, kaynak: '1' }), deger({ capAlt: 8, capUst: 12, kaynak: '2' }), deger({ capAlt: 1, capUst: 8, kaynak: '3' }),
      deger({ capAlt: 8.001, capUst: 20, kaynak: '4' }), deger({ malzemeGrubu: 'M', kaynak: '5' }), deger({ takimSinifi: 'freze', kaynak: '6' }), deger({ takimSinifi: 'rayba', kaynak: '7' })];
    assert.deepEqual(takimKesmeDegerleri(takim('a', 8), 'P', k).map((x) => x.kaynak), ['1', '2', '3']);
  });

  test('T21 devir ve ilerleme hızı: frezede kesici sayısıyla, matkapta devir başına; kesici sayısı yoksa ilerleme hızı null', () => {
    const f = [deger({ takimSinifi: 'freze', ilerleme: 0.1 })];
    const hesap = (t: OnerilecekTakim, k: KesmeKapsami[]) => takimKesmeDegerleri(t, 'P', k).map((x) => [x.devir, x.ilerlemeHizi]);
    assert.deepEqual(hesap(freze('f', 10), f), [[3183, 1273]]);
    assert.deepEqual(hesap(freze('f', 10, { kesiciSayisi: null }), f), [[3183, null]]);
    assert.deepEqual(hesap(takim('m', 10, { kesiciSayisi: 2 }), [deger()]), [[3183, 637]]);
  });
});

describe('kesme değeri aralığı (4967)', () => {
  const g = (capAlt: number | null, capUst: number | null, x: Record<string, unknown> = {}) =>
    ({ id: 1, aktif: true, malzemeGrubu: 'P' as const, takimSinifi: 'matkap' as const, takimMalzemesi: 'hss', isleme: 'kaba', capAlt, capUst, ...x });
  test('uçlar dahildir: 5-10 ile 10-12 kesişir, 10,001-12 kesişmez; içeren ve içerilen aralık da kesişir', () => {
    const satirlar = [g(5, 10)];
    for (const [alt, ust, var_] of [[10, 12, true], [10.001, 12, false], [1, 20, true], [6, 7, true], [1, 4.999, false]] as const) {
      assert.equal(cakisanKesmeSatiri(g(alt, ust), null, satirlar) !== null, var_, `${String(alt)}-${String(ust)}`);
    }
  });
  test('pasif satır, kendisi ve başka kapsam engel değildir', () => {
    assert.equal(cakisanKesmeSatiri(g(5, 10), null, [g(5, 10, { aktif: false })]), null);
    assert.equal(cakisanKesmeSatiri(g(5, 10), 1, [g(5, 10)]), null);
    for (const x of [{ malzemeGrubu: 'M' }, { takimSinifi: 'freze' }, { takimMalzemesi: 'karbur' }, { isleme: 'finis' }]) assert.equal(cakisanKesmeSatiri(g(5, 10), null, [g(5, 10, x)]), null);
  });
});

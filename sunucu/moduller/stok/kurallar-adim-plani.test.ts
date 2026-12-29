import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
  FASON_OLCEK,
  type HamOlayi,
  type HamSatir,
  type ZincirAdimi,
  adetMiktari,
  aileNetleri,
  baslatmaEksikleri,
  birikimliMiktar,
  birimSayisi,
  birimTopla,
  birlestirmeEksikDal,
  bolunmePayi,
  dalliAdimPlani,
  eksilenAdet,
  enAzGeriPayi,
  fasonAdedi,
  fasonGonderimiEksikMi,
  fasonKusurati,
  firmadanCikan,
  gelenBirimi,
  gelenOrani,
  gidisGeriMiktari,
  gkkKararMiktari,
  hamPaylari,
  havuzPayi,
  hurdaDahaCok,
  hurdaliIhtiyac,
  hurdaninGirdisi,
  onuMalzemesiz,
  hurdayiCevir,
  isMalzemesiYeterli,
  istasyondanBeklenen,
  istenecekGirdi,
  kayipMiktari,
  kaynaklardanAl,
  kendiHaldenHurda,
  koduDegisenler,
  kolEksisiUstten,
  mirasGeriPayi,
  mirastanCekilecek,
  oncelikliSec,
  oranliAdet,
  oranliGirdi,
  parcaOncekileri,
  payindanGidenler,
  planPayi,
  rezerveSiniri,
  sartliHareketPaylari,
  satirBasinaTek,
  statuAkisi,
  tamAdetSayisi,
  tasimaKaynagi,
  tasinanAdet,
  uretimAdimPlani,
  yuvarlamaPayi,
} from './kurallar.ts';

describe('stok kuralları (saf)', () => {
  test('94 a koduDegisenler: yalnız kodu değişip açık kalan konum yeniden basılır', () => {
    const k = (id: number, kod: string, aktif = true, satirSayisi = 0) => ({ id, kod, tur: 'raf_gozu' as const, ad: null, bolmeNo: 1, katNo: id, aktif, satirSayisi });
    assert.deepEqual(koduDegisenler([k(1, 'A-01-01'), k(2, 'A-01-02'), k(3, 'A-01-03'), k(4, 'X-01')], [k(1, 'B-01-01', true, 2), k(2, 'B-01-02', false), k(3, 'A-01-03'), k(5, 'Y-01')]),
      [{ konumId: 1, eskiKod: 'A-01-01', yeniKod: 'B-01-01', tur: 'raf_gozu', ad: null, bolmeNo: 1, katNo: 1, satirSayisi: 2 }]);
  });
});

describe('stok kuralları: terminal üretim girişi', () => {
  const hm = { malzemeNo: 1, miktar: '2.5' };
  const plan = (g: Partial<Parameters<typeof uretimAdimPlani>[0]>) => uretimAdimPlani({
    adet: 1000n, ilkAdim: false, sonAdim: false, statuId: null, oncekiStatuId: null, oncekiCiktili: false, cikti: null, girdiler: [], tasinan: hm, ...g,
  });
  test('ilk ara adım taşınanı çevirir, öteki girdiyi sarf eder; son adım taşınanı düşer ve ürün girer; tek adımlı rotada hepsi sarf', () => {
    assert.deepEqual(plan({ adet: 4000n, ilkAdim: true, statuId: 10, girdiler: [hm, { malzemeNo: 2, miktar: '0.3333' }] }),
      { sarflar: [{ malzemeId: 2, statuId: null, miktar: 1334n, birim: '0.3333' }], cevirme: { malzemeId: 1, kaynakStatuId: null, hedefStatuId: 10, miktar: 10000n }, giris: null });
    assert.deepEqual(plan({ adet: 2000n, sonAdim: true, oncekiStatuId: 20 }),
      { sarflar: [{ malzemeId: 1, statuId: 20, miktar: 5000n, tasinan: true }], cevirme: null, giris: { malzemeId: null, miktar: 2000n } });
    assert.deepEqual(plan({ ilkAdim: true, sonAdim: true, girdiler: [hm] }),
      { sarflar: [{ malzemeId: 1, statuId: null, miktar: 2500n }], cevirme: null, giris: { malzemeId: null, miktar: 1000n } });
    assert.equal(plan({ statuId: 20, oncekiStatuId: 20 }).cevirme, null, 'statü değişmeyen ara adım (ek adım) çevirmez');
  });
  test('5072 yuvarlama payı: ayrı yuvarlananların toplamı eksi tek seferdeki ihtiyaç; birimi üç haneye sığan ya da bilinmeyen kalemde sıfır', () => {
    assert.equal(bolunmePayi('1.6666', [2000n, 2000n, 5000n]), 1n);
    assert.equal(bolunmePayi('1.6666', [9000n]), 0n, 'bölünmemiş işin payı yoktur');
    assert.equal(bolunmePayi('5/3', [25000n, 2000n]), 1n);
    assert.equal(bolunmePayi('1.3333', [1000n, 1000n, 1000n]), 2n);
    assert.deepEqual([bolunmePayi('2.5', [2000n, 7000n]), bolunmePayi('6/3', [1000n, 8000n]), bolunmePayi(undefined, [1000n, 8000n])], [0n, 0n, 0n]);
  });
  test('çıktılı adım taşınanı düşer ve çıktı kartını girer; sonraki adım çıktıyı statüsüzden alır', () => {
    assert.deepEqual(plan({ adet: 2000n, oncekiStatuId: 20, cikti: 9 }),
      { sarflar: [{ malzemeId: 1, statuId: 20, miktar: 5000n, tasinan: true }], cevirme: null, giris: { malzemeId: 9, miktar: 2000n } });
    assert.deepEqual(plan({ ilkAdim: true, cikti: 9, girdiler: [hm] }),
      { sarflar: [{ malzemeId: 1, statuId: null, miktar: 2500n }], cevirme: null, giris: { malzemeId: 9, miktar: 1000n } }, 'ilk adım çıktılıysa taşınan girdi olarak düşülür');
    const ym = { malzemeNo: 9, miktar: '1' };
    assert.deepEqual(plan({ statuId: 40, oncekiStatuId: 30, oncekiCiktili: true, tasinan: ym }).cevirme,
      { malzemeId: 9, kaynakStatuId: null, hedefStatuId: 40, miktar: 1000n, tasinan: true });
    assert.deepEqual(plan({ sonAdim: true, oncekiStatuId: 30, oncekiCiktili: true, tasinan: ym }).sarflar, [{ malzemeId: 9, statuId: null, miktar: 1000n, tasinan: true }]);
  });
  // 1348 a: dallı emirde taşıma kaynağı Reçete ve Rota statü kuralıyla aynıdır.
  const z = (opNo: number, onculOpNolari: number[] | null, ek: Partial<ZincirAdimi> = {}): ZincirAdimi => ({ opNo, dal: null, onculOpNolari, girdiler: [], ...ek });
  const g1 = { malzemeNo: 1, miktar: '0.6' }, g2 = { malzemeNo: 2, miktar: '1' };
  test('1348 a taşıma kaynağı: dal başı kendi girdisi, tek öncül devam, birleştirme; ataya giden öncül sayılmaz; listesiz adım null', () => {
    const dalli = [z(10, [], { dal: 'A', girdiler: [g1] }), z(20, [], { dal: 'B', girdiler: [g2] }), z(30, [10, 20]), z(40, [30, 10])];
    assert.deepEqual(tasimaKaynagi(dalli, 10), { tur: 'ilk', girdi: g1 });
    assert.deepEqual(tasimaKaynagi(dalli, 20), { tur: 'ilk', girdi: g2 });
    assert.deepEqual(tasimaKaynagi(dalli, 30), { tur: 'birlesme', opNolari: [10, 20] });
    assert.deepEqual(tasimaKaynagi(dalli, 40), { tur: 'oncul', opNo: 30 }, 'OP10 OP30\'un atası: tek öncül');
    assert.equal(tasimaKaynagi([z(10, null), z(20, null)], 20), null);
    assert.equal(tasimaKaynagi(dalli, 99), null);
    assert.deepEqual(tasimaKaynagi([z(10, [99, 20]), z(20, [])], 10), { tur: 'ilk', girdi: null }, 'bilinmeyen ve sonraki öncül atlanır');
  });
  test('1532 a: dal adımında parça miktarı reçete miktarının çarpana bölünmüşüdür; bölme çarpımdan sonra, yukarı yuvarlı', () => {
    assert.equal(adetMiktari(20000n, '1'), 20000n);
    assert.equal(adetMiktari(20000n, '1', 2), 10000n);
    assert.equal(adetMiktari(30000n, '1', 3), 10000n, '30 parça x 1/3 tam 10');
    assert.equal(adetMiktari(1000n, '1', 3), 334n, 'tek parça yukarı yuvarlanır');
    // 1554 a: önceki adetle birikimli; parça parça sayım toplu sayıma eşittir, onceki 0 iken eski sonuç.
    assert.deepEqual([0n, 1000n, 2000n].map((o) => adetMiktari(1000n, '1', 3, o)), [334n, 333n, 333n], 'üç tek sayım toplam 1000');
    assert.equal(adetMiktari(3000n, '1', 3, 0n), 1000n);
    assert.equal(adetMiktari(1000n, '0.0004', 1, 0n) + adetMiktari(1000n, '0.0004', 1, 1000n), 1n, 'iki parça 0,8 binde: tek yuvarlama');
    assert.equal(adetMiktari(1000n, '1', 3, -5000n), 334n, 'eksi önceki sıfır sayılır');
    assert.deepEqual([0n, 1000n, 2000n].map((o) => birikimliMiktar(1000n, o, '1', undefined, { pay: 1, payda: 2 })), [500n, 500n, 500n]);
    assert.deepEqual([0n, 1000n, 2000n].map((o) => birikimliMiktar(1000n, o, '1', 3, { pay: 1, payda: 2 })), [167n, 167n, 166n], 'oran ve bölen birlikte: toplam 500');
    assert.deepEqual(dalliAdimPlani({
      adet: 20000n, sonAdim: false, statuId: 20, cikti: null, girdiler: [{ malzemeNo: 2, miktar: '1', bolen: 2 }], tasinan: { malzemeNo: 2, miktar: '1', bolen: 2 }, gelenler: [], kaynak: 'ilk',
    }).cevirme, { malzemeId: 2, kaynakStatuId: null, hedefStatuId: 20, miktar: 10000n });
  });
  test('1476-C düğüm: alt parçadan gelen tek öncül montajdır (birleşme); aynı düğümde devam ve düğümsüz emir değişmez', () => {
    const d = (opNo: number, onculler: number[], dugum: string, ek: Partial<ZincirAdimi> = {}) => z(opNo, onculler, { dugum, ...ek });
    const emir = [d(1010, [], '0.1', { dal: 'K1', girdiler: [g2] }), d(1020, [1010], '0.1', { dal: 'K1' }), d(10, [1020], '0', { girdiler: [g1] }), d(20, [10], '0')];
    assert.deepEqual(tasimaKaynagi(emir, 1010), { tur: 'ilk', girdi: g2 });
    assert.deepEqual(tasimaKaynagi(emir, 1020), { tur: 'oncul', opNo: 1010 });
    assert.deepEqual(tasimaKaynagi(emir, 10), { tur: 'birlesme', opNolari: [1020] }, 'kendi girdisi olsa da alt parçayı tüketir');
    assert.deepEqual(tasimaKaynagi(emir, 20), { tur: 'oncul', opNo: 10 });
    const dugumsuz = emir.map(({ dugum: _d, ...a }) => a);
    assert.deepEqual(tasimaKaynagi(dugumsuz, 10), { tur: 'ilk', girdi: g1 }, 'düğümsüz dallı emirde eski kural');
  });
  test('1348 a çatal: kendi girdisiyle başka dala geçen kendi girdisini taşır; aynı öncülü devralan ikinci dal taşımasızdır', () => {
    const catal = [z(10, [], { girdiler: [g1] }), z(20, [10], { dal: 'A' }), z(30, [10], { dal: 'B', girdiler: [g2] }), z(40, [10], { dal: 'C' }), z(50, [20, 30, 40])];
    assert.deepEqual(tasimaKaynagi(catal, 20), { tur: 'oncul', opNo: 10 });
    assert.deepEqual(tasimaKaynagi(catal, 30), { tur: 'ilk', girdi: g2 });
    assert.deepEqual(tasimaKaynagi(catal, 40), { tur: 'yok' }, 'OP10 parçası bir kez devralınır');
    assert.deepEqual(tasimaKaynagi([z(10, [], { girdiler: [g1] }), z(20, [10], { girdiler: [g2] })], 20), { tur: 'oncul', opNo: 10 }, 'aynı dalda ara girdi taşınanı değiştirmez');
  });
  test('1348 a dallı plan: devam çevirir, birleştirme gelenleri tüketip ürünü adım statüsüne girer, dal başı girdisini çevirir', () => {
    const dp = (g: Partial<Parameters<typeof dalliAdimPlani>[0]>) => dalliAdimPlani({
      adet: 10000n, sonAdim: false, statuId: 30, cikti: null, girdiler: [], tasinan: { malzemeNo: 9, miktar: '1' }, gelenler: [], kaynak: 'birlesme', ...g,
    });
    const gelenler = [{ malzemeId: 1, statuId: 10, miktar: '0.6' }, { malzemeId: 2, statuId: 20, miktar: '1' }];
    assert.deepEqual(dp({ gelenler, girdiler: [{ malzemeNo: 5, miktar: '2' }] }), {
      sarflar: [{ malzemeId: 5, statuId: null, miktar: 20000n }, { malzemeId: 1, statuId: 10, miktar: 6000n, tasinan: true }, { malzemeId: 2, statuId: 20, miktar: 10000n, tasinan: true }],
      cevirme: null, giris: { malzemeId: 9, miktar: 10000n, statuId: 30 },
    });
    assert.deepEqual(dp({ gelenler: [gelenler[0]!, { ...gelenler[1]!, oran: { pay: 2, payda: 1 } }] }).sarflar.map((x) => x.miktar), [6000n, 20000n], '1360: çarpan 2 dal iki parça verir');
    assert.deepEqual(oranliAdet(10000n, { pay: 1, payda: 3 }), 3333n, 'bindelik adet aşağı yuvarlanır');
    assert.deepEqual(gelenOrani({ adetCarpani: null }, {}), { pay: 1, payda: 1 });
    assert.deepEqual(dp({ gelenler, sonAdim: true }).giris, { malzemeId: null, miktar: 10000n }, 'son adım birleştirmesi ürünü statüsüz girer');
    assert.deepEqual(dp({ gelenler, cikti: 7 }).giris, { malzemeId: 7, miktar: 10000n }, 'çıktılı birleştirme çıktıyı girer');
    assert.deepEqual(dp({ kaynak: 'oncul', gelenler: [gelenler[0]!], tasinan: g1 }),
      { sarflar: [], cevirme: { malzemeId: 1, kaynakStatuId: 10, hedefStatuId: 30, miktar: 6000n, tasinan: true }, giris: null });
    assert.deepEqual(dp({ kaynak: 'ilk', tasinan: g2, girdiler: [g2] }),
      { sarflar: [], cevirme: { malzemeId: 2, kaynakStatuId: null, hedefStatuId: 30, miktar: 10000n }, giris: null });
    assert.deepEqual(dp({ kaynak: 'oncul', gelenler: [gelenler[0]!], tasinan: g1, sonAdim: true }),
      { sarflar: [{ malzemeId: 1, statuId: 10, miktar: 6000n, tasinan: true }], cevirme: null, giris: { malzemeId: null, miktar: 10000n } });
  });
  test('kaynaklardan sırayla alınır; yetmezse bulunan kadarı', () => {
    assert.deepEqual(kaynaklardanAl([{ serbest: '1.5' }, { serbest: '0' }, { serbest: '4' }], 3000n).map((x) => x.miktar), [1500n, 1500n]);
    assert.deepEqual(kaynaklardanAl([{ serbest: '1' }], 3000n).map((x) => x.miktar), [1000n]);
    assert.deepEqual([rezerveSiniri(10000n, 0n, 4000n), rezerveSiniri(10000n, 7500n, 4000n), rezerveSiniri(10000n, 12000n, 4000n)], [4000n, 2500n, 0n], 'başka emre ayrılan kullanılmaz');
  });
  test('kart #1289 başlatma eksikleri: istasyonda bir adetlik girdi yoksa eksik; istenecek emrin bütün adedinden istasyondakini çıkarır', () => {
    const girdiler = [{ malzemeNo: 1, miktar: '2.5' }, { malzemeNo: 2, miktar: '0.1' }, { malzemeNo: 2, miktar: '0.1' }, { malzemeNo: 3, miktar: '1' }];
    assert.deepEqual(baslatmaEksikleri(girdiler, new Map([[1, 1000n], [2, 200n]]), 10000n), [{ malzemeId: 1, gereken: 2500n, istasyonda: 1000n, istenecek: 24000n }, { malzemeId: 3, gereken: 1000n, istasyonda: 0n, istenecek: 10000n }]);
    assert.deepEqual(baslatmaEksikleri(girdiler, new Map([[1, 2500n], [2, 200n], [3, 1000n]]), 10000n), [], 'bir adetlik varsa başlar');
    assert.deepEqual(baslatmaEksikleri([], new Map(), 10000n), []);
  });
  test('4675 istasyondanBeklenen: elle verilen sayımın payıyla düşülür; önce ihtiyacın geri kalanı istasyondan, tükenen elle verilen düşülmez', () => {
    const b = (istenen: bigint, elle: bigint, ek: Partial<{ ihtiyac: bigint | null; cekilen: bigint; sayilan: bigint }> = {}) =>
      istasyondanBeklenen(istenen, { elle, ihtiyac: 104000n, cekilen: 0n, ...ek });
    assert.deepEqual([istasyondanBeklenen(1000n, undefined), b(1000n, 0n)], [1000n, 1000n], 'elle verilen yok: bugünkü davranış');
    assert.deepEqual([b(1000n, 104000n), b(104000n, 104000n)], [0n, 0n], 'bütün emir elle verildi: istasyondan beklenmez');
    assert.deepEqual([b(1000n, 50000n), b(104000n, 50000n)], [1000n, 54000n], '50/104: 54 istasyondan beklenir ve ilk parça ondandır');
    assert.equal(b(50000n, 50000n, { cekilen: 54000n, sayilan: 54000n }), 0n, '54 istasyondan sayıldı: kalan 50 elle verilenden');
    assert.equal(b(1000n, 104000n, { cekilen: 0n, sayilan: 104000n }), 1000n, 'elle verilenin hepsi sayıldı: fazlası istasyondan');
    assert.equal(b(5000n, 104000n, { cekilen: 0n, sayilan: 102000n }), 3000n, '2 kaldı: 5 parçanın 3 parçası istasyondan');
    assert.equal(b(1000n, 104000n, { ihtiyac: null }), 1000n, 'ihtiyaç okunamadı: elle verilen düşülmez');
    for (const elle of [0n, 3000n, 10000n, 12000n]) for (let sayilan = 0n; sayilan < 10000n; sayilan += 1000n) {
      const kota = elle >= 10000n ? 0n : 10000n - elle;
      const cekilen = sayilan < kota ? sayilan : kota;
      assert.equal(istasyondanBeklenen(1000n, { elle, ihtiyac: 10000n, cekilen, sayilan }), 1000n - havuzPayi({ q: 1000n, kota, cekilen, elleGecen: elle, sayilanOnce: sayilan }), `elle ${elle}, sayılan ${sayilan}`);
    }
    // İhtiyaçtan fazla verildi ve havuza başka statüden 6 döndü: sayımın kotası eksiye inmez, dönen 6 istasyondan beklenir.
    const fazla = { elle: 12000n, ihtiyac: 10000n, cekilen: -6000n, sayilan: 0n };
    assert.equal(istasyondanBeklenen(10000n, fazla), 10000n - havuzPayi({ q: 10000n, kota: 0n, cekilen: -6000n, elleGecen: 12000n, sayilanOnce: 0n }));
    assert.equal(istasyondanBeklenen(10000n, fazla), 6000n);
  });
  test('4675 statuAkisi: önceki adımın statüsüne net giren ve sonraki adımlara net çıkan; geri çevrilen giriş çekiş, elle verilen çıkış değildir', () => {
    const a = (tur: 'transfer' | 'cikis', kaynakStatuId: number | null, hedefStatuId: number | null, miktar: bigint, elle = false) => ({ tur, kaynakStatuId, hedefStatuId, miktar, elle });
    assert.deepEqual(statuAkisi([a('transfer', null, 10, 8n), a('transfer', 10, null, 2n)], 10), { giren: 6n, cekilen: 0n });
    assert.deepEqual(statuAkisi([a('transfer', null, 10, 8n), a('transfer', 10, 20, 5n), a('transfer', 20, 10, 1n), a('cikis', 10, null, 1n), a('cikis', null, null, 4n, true)], 10), { giren: 8n, cekilen: 5n });
    const v = { elle: 10000n, ihtiyac: 10000n, cekilen: 0n };
    assert.deepEqual([istasyondanBeklenen(1000n, { ...v, giren: 0n }), istasyondanBeklenen(1000n, { ...v, giren: 10000n })], [0n, 1000n], 'statüde duran parça istasyondan beklenir');
  });
  test('4675 başlatma eksikleri: elle verilenin karşıladığı girdi eksik değildir; kısmi verilende ve ihtiyacı okunamayanda eksiktir', () => {
    const girdiler = [{ malzemeNo: 1, miktar: '1' }, { malzemeNo: 2, miktar: '1' }];
    const v = (elle: bigint, ihtiyac: bigint | null = 104000n) => ({ elle, ihtiyac, cekilen: 0n });
    const eksik = (m: ReadonlyMap<number, ReturnType<typeof v>>) => baslatmaEksikleri(girdiler, new Map([[2, 1000n]]), 104000n, undefined, m).map((x) => x.malzemeId);
    assert.deepEqual(eksik(new Map([[1, v(104000n)]])), []);
    assert.deepEqual(eksik(new Map([[1, v(50000n)]])), [1]);
    assert.deepEqual(eksik(new Map([[1, v(104000n, null)]])), [1]);
    assert.deepEqual(eksik(new Map([[2, v(104000n)]])), [1], 'başka malzemenin elle verileni sayılmaz');
  });
  test('başlatma eksiğinde istenecek reçete miktarının dört ondalığıyla hesaplanır, tek adet önce yuvarlanmaz', () => {
    assert.deepEqual(baslatmaEksikleri([{ malzemeNo: 1, miktar: '0.0004' }], new Map(), 1000000n).map((x) => x.istenecek), [400n], '1000 adet x 0,0004 = 0,4');
    assert.deepEqual(baslatmaEksikleri([{ malzemeNo: 1, miktar: '0.0015' }], new Map(), 100000n).map((x) => x.istenecek), [150n], '100 adet x 0,0015 = 0,15');
    assert.deepEqual(baslatmaEksikleri([{ malzemeNo: 1, miktar: '0.0003' }, { malzemeNo: 1, miktar: '0.0003' }], new Map(), 1000000n).map((x) => x.istenecek), [600n], 'önce toplanır');
    assert.deepEqual(baslatmaEksikleri([{ malzemeNo: 1, miktar: '0.0004' }], new Map(), 1500n).map((x) => x.istenecek), [1n], 'stoğun üç ondalığına yukarı');
  });

  test('STK-F1 fason gönderimi eksik mi: beklenenden az taşındıysa eksik; tam ya da fazla taşıma ve sıfır beklenen eksik değil', () => {
    assert.equal(fasonGonderimiEksikMi(9000n, 7000n), true);
    assert.equal(fasonGonderimiEksikMi(9000n, 0n), true);
    assert.equal(fasonGonderimiEksikMi(9000n, 9000n), false);
    assert.equal(fasonGonderimiEksikMi(9000n, 10000n), false);
    assert.equal(fasonGonderimiEksikMi(0n, 0n), false);
  });
});

describe('4772: iş malzemesi istenemez iletisi', () => {
  test('kalan 0 ile karşılanmış kalan ayrı söylenir; ikisi de hurda için genel isteği gösterir', () => {
    assert.match(isMalzemesiYeterli(0, false), /^Bu adımda işlenecek parça kalmadı\. Hurda yerine .*Malzeme iste/);
    assert.match(isMalzemesiYeterli(3, false), /^Kalan iş için istasyonda yeterli var\. Hurda yerine/);
    assert.match(isMalzemesiYeterli(3, true), /^Kalan işin malzemesi emre verilmiş ya da istasyonda; istek gerekmez\./);
    assert.match(isMalzemesiYeterli(3, true, true), /^Kalan işin malzemesi yolda; .*teslim alın\.$/);
    assert.match(isMalzemesiYeterli(0, false, true), /^Bu adımda işlenecek parça kalmadı/);
  });
  test('4868: istenecek miktar gerekenden istasyondaki, emre verilen ve yolda olan düşülerek bulunur, sıfırın altına inmez', () => {
    const m = { gereken: '40', istasyonda: '10' };
    assert.deepEqual(istenecekGirdi(m), { miktar: 30_000n, yoldaKarsiliyor: false });
    assert.deepEqual(istenecekGirdi({ ...m, yolda: '15.000' }), { miktar: 15_000n, yoldaKarsiliyor: false });
    assert.deepEqual(istenecekGirdi({ ...m, emreVerilen: '5', yolda: '15' }), { miktar: 10_000n, yoldaKarsiliyor: false });
    for (const yolda of ['30', '42']) assert.deepEqual(istenecekGirdi({ ...m, yolda }), { miktar: 0n, yoldaKarsiliyor: true });
    assert.deepEqual(istenecekGirdi({ ...m, istasyonda: '40', yolda: '5' }), { miktar: 0n, yoldaKarsiliyor: false }, 'eldeki yetiyorsa yoldaki sebep değildir');
  });
});

describe('fason gidişinde taşınan adet (4000 R1)', () => {
  test('tam taşımada yukarı yuvarlanan birimde eksik adet çıkmaz; kısmi taşıma karşılanan tam adedi verir', () => {
    for (const birim of ['0.3333', '0.0005', '1', '2.5']) assert.equal(tasinanAdet(adetMiktari(3000n, birim), 3, birim), 3, birim);
    assert.equal(tasinanAdet(2000n, 3, '1'), 2);
    assert.equal(tasinanAdet(0n, 3, '1'), 0);
    assert.equal(tasinanAdet(adetMiktari(1000n, '0.3333'), 3, '0.3333'), 1);
    assert.equal(tasinanAdet(adetMiktari(1000n, '0.3333') - 1n, 3, '0.3333'), 0);
  });
});

describe('5027: kesirli birimde parça parça fason (saf)', () => {
  const B = '0.3333';
  const adet = (n: number): bigint => BigInt(n) * 1000n;

  test('yuvarlama payı: hareket başına bir binde, en çok yarım parça; üç haneli birimde ve hareketsiz sıfır', () => {
    assert.equal(yuvarlamaPayi(B, 3), 3n);
    assert.equal(yuvarlamaPayi('0.0127', 50), 6n);
    for (const birim of ['0.333', '1', '5', '0']) assert.equal(yuvarlamaPayi(birim, 9), 0n, birim);
    assert.equal(yuvarlamaPayi(B, 0), 0n);
  });

  test('tam adet: pay içindeki eksik parçayı düşürmez, bir gram fazlası ve gerçekten eksik parça düşürür', () => {
    assert.equal(tamAdetSayisi(1666n, B), 4n);
    assert.equal(tamAdetSayisi(1666n, B, 3), 5n);
    assert.equal(tamAdetSayisi(1663n, B, 3), 4n);
    assert.equal(tamAdetSayisi(2667n, B, 20), 8n);
    assert.equal(tamAdetSayisi(4999n, '5', 20), 0n);
    assert.equal(tamAdetSayisi(0n, B, 20), 0n);
  });

  test('5057: aynı karttaki dalların birimi kesirle toplanır; yuvarlama birikmez', () => {
    assert.equal(birimTopla('0.3333', '12.75'), '13.0833');
    assert.equal(birimTopla('2.0000/3', '1.0000/3'), '1.0000');
    assert.equal(adetMiktari(90000n, birimTopla('2.0000/3', '1')), 150000n);
  });

  test('5057: eksik dal iletisi en az daldaki adedi önerir; hiç parça yoksa önermez', () => {
    assert.match(birlestirmeEksikDal(9, [{ opNo: 10, giden: 7 }, { opNo: 20, giden: 6 }]), /OP 10: stokta 7 adetlik parça var; OP 20: stokta 6 adetlik parça var\. Gidiş yazılmadı; 6 adet gönderin/);
    assert.match(birlestirmeEksikDal(9, [{ opNo: 20, giden: 0 }]), /Gidiş yazılmadı; eksik parçanın sayımını ve yerini düzeltin\.$/);
  });

  test('taşınan adet: ikinci gidişin miktarı toplamın farkıdır, taşınmayan parça çıkmaz; hiç taşınmayan sıfırdır', () => {
    assert.equal(tasinanAdet(1666n, 5, B), 4);
    assert.equal(tasinanAdet(1666n, 5, B, adet(4)), 5);
    assert.equal(tasinanAdet(1665n, 5, B, adet(4)), 4);
    assert.equal(tasinanAdet(1665n, 5, B, adet(4), 1), 5);
    assert.equal(tasinanAdet(1333n, 5, B, adet(4), 3), 4);
    assert.equal(tasinanAdet(0n, 5, '0.0005', 0n, 9), 0);
  });

  test('kayıp aşağı yuvarlanır; toplamı tek seferdekine eşittir ve sağlama yetecek miktarı bırakır', () => {
    assert.equal(kayipMiktari(adet(1), B), 333n);
    assert.equal(kayipMiktari(adet(1), B, adet(3)), 334n);
    for (const birim of [B, '0.0333', '2.3456', '1']) {
      const tekTek = [0, 1, 2, 3].reduce((t, i) => t + kayipMiktari(adet(1), birim, adet(i)), 0n);
      assert.equal(tekTek, kayipMiktari(adet(4), birim), birim);
      for (let n = 0; n <= 9; n += 1) assert.ok(adetMiktari(adet(9), birim) - kayipMiktari(adet(n), birim) >= adetMiktari(adet(9 - n), birim), `${birim} ${String(n)}`);
    }
  });

  test('firmadan çıkan: gereken yoksa olan; son parçada yalnız pay kadar artan da çıkar', () => {
    const g = { gereken: 1666n, birim: B, hareket: 2, sonu: true };
    assert.equal(firmadanCikan({ ...g, firmada: 1665n }), 1665n);
    assert.equal(firmadanCikan({ ...g, firmada: 1668n }), 1668n);
    assert.equal(firmadanCikan({ ...g, firmada: 1669n }), 1666n);
    assert.equal(firmadanCikan({ ...g, firmada: 1668n, sonu: false }), 1666n);
    assert.equal(firmadanCikan({ ...g, firmada: -5n }), 0n);
  });

  test('fason adedi: tek dönüşte ve ayrı ayrı yuvarlanmış kararlarda parça düşmez; eksik parça sayılmaz; küsurat parça değildir', () => {
    const olcek = adetMiktari(FASON_OLCEK, B);
    assert.equal(fasonAdedi(3000n, olcek), 9);
    assert.equal(fasonAdedi(333_300n, olcek), 1000);
    assert.equal(fasonAdedi(2998n, olcek), 9);
    assert.equal(fasonAdedi(2900n, olcek), 8);
    assert.equal(fasonAdedi(0n, olcek), 0);
    assert.equal(fasonAdedi(3000n, null), null);
    assert.equal(fasonAdedi(4999n, adetMiktari(FASON_OLCEK, '5')), 0);
    assert.equal(fasonKusurati(1n, olcek), true);
    assert.equal(fasonKusurati(333n, olcek), false);
    assert.equal(fasonKusurati(0n, olcek), false);
    assert.equal(fasonKusurati(1n, adetMiktari(FASON_OLCEK, '5')), false);
  });

  test('GKK kararı: hangi dönüş ve karar sırası olursa olsun kabul edilen adet sonraki adımın istediğinden eksik gelmez', () => {
    for (const birim of [B, '0.0333', '2.3456', '0.0127', '5']) for (const ilk of [2, 4, 7]) for (const redIlk of [0, 1, 2]) for (const redSon of [0, 1, 2]) for (const acik of [false, true]) {
      const olcekli = adetMiktari(FASON_OLCEK, birim);
      const d = { bekleyen: 0n, kabul: 0n, red: 0n, bekleyenAdet: 0, kabulAdet: 0 };
      const karar = (red: boolean, n: number, gelecekVar: boolean): void => {
        if (n === 0) return;
        assert.equal(fasonAdedi(d.bekleyen, olcekli), d.bekleyenAdet, `${birim} bekleyen`);
        const m = gkkKararMiktari({ red, adet: n, bekleyenAdet: d.bekleyenAdet, bekleyen: d.bekleyen, kabul: d.kabul, oncekiRed: d.red, olcekli, gelecekVar });
        d.bekleyen -= m;
        d.bekleyenAdet -= n;
        if (red) d.red += m;
        else { d.kabul += m; d.kabulAdet += n; }
      };
      const gelen = (n: number, once: number): void => { d.bekleyen += adetMiktari(adet(n), birim, 1, adet(once)); d.bekleyenAdet += n; };
      gelen(ilk, 0);
      karar(true, redIlk, true);
      karar(false, ilk - redIlk, true);
      gelen(9 - ilk, ilk);
      karar(false, 9 - ilk - redSon, acik);
      karar(true, redSon, acik);
      const ad = `${birim} ${String(ilk)}/${String(redIlk)}/${String(redSon)}/${String(acik)}`;
      assert.ok(d.bekleyen === 0n || (acik && fasonKusurati(d.bekleyen, olcekli)), ad);
      assert.equal(fasonAdedi(d.red, olcekli), redIlk + redSon, ad);
      assert.equal(d.kabulAdet, 9 - redIlk - redSon, ad);
      const fark = d.kabul - adetMiktari(adet(d.kabulAdet), birim);
      assert.ok(fark >= 0n && fark <= 1n, `${ad}: ${String(fark)}`);
    }
  });

  test('GKK kararı: tek tek red küçük birimde de adet düşürmez; bekleyen her karardan sonra doğru', () => {
    for (const birim of [B, '0.0333', '0.0127', '0.0031']) for (const gelen of [9, 20]) {
      const olcekli = adetMiktari(FASON_OLCEK, birim);
      let bekleyen = adetMiktari(adet(gelen), birim);
      let red = 0n;
      for (let i = 1; i < gelen; i += 1) {
        const m = gkkKararMiktari({ red: true, adet: 1, bekleyenAdet: gelen - i + 1, bekleyen, kabul: 0n, oncekiRed: red, olcekli, gelecekVar: true });
        bekleyen -= m;
        red += m;
        assert.deepEqual([fasonAdedi(red, olcekli), fasonAdedi(bekleyen, olcekli)], [i, gelen - i], `${birim} ${String(gelen)}/${String(i)}`);
      }
    }
  });

  test('GKK kabulü önceki kabulün yuvarlama fazlasını ya da eksiğini kapatır; bir parçalık farkı kendine saymaz', () => {
    const g = { red: false, adet: 2, bekleyenAdet: 5, bekleyen: 1667n, oncekiRed: 0n, olcekli: adetMiktari(FASON_OLCEK, B), gelecekVar: false };
    assert.equal(gkkKararMiktari({ ...g, kabul: 1000n }), 667n);
    assert.equal(gkkKararMiktari({ ...g, kabul: 1001n }), 666n);
    assert.equal(gkkKararMiktari({ ...g, kabul: 999n }), 668n);
    assert.equal(gkkKararMiktari({ ...g, kabul: 1200n }), 667n);
  });

  test('gidiş düzeltmesi: pay içinde eksik taşınmış gidiş tam sayılır, taşınandan fazlası geri gelmez', () => {
    const g = { oncekiKayit: 1667n, yeniKayit: 0n, duzeltilen: 1667n };
    assert.equal(gidisGeriMiktari({ ...g, tasinan: 1666n, pay: 2n }), 1666n);
    assert.equal(gidisGeriMiktari({ oncekiKayit: 1667n, yeniKayit: 1000n, duzeltilen: 667n, tasinan: 1666n, pay: 2n }), 667n);
    assert.equal(gidisGeriMiktari({ oncekiKayit: 1667n, yeniKayit: 1000n, duzeltilen: 667n, tasinan: 1333n, pay: 2n }), 333n);
  });
});

describe('dal çarpanlı fason birimi (5064)', () => {
  const B = gelenBirimi('2.0000', 3, undefined);
  const adet = (n: number, birim = B): bigint => adetMiktari(BigInt(n) * 1000n, birim);
  test('birim tam çıkıyorsa düz sayı, çıkmıyorsa kesirdir; oran da çarpılır', () => {
    assert.deepEqual([gelenBirimi('2.0000', 1, undefined), gelenBirimi('3.0000', 3, undefined), B], ['2.0000', '1.0000', '2.0000/3']);
    assert.deepEqual([gelenBirimi('2.0000', 3, { pay: 3, payda: 1 }), gelenBirimi('5.0000', undefined, { pay: 1, payda: 3 })], ['2.0000', '5.0000/3']);
    assert.deepEqual([birimSayisi('2.5'), birimSayisi('2.0000/4')], [2.5, 0.5]);
  });
  test('90 parça tam 60 kg eder; parça parça da toplamı aşmaz', () => {
    assert.equal(adet(90), 60000n);
    assert.equal(adet(40) + adetMiktari(50000n, B, 1, 40000n), 60000n);
    assert.equal(tasinanAdet(60000n, 90, B), 90);
    assert.equal(tamAdetSayisi(60000n, B), 90n);
    assert.equal(tamAdetSayisi(59999n, B), 89n);
    assert.equal(kayipMiktari(90000n, B), 60000n);
  });
  test('yuvarlanmış kalan, hareket sayısı kadar payla tam adet sayılır; tam bölünen kesirde pay yoktur', () => {
    assert.deepEqual([tamAdetSayisi(1999n, B), tamAdetSayisi(1999n, B, 1), tamAdetSayisi(1665n, B, 20)], [2n, 3n, 2n]);
    assert.equal(tamAdetSayisi(1999n, '2.0000/2', 5), 1n);
  });
  test('sayım planının payı: kesirli birimde bindelik adet yuvarlaması kadar geniş, düz birimde yuvarlama payı', () => {
    assert.equal(planPayi('2', 5), yuvarlamaPayi('2', 5));
    assert.equal(planPayi(B, 1), yuvarlamaPayi(B, 1) + 3n);
  });
});

describe('dalda değişen çarpanın girdisi (5065)', () => {
  test('oran birse girdi aynen kalır; değişince miktar payla çarpılır, payda bölene geçer', () => {
    assert.deepEqual(oranliGirdi({ miktar: '5', bolen: 3 }, { pay: 2, payda: 2 }), { miktar: '5', bolen: 3 });
    assert.deepEqual(oranliGirdi({ miktar: '5' }, { pay: 1, payda: 1 }), { miktar: '5' });
    assert.deepEqual(oranliGirdi({ miktar: '5', bolen: 3 }, { pay: 3, payda: 1 }), { miktar: '15.0000', bolen: 3 });
    assert.deepEqual(oranliGirdi({ miktar: '0.3333' }, { pay: 1, payda: 3 }), { miktar: '0.3333', bolen: 3 });
  });
});

test('4865: doğrudan hurda gelen payı aşan kadar sayılmış parçadan gider; kalan ihtiyacı ve hurdayı aşmaz', () => {
  assert.deepEqual([kendiHaldenHurda(2n, 2n, 3n), kendiHaldenHurda(2n, 2n, 2n), kendiHaldenHurda(3n, 3n, 1n), kendiHaldenHurda(3n, 1n, 1n)], [0n, 0n, 2n, 1n]);
  assert.deepEqual([kendiHaldenHurda(2n, 2n, 0n), kendiHaldenHurda(2n, 2n, -1n), kendiHaldenHurda(2n, 0n, 0n)], [2n, 2n, 0n]);
});

describe('4866: hamPaylari', () => {
  const satir = (anahtar: string, miktar: bigint, netler: [number, bigint][], sahibi: number | null = null): HamSatir => ({ anahtar, yer: anahtar, kullanilir: true, miktar, sahibi, netler: new Map(netler) });
  const kalite = (ad: string, miktar: bigint, netler: [number, bigint][], kullanilir = true): HamSatir => ({ ...satir(ad, miktar, netler), yer: 'x', kullanilir });
  const bol = (satirlar: HamSatir[], ihtiyac: [number, bigint | null][] = []) => [...hamPaylari(satirlar, new Map(ihtiyac))].map(([a, x]) => [a, [...x.paylar], x.ortak]);
  test('pay getirilen eksi harcanandır; kalan ihtiyacı aşan ortaktır, ihtiyacı bilinmeyende sınır yoktur', () => {
    assert.deepEqual(bol([satir('x', 9n, [[1, 4n]])], [[1, 4n]]), [['x', [[1, 4n]], 5n]]);
    assert.deepEqual(bol([satir('x', 10n, [[1, 10n]])], [[1, 4n]]), [['x', [[1, 4n]], 6n]]);
    assert.deepEqual(bol([satir('x', 10n, [[1, 10n]])], [[1, null]]), [['x', [[1, 10n]], 0n]]);
    assert.deepEqual(bol([satir('x', 10n, [[1, 10n]])], [[1, 0n]]), [['x', [], 10n]]);
  });
  test('sınır satırlara bir kez dağılır; işin kendi lotu ihtiyacını önce karşılar', () => {
    assert.deepEqual(bol([satir('x', 4n, [[1, 4n]]), satir('y', 4n, [[1, 4n]])], [[1, 6n]]), [['x', [[1, 4n]], 0n], ['y', [[1, 2n]], 2n]]);
    assert.deepEqual(bol([satir('x', 4n, [[1, 4n]]), satir('y', 3n, [], 1)], [[1, 4n]]), [['x', [[1, 1n]], 3n], ['y', [[1, 3n]], 0n]]);
  });
  test('paylar duranı aşarsa eski iş önce alır; eksiye düşmüş işin payı yoktur', () => {
    assert.deepEqual(bol([satir('x', 1n, [[1, 4n], [2, -3n]])]), [['x', [[1, 1n]], 0n]]);
    assert.deepEqual(bol([satir('x', 5n, [[7, 4n], [3, 4n], [9, -3n]])]), [['x', [[3, 4n], [7, 1n]], 0n]]);
    assert.deepEqual(bol([satir('x', -2n, [[1, 4n]])]), [['x', [], 0n]]);
  });
  test('kaliteyi emirsiz karar değiştirdiyse pay partinin öteki kalitesinden alınır', () => {
    assert.deepEqual(bol([kalite('serbest', 0n, [[1, 4n]]), kalite('sartli', 4n, [])]), [['serbest', [], 0n], ['sartli', [[1, 4n]], 0n]]);
    // Karardan sonra harcanan yeni kalitede eksidir; kalan 2'dir. Kendi neti olan iş önce alır.
    assert.deepEqual(bol([kalite('serbest', 0n, [[1, 4n]]), kalite('sartli', 5n, [[1, -2n], [2, 3n]])]), [['serbest', [], 0n], ['sartli', [[2, 3n], [1, 2n]], 0n]]);
    assert.deepEqual(bol([kalite('serbest', 1n, [[1, 4n]]), kalite('sartli', 6n, [])], [[1, 3n]]), [['serbest', [[1, 1n]], 0n], ['sartli', [[1, 2n]], 4n]]);
  });
  test('red ve karar bekleyen satır kendi netini tutar; ihtiyacı karşılamaz ve kullanılabilir satıra pay taşımaz', () => {
    assert.deepEqual(bol([kalite('red', 4n, [[1, 4n]], false), kalite('serbest', 9n, [[1, 4n]])], [[1, 4n]]), [['red', [[1, 4n]], 0n], ['serbest', [[1, 4n]], 5n]]);
    assert.deepEqual(bol([kalite('red', 4n, [[1, 4n]], false), kalite('serbest', 9n, [])]), [['red', [[1, 4n]], 0n], ['serbest', [], 9n]]);
  });
  test('rastgele hareketlerde paylar ile ortağın toplamı duran kadardır, hiçbiri eksi değildir', () => {
    let tohum = 4866;
    const sayi = (n: number): number => { tohum = (tohum * 1103515245 + 12345) % 2147483648; return tohum % n; };
    const miktar = new Map([['x', 0n], ['y', 0n]]);
    const netler = new Map([['x', new Map<number, bigint>()], ['y', new Map<number, bigint>()]]);
    for (let i = 0; i < 200; i += 1) {
      const [yer, emir, m] = [sayi(2) === 0 ? 'x' : 'y', sayi(4), BigInt(sayi(9) - 4)];
      if (miktar.get(yer)! + m < 0n) continue;
      miktar.set(yer, miktar.get(yer)! + m);
      if (emir > 0) netler.get(yer)!.set(emir, (netler.get(yer)!.get(emir) ?? 0n) + m);
      const l = hamPaylari(['x', 'y'].map((a) => ({ anahtar: a, yer: 'x', kullanilir: true, miktar: miktar.get(a)!, sahibi: null, netler: netler.get(a)! })), new Map([[1, 5n], [2, null], [3, 2n]]));
      for (const [a, p] of l) {
        const paylar = [...p.paylar.values()];
        assert.equal(paylar.reduce((t, x) => t + x, p.ortak), miktar.get(a));
        assert.ok([...paylar, p.ortak].every((x) => x >= 0n));
      }
      assert.ok([...l.values()].reduce((t, p) => t + (p.paylar.get(3) ?? 0n), 0n) <= 2n);
    }
  });
});

describe('5283: payindanGidenler', () => {
  type O = [is: number | null, miktar: bigint, tur?: HamOlayi['tur'] | 'sarf', kalite?: string, oteki?: number];
  const olay = ([is, miktar, tur = miktar < 0n ? 'giden' : 'gelen', kalite = 'serbest', oteki = -1]: O): HamOlayi => (
    { is, miktar, kalite, oteki: oteki === -1 ? null : oteki, tur: tur === 'sarf' ? 'giden' : tur, sarf: tur === 'sarf' || tur === 'borc' || tur === 'donen' });
  const giden = (olaylar: O[], ihtiyac: [number, bigint | null][] = []) => payindanGidenler(olaylar.map(olay), new Map(ihtiyac)).map((x) => [x.is, x.kalite, x.miktar]);
  // Düzeltilmiş payı kalan işler.
  const kalanlar = (olaylar: O[], ihtiyac: [number, bigint | null][] = []): Record<string, bigint> => {
    const netler = new Map<number, bigint>();
    for (const [is, x] of [...olaylar, ...giden(olaylar, ihtiyac).map(([is, , x]) => [is, x])] as [number | null, bigint][]) if (is !== null) netler.set(is, (netler.get(is) ?? 0n) + x);
    return Object.fromEntries([...netler].filter(([, x]) => x !== 0n).map(([is, x]) => [String(is), x]));
  };
  test('işin kendi götürdüğü ve ortaktan giden başkasının payına dokunmaz', () => {
    assert.deepEqual(giden([[1, 4n], [1, -4n]]), []);
    assert.deepEqual(giden([[1, 4n], [null, 5n], [null, -5n]]), []);
    assert.deepEqual(giden([[1, 4n], [2, 3n], [2, -3n]]), []);
  });
  test('işsiz ya da başka iş adına giden, payın sahibinden düşer; götüren işin eksisi borç kalmaz', () => {
    assert.deepEqual(giden([[1, 4n], [null, -4n]]), [[1, 'serbest', -4n]]);
    assert.deepEqual(giden([[1, 4n], [2, -4n]]), [[1, 'serbest', -4n], [2, 'serbest', 4n]]);
    assert.deepEqual(giden([[null, 4n], [2, -4n]]), [[2, 'serbest', 4n]]);
  });
  test('duran parçadan harcanan da öyledir; gelmeden harcanan (onaylı eksi) kimseden düşmez, borç kalır', () => {
    assert.deepEqual(giden([[1, 4n], [2, -3n, 'sarf']]), [[1, 'serbest', -3n], [2, 'serbest', 3n]]);
    assert.deepEqual(kalanlar([[1, 4n], [2, -3n, 'borc']]), { 1: 4n, 2: -3n });
    assert.deepEqual(kalanlar([[1, 4n], [null, 2n], [2, -2n, 'sarf'], [2, -3n, 'borc'], [2, 5n]]), { 1: 4n, 2: 2n });
  });
  test('önce ihtiyacı aşan, sonra malzemesi en önce gelen iş eksilir; işin sonradan harcadığı o gün ihtiyacıydı', () => {
    assert.deepEqual(giden([[3, 3n], [1, 10n], [null, -6n]], [[1, 4n], [3, 3n]]), [[1, 'serbest', -6n]]);
    assert.deepEqual(giden([[3, 3n], [1, 4n], [null, -4n]], [[1, 4n], [3, 3n]]), [[3, 'serbest', -3n], [1, 'serbest', -1n]]);
    assert.deepEqual(giden([[3, 3n], [1, 4n], [null, -3n], [1, -4n, 'sarf']], [[1, 0n], [3, 3n]]), [[3, 'serbest', -3n]]);
  });
  test('giden kalitenin neti önce düşer; kalite değişimi çıkış değildir', () => {
    assert.deepEqual(giden([[1, 4n], [1, 4n, 'gelen', 'red'], [null, -4n, 'giden', 'red']]), [[1, 'red', -4n]]);
    assert.deepEqual(giden([[1, 4n], [null, -4n, 'giden', 'sartli']]), [[1, 'serbest', -4n]]);
    assert.deepEqual(giden([[1, 4n], [1, -4n, 'degisen'], [1, 4n, 'degisen', 'sartli']]), []);
  });
  test('sayımı azaltılan üretimden dönen, harcanırken kimdense onundur; son harcanan önce döner', () => {
    assert.deepEqual(kalanlar([[null, 4n], [3, 2n], [2, -4n, 'sarf'], [2, 3n, 'donen']]), { 3: 2n });
    assert.deepEqual(kalanlar([[1, 4n], [2, -4n, 'sarf'], [2, 3n, 'donen']]), { 1: 3n });
    assert.deepEqual(kalanlar([[2, 2n], [null, 2n], [2, -4n, 'sarf'], [2, 3n, 'donen']]), { 2: 1n });
    assert.deepEqual(kalanlar([[null, 2n], [2, -2n, 'sarf'], [2, -3n, 'borc'], [2, 4n, 'donen']]), {});
  });
  test('işin götürdüğünü aynı yerden geri getirmesi iadedir, giderken kimdense onundur; başka yerden getirdiği kendisinindir', () => {
    const tasi = (is: number | null, m: bigint, oteki: number): O => [is, m, undefined, undefined, oteki];
    assert.deepEqual(kalanlar([[null, 8n], tasi(2, -8n, 50), tasi(2, 4n, 50)]), {});
    assert.deepEqual(kalanlar([[null, 8n], tasi(2, -8n, 50), tasi(2, 4n, 60)]), { 2: 4n });
    assert.deepEqual(kalanlar([[1, 4n], tasi(2, -4n, 50), tasi(2, 4n, 50)]), { 1: 4n });
    assert.deepEqual(kalanlar([[1, 4n], tasi(2, -4n, 50), tasi(2, 6n, 50)]), { 1: 4n, 2: 2n });
    assert.deepEqual(kalanlar([[1, 4n], tasi(null, -4n, 50), tasi(null, 4n, 50)]), {});
  });
  test('depoda sahibin payı gidenle gider ama götüren bağışlanmaz: alıp fazlasını bıraktığı depo malıdır', () => {
    const duzelt = (olaylar: O[]) => payindanGidenler(olaylar.map(olay), new Map(), true).map((x) => [x.is, x.miktar]);
    assert.deepEqual(duzelt([[null, 9n], [2, -8n], [2, 4n]]), []);
    assert.deepEqual(duzelt([[1, 4n], [null, -4n], [3, 3n]]), [[1, -4n]]);
    assert.deepEqual(duzelt([[1, 4n], [2, -4n]]), [[1, -4n]]);
    const tasi = (m: bigint): O => [2, m, undefined, undefined, 50];
    assert.deepEqual(duzelt([[null, 9n], tasi(-8n), tasi(4n)]), []);
    assert.deepEqual(duzelt([[1, 4n], tasi(-4n), tasi(4n)]), [[1, -4n], [1, 4n]]);
  });
  test('kapanmış işin artanı ortaktan sonra, duran işlerin fazlasından önce gider; ihtiyacı okunamayan iş kapanmış değildir', () => {
    assert.deepEqual(giden([[1, 5n], [2, 4n], [null, 1n], [null, -6n]], [[1, 3n]]), [[2, 'serbest', -4n], [1, 'serbest', -1n]]);
    assert.deepEqual(giden([[1, 5n], [2, 4n], [null, -4n]], [[1, 5n], [2, null]]), [[1, 'serbest', -4n]]);
  });
  test('ailenin düzeltmesi emirlere yazılır: kolun harcadığı üstünden, bağışlanan eksisi olana, eksilen son emirden', () => {
    const aile = (netler: [number, bigint][], duzeltme: bigint) => Object.fromEntries(aileNetleri(new Map(netler), duzeltme, (e) => (e === 1 ? [] : [1])));
    assert.deepEqual(aile([[1, 4n], [2, -1n]], 0n), { 1: 3n, 2: 0n });
    assert.deepEqual(aile([[2, 2n], [1, 4n]], -3n), { 1: 3n, 2: 0n });
    assert.deepEqual(aile([[1, -4n], [2, 3n]], 5n), { 1: 1n, 2: 3n });
    assert.deepEqual(aile([[1, 0n]], 4n), { 1: 4n });
    assert.deepEqual(aile([[1, -3n]], 0n), { 1: -3n });
  });
  test('istasyon sayımında eksik çıkan sonra fazla çıkarsa önceki sahibine döner; eksik çıkmamışsa ortaktır', () => {
    assert.deepEqual(kalanlar([[1, 4n], [null, -3n, 'eksik'], [null, 3n, 'fazla']]), { 1: 4n });
    assert.deepEqual(kalanlar([[1, 4n], [null, -3n, 'eksik'], [3, 3n], [null, 5n, 'fazla']]), { 1: 4n, 3: 3n });
    assert.deepEqual(kalanlar([[1, 4n], [null, 2n], [null, -3n, 'eksik'], [null, 1n, 'fazla']]), { 1: 4n });
    assert.deepEqual(kalanlar([[1, 4n], [null, 3n, 'fazla']]), { 1: 4n });
  });
  test('rastgele: payların toplamı duranı aşmaz, boşalan satırda pay kalmaz, hiçbir iş getirdiğinden çok pay almaz', () => {
    let tohum = 5283;
    const sayi = (n: number): number => { tohum = (tohum * 1103515245 + 12345) % 2147483648; return Math.floor(tohum / 65536) % n; };
    for (let d = 0; d < 60; d += 1) {
      const olaylar: O[] = [];
      const harcanan = new Map<number, bigint>();
      let [duran, eksik] = [0n, 0n];
      for (let i = 0; i < 25; i += 1) {
        const [is, m, ne] = [[null, 1, 2, 3][sayi(4)]!, BigInt(1 + sayi(6)), sayi(4)];
        const [cikan, donebilen] = [m < duran ? m : duran, is === null ? eksik : harcanan.get(is) ?? 0n];
        if (ne < 2) olaylar.push([is, m, 'gelen', 'serbest', sayi(2)]);
        else if (ne === 2 && donebilen > 0n) olaylar.push([is, m < donebilen ? m : donebilen, is === null ? 'fazla' : 'donen']);
        else if (cikan > 0n) olaylar.push(sayi(2) === 0 ? [is, -cikan, 'giden', 'serbest', sayi(2)] : [is, -cikan, is === null ? 'eksik' : 'sarf']);
        else continue;
        const [, x, tur] = olaylar.at(-1)!;
        duran += x;
        if (tur === 'eksik' || tur === 'fazla') eksik -= x;
        if (tur === 'sarf' || tur === 'donen') harcanan.set(is!, (harcanan.get(is!) ?? 0n) - x);
        const paylar = kalanlar(olaylar, [[1, 5n], [2, null], [3, 2n]]);
        assert.ok(Object.values(paylar).every((p) => p >= 0n) && Object.values(paylar).reduce((t, p) => t + p, 0n) <= duran, JSON.stringify([d, i, String(duran), Object.entries(paylar).map(String)]));
        for (const [k, p] of Object.entries(paylar)) assert.ok(p <= olaylar.reduce((t, [o, y, z]) => (String(o) === k && y > 0n && z !== 'donen' ? t + y : t), 0n), JSON.stringify([d, i, k, String(p)]));
      }
    }
  });
});

describe('4980: kolun harcadığı parça geldiği emrin payından düşer', () => {
  const dus = (netler: Record<number, bigint>, ustler: Record<number, readonly number[]>) =>
    Object.fromEntries([...kolEksisiUstten(new Map(Object.entries(netler).map(([e, m]) => [Number(e), m])), (e) => ustler[e] ?? [])]);
  test('en yakın üstten başlar; üstün neti sıfırın altına inmez, fazlası kolda kalır; başka emir değişmez', () => {
    assert.deepEqual(dus({ 1: 7n, 2: -1n, 9: 3n }, { 2: [1] }), { 1: 6n, 2: 0n, 9: 3n });
    assert.deepEqual(dus({ 1: 7n, 2: 2n, 3: -3n }, { 2: [1], 3: [2, 1] }), { 1: 6n, 2: 0n, 3: 0n });
    assert.deepEqual(dus({ 1: 2n, 3: -5n, 9: 4n }, { 3: [2, 1] }), { 1: 0n, 3: -3n, 9: 4n });
    assert.deepEqual(dus({ 1: 4n, 2: -1n, 3: -2n }, { 2: [1], 3: [1] }), { 1: 1n, 2: 0n, 3: 0n });
  });
  test('üstü olmayan emrin eksisi ve kolun artı neti kimseden düşmez', () => {
    assert.deepEqual(dus({ 1: 4n, 2: 1n, 5: -2n }, { 2: [1] }), { 1: 4n, 2: 1n, 5: -2n });
    assert.deepEqual(dus({ 1: -4n, 2: -1n }, { 2: [1] }), { 1: -4n, 2: -1n });
  });
  test('şartlı satırda kolun çıkışı kendi payından sonra üstünkinden, en son sahipsizden düşer', () => {
    const g = (l: readonly (readonly [number | null, number])[]) => {
      const s = sartliHareketPaylari(l.map(([emirId, m]) => ({ emirId, miktar: BigInt(m) })), new Set(), (e) => (e === 2 ? [1] : []));
      return [[...s.kesin].filter(([, m]) => m !== 0n).map(([e, m]) => [e, Number(m)]), Number(s.emirsiz)];
    };
    assert.deepEqual(g([[1, 3], [9, 2], [null, 1], [2, -1]]), [[[1, 2], [9, 2]], 1]);
    assert.deepEqual(g([[1, 3], [2, 1], [9, 2], [2, -2]]), [[[1, 2], [9, 2]], 0]);
    assert.deepEqual(g([[1, 1], [9, 2], [null, 1], [2, -2]]), [[[9, 2]], 0]);
  });
  test('aynı satırdan iki kez seçilen tek harekettir; kalite, yer ve parti ayrı kalır', () => {
    const x = (konumId: number, partiId: number | null, kaliteDurumu: 'serbest' | 'sartli', miktar: bigint) => ({ konumId, partiId, kaliteDurumu, miktar });
    assert.deepEqual(satirBasinaTek([x(1, 5, 'serbest', 2n), x(1, 6, 'serbest', 1n), x(1, 5, 'serbest', 3n), x(1, 5, 'sartli', 1n), x(2, 5, 'serbest', 1n), x(1, null, 'serbest', 1n)]),
      [x(1, 5, 'serbest', 5n), x(1, 6, 'serbest', 1n), x(1, 5, 'sartli', 1n), x(2, 5, 'serbest', 1n), x(1, null, 'serbest', 1n)]);
  });
  test('istenen önce sıradaki paylardan ayrılır, satırların kalanı arkadan gelir; yetmeyen eksik döner', () => {
    const l = [{ partiId: 5, miktar: 2n }, { partiId: 6, miktar: 2n }, { partiId: 5, miktar: 3n }];
    assert.deepEqual(oncelikliSec(l, 4n), { satirlar: [{ partiId: 5, miktar: 2n }, { partiId: 6, miktar: 2n }, { partiId: 5, miktar: 3n }], eksik: 0n });
    assert.deepEqual(oncelikliSec(l, 9n), { satirlar: [{ partiId: 5, miktar: 5n }, { partiId: 6, miktar: 2n }], eksik: 2n });
    assert.deepEqual(oncelikliSec(l, 0n), { satirlar: [{ partiId: 5, miktar: 5n }, { partiId: 6, miktar: 2n }], eksik: 0n });
  });
});

describe('hurdaliIhtiyac (5112): önceki hurda sonraki adımın birimiyle', () => {
  const parca = (n: bigint) => hurdayiCevir({ adet: n * 1000n, bolen: 1n }, 3, 1);
  test('üçü bir mamul olan parçada 1 + 2 hurda bir mamul eksiltir ve 1 g fazla götürür; yarım mamul eksiltmez', () => {
    assert.equal(eksilenAdet([parca(1n), parca(2n)]), 1000n);
    assert.equal(eksilenAdet([parca(2n)]), 0n);
    // 9 mamul x 5 kg: hurdaya 1,667 + 3,334 gider, kalan 39,999 ile 8 mamul biter.
    assert.deepEqual(hurdaliIhtiyac('5', [{ adet: 8000n, hurdalar: [parca(1n), parca(2n)] }]), { pay: 1n, gereken: 39_999n });
    assert.deepEqual(hurdaliIhtiyac('5', [{ adet: 9000n, hurdalar: [] }]), { pay: 0n, gereken: 45_000n });
  });
  test('kesirli parçada her hurda ayrı yuvarlanır', () => {
    const h = [{ adet: 2000n, bolen: 1n }, { adet: 2000n, bolen: 1n }];
    assert.deepEqual(hurdaliIhtiyac('5.0000/3', [{ adet: 23_000n, hurdalar: h }]), { pay: 2n, gereken: 38_332n });
  });
  test('5443: bu adımın hurdası da ayrı yuvarlanır, gereken değişmez; adımın bütün adedini aşan hurda pay açmaz', () => {
    const onceki = [{ adet: 2000n, bolen: 1n }];
    const pay = (hurda?: bigint) => hurdaliIhtiyac('0.0143', [{ adet: 18_000n, ...(hurda === undefined ? {} : { hurda }), hurdalar: onceki }]);
    // 0,2574 + 0,0286 = 0,286: hurdasız 0,258 + 0,029, dört hurdayla 0,201 + 0,058 + 0,029 yazılır.
    assert.deepEqual([pay(), pay(0n)], [{ pay: 1n, gereken: 257n }, { pay: 1n, gereken: 257n }]);
    assert.deepEqual(pay(4000n), { pay: 2n, gereken: 257n });
    assert.deepEqual([pay(18_000n), pay(20_000n)], [{ pay: 1n, gereken: 257n }, { pay: 1n, gereken: 257n }]);
  });
  test('ayrı dallarda en çok eksilen, kesirleriyle karşılaştırılır', () => {
    assert.equal(hurdaDahaCok([parca(2n)], [{ adet: 1000n, bolen: 1n }]), false);
    assert.equal(hurdaDahaCok([parca(4n)], [{ adet: 1000n, bolen: 1n }]), true);
  });
});

test('5163, 5165: geri verilen, kayıtlı hareketin kalan sayının isteyebileceğini aşan kadarından az olmaz', () => {
  assert.equal(enAzGeriPayi(5000n, 5000n, 0n), 5000n, 'geri alınan hurdanın kendi çıkışı');
  assert.equal(enAzGeriPayi(5000n, 10_000n, 5000n), 5000n, 'kalan sağlamdan fazla parça');
  assert.equal(enAzGeriPayi(5000n, 7000n, 5000n), 2000n, 'bir kısmı elle verilenden');
  assert.equal(enAzGeriPayi(5000n, 5000n, 10_000n), 0n, 'elle verilenin payı dönmez');
  assert.equal(enAzGeriPayi(1667n, 3334n, 3333n), 0n, 'yuvarlama');
  assert.equal(enAzGeriPayi(1000n, 1n, 0n), 1n, 'kalan adet yoksa artık da döner');
});
describe('5152 üst işin parçasından fazla sayılanın geri alınması', () => {
  test('geri verilen, çekilenin kalan sayımın gerektirdiğini aşan kadarıdır', () => {
    assert.equal(mirasGeriPayi(2000n, 12_000n, 12_000n), 0n, 'düşülmemiş fazla');
    assert.equal(mirasGeriPayi(2000n, 12_000n, 10_000n), 2000n, 'haklı sayım');
    assert.equal(mirasGeriPayi(6000n, 12_000n, 8000n), 4000n, 'bir kısmı düşülmemiş');
    assert.equal(mirasGeriPayi(2000n, 6000n, 10_000n), 0n);
    assert.equal(mirasGeriPayi(2000n, 6000n, 10_000n, 0n), 2000n, 'fazlası olmayan sayımın eksiği eski kuraldandır');
    assert.equal(mirasGeriPayi(6000n, 12_000n, 12_000n, 2000n), 4000n, 'yalnız fazlası geri verilmez');
  });
  test('öncülün bırakmadığı parça çekilmiş sayılmaz', () => {
    const akis = [{ tur: 'transfer' as const, kaynakStatuId: null, hedefStatuId: 1, elle: false, miktar: 8000n }, { tur: 'transfer' as const, kaynakStatuId: 1, hedefStatuId: 2, elle: false, miktar: 8000n }];
    const hal = { akis, statuId: 1, hedefStatuId: 2 };
    assert.equal(mirastanCekilecek({ ...hal, beklenen: 8000n }, 12_000n), 12_000n);
    assert.equal(mirastanCekilecek({ ...hal, beklenen: 12_000n }, 12_000n), 8000n);
    assert.equal(mirastanCekilecek({ ...hal, beklenen: 12_000n }, 2000n), 0n);
  });
});
describe('parçayı adıma getiren önceki adımlar (5470)', () => {
  const p = (oncekiOpNolari: number[], oncekiParcali: boolean[]) => parcaOncekileri({ oncekiOpNolari, oncekiParcali });
  test('parça malzemesi yazılı ya da çıktı kartı olan ilk adımda başlar; öndekiler düşer', () => {
    assert.deepEqual(p([5], [false]), []);
    assert.deepEqual(p([5, 10, 20], [false, true, false]), [10, 20]);
    assert.deepEqual(p([10, 20], [false, false]), []);
  });
  test('parçası ilk adımda başlayan işin listesi değişmez', () => {
    assert.deepEqual(p([10, 20, 30], [true, false, true]), [10, 20, 30]);
    assert.deepEqual(p([], []), []);
  });
  test('kola eklenen adım üstteki adımın numarasını almışsa işareti kendi yerinindir', () => {
    assert.deepEqual(p([20, 10, 20], [false, false, true]), [20]);
  });
  test('hurda: parçanın başladığı adımda ilk girdiyi, önündeki malzemesiz adımda işin ham maddesini çeker', () => {
    const ham = { malzemeNo: 1, miktar: '5' }, yan = { malzemeNo: 2, miktar: '1' };
    const h = (g: Partial<Parameters<typeof hurdaninGirdisi>[0]>) => hurdaninGirdisi({ opNo: 10, emirAdimlari: [], oncekiOpNolari: [], oncekiParcali: [], girdiler: [], tasinan: ham, onculOpNolari: null, zincirDisi: false, ...g });
    assert.equal(h({ girdiler: [ham, yan] }), ham);
    assert.equal(h({}), ham);
    assert.equal(h({ oncekiOpNolari: [5], oncekiParcali: [false], girdiler: [ham] }), ham);
    assert.equal(h({ oncekiOpNolari: [10], oncekiParcali: [true], girdiler: [yan] }), null);
    assert.equal(h({ zincirDisi: true }), null, 'sonradan eklenen kalite ve rework adımı');
  });
});
describe('dallı işte parçanın başladığı adım (5483)', () => {
  const ham = { malzemeNo: 1, miktar: '6' };
  const a = (opNo: number, dal: string | null, oncul: number[], g: Partial<ZincirAdimi> = {}): ZincirAdimi => ({ opNo, dal, onculOpNolari: oncul, girdiler: [], ...g });
  const zincir = [a(10, 'A', []), a(15, 'A', [10]), a(20, 'A', [15], { girdiler: [ham] }), a(25, 'A', [20]), a(30, 'B', []), a(40, null, [25, 30])];
  const yeri = (z: ZincirAdimi[], opNo: number) => ({ opNo, emirAdimlari: z, onculOpNolari: z.find((x) => x.opNo === opNo)!.onculOpNolari, oncekiOpNolari: [], oncekiParcali: [], girdiler: z.find((x) => x.opNo === opNo)!.girdiler, tasinan: ham, zincirDisi: false });
  test('önünde yalnız malzemesiz adım olan malzemeli adım dal başıdır; ondan sonrası öncülünden alır', () => {
    assert.deepEqual([15, 20, 25, 40].map((o) => tasimaKaynagi(zincir, o)), [{ tur: 'ilk', girdi: null }, { tur: 'ilk', girdi: ham }, { tur: 'oncul', opNo: 20 }, { tur: 'birlesme', opNolari: [25, 30] }]);
    assert.deepEqual([10, 15, 20, 25, 30, 40].map((o) => onuMalzemesiz(yeri(zincir, o))), [false, true, true, false, false, false]);
  });
  test('çıktı kartı olan malzemesiz adımda parça başlar', () => {
    const z = zincir.map((x) => (x.opNo === 10 ? { ...x, ciktili: true } : x));
    assert.deepEqual([15, 20].map((o) => tasimaKaynagi(z, o)), [{ tur: 'oncul', opNo: 10 }, { tur: 'oncul', opNo: 15 }]);
    assert.equal(hurdaninGirdisi(yeri(z, 10)), null);
  });
  test('öndeki hurda dalın malzemesini kendi adediyle çeker; dal malzeme girmeden birleşiyor ya da ayrılıyorsa bilinmez', () => {
    assert.deepEqual([10, 15, 20, 25, 30].map((o) => hurdaninGirdisi(yeri(zincir, o))), [ham, ham, ham, null, null]);
    const carpanli = zincir.map((x) => (x.opNo === 20 ? { ...x, adetCarpani: 2, girdiler: [{ ...ham, bolen: 2 }] } : x));
    assert.deepEqual(hurdaninGirdisi(yeri(carpanli, 10)), { malzemeNo: 1, miktar: '12.0000', bolen: 2 });
    const ayrilan = [a(10, null, []), a(20, null, [10], { girdiler: [ham] }), a(30, null, [10], { girdiler: [ham] }), a(40, null, [20, 30])];
    assert.equal(hurdaninGirdisi(yeri(ayrilan, 10)), null);
  });
});

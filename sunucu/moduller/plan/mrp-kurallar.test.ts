import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { acilacakUrunler, agacLotAdaylari, agacLotKayitlari, arzliAgacYapraklari, dagitimCiktisi, hazirLotDusumu, lotAtamalari as lotAtamalariKurali, lotluAgacYapraklari, lotMrpEngeli, mrpSatirlari as satirlariHesapla, revizyonluSerbest, sonBitisler, uretimArzlari, ustKayitIhtiyaclari, type AgacDugumuOzeti, type MrpGirdisi } from './mrp-kurallar.ts';

// 1472 M1: malzeme ihtiyacı (brüt, net) kuralı. Veriler uydurmadır.

const GUN = 86_400_000;
const T0 = Date.UTC(2026, 10, 2, 9);
const HAM = 10;
const HAM2 = 11;
const YARI = 20;

const temel: MrpGirdisi = {
  emirler: [{ id: 1, no: 'E-1', baslama: null }, { id: 2, no: 'E-2', baslama: T0 - GUN }, { id: 3, no: 'E-3', baslama: null }],
  ihtiyaclar: new Map([
    [1, [{ malzemeNo: HAM, opNo: 10, brut: '6' }, { malzemeNo: HAM, opNo: 20, brut: '2' }, { malzemeNo: YARI, opNo: 20, brut: '4' }]],
    [2, [{ malzemeNo: HAM, opNo: 10, brut: '5' }]],
    [3, null],
  ]),
  sarflar: [],
  baslangiclar: new Map([['1:10', T0 + 2 * GUN], ['1:20', T0 + 3 * GUN], ['2:10', T0]]),
  kartlar: new Map([[HAM, { tur: 'hammadde' }], [HAM2, { tur: 'hammadde' }], [YARI, { tur: 'yarimamul' }]]),
  serbest: new Map([[HAM, '4']]),
  kritik: new Map(),
  gelisler: new Map(),
  agaclar: new Map(),
};
// Her hesapta: iş iş kırılımın toplamı satırın brütü, ilk günü satırın ihtiyaç günüdür (Malzeme 360 bunu gösterir).
function mrpSatirlari(g: MrpGirdisi) {
  const l = satirlariHesapla(g);
  for (const s of l) {
    assert.ok(Math.abs(s.isler.reduce((t, i) => t + i.miktar, 0) - s.brut) < 1e-3, `iş toplamı ${String(s.malzemeNo)}`);
    if (s.isler.length > 0 && s.hazirLotlar.length === 0) assert.equal(s.isler[0]!.gun, s.ihtiyacTarihi);
  }
  return l;
}
const satir = (l: ReturnType<typeof satirlariHesapla>, no: number) => l.find((x) => x.malzemeNo === no);

describe('plan: MRP ihtiyaç kuralı (1472 M1)', () => {
  test('stok en erken tüketime düşer; net eksik, ihtiyaç ve eksik günü; emirler tüketim sırasıyla', () => {
    const h = satir(mrpSatirlari(temel), HAM)!;
    assert.deepEqual(
      [h.brut, h.serbest, h.net, h.ihtiyacTarihi, h.eksikTarihi, h.emirler, h.acildi],
      [13, 4, 9, '2026-11-02', '2026-11-02', ['E-2', 'E-1'], false],
    );
  });

  test('4889 F10, F11, F25: işlerin fasondaki malzemesi arzdır, serbeste yazılmaz; önce o harcanır, artanı kritik seviyeyi doldurmaz', () => {
    const oku = (serbest: string, disarida: string, kritik?: string) => {
      const h = satir(mrpSatirlari({ ...temel, serbest: new Map([[HAM, serbest]]), disarida: new Map([[HAM, disarida]]), kritik: kritik === undefined ? new Map() : new Map([[HAM, kritik]]) }), HAM)!;
      return [h.serbest, h.disarida, h.net, h.emniyetPayi];
    };
    assert.deepEqual(oku('4', '9'), [4, 9, 0, null]);
    assert.deepEqual(oku('0', '9'), [0, 9, 4, null]);
    assert.deepEqual(oku('0', '17', '5'), [0, 17, 5, 5], 'işlere yeter; kritik seviye için 5 alınır');
    assert.deepEqual(oku('5', '9', '5'), [5, 9, 4, 4], 'brüt 13: 9 dışarıdan, 4 serbestten; elde 1 kalır');
    assert.deepEqual(oku('5', '20', '5'), [5, 20, 0, 0]);
    const kayitsiz = satir(mrpSatirlari({ ...temel, disarida: new Map([[YARI, '4']]) }), YARI)!;
    assert.deepEqual([kayitsiz.serbest, kayitsiz.disarida, kayitsiz.net], [null, null, null]);
  });

  test('4889 F21, F23: muadilin fasondaki malzemesi de karşılar; fasondaki yarı mamul kadarı ağaçla açılmaz', () => {
    const g: MrpGirdisi = { ...temel, emirler: [{ id: 1, no: 'E-1', baslama: null }], baslangiclar: new Map(), ihtiyaclar: new Map([[1, [{ malzemeNo: HAM, opNo: 10, brut: '10' }]]]),
      serbest: new Map([[HAM, '0'], [HAM2, '0']]), disarida: new Map([[HAM2, '10']]), esdegerler: new Map([[HAM, [HAM, HAM2]], [HAM2, [HAM, HAM2]]]) };
    assert.equal(satir(mrpSatirlari(g), HAM)!.net, 0);
    assert.equal(satir(mrpSatirlari({ ...g, disarida: new Map([[HAM2, '4']]) }), HAM)!.net, 6);
    const y: MrpGirdisi = { ...g, ihtiyaclar: new Map([[1, [{ malzemeNo: YARI, opNo: 10, brut: '10' }]]]), serbest: new Map([[YARI, '0']]), disarida: new Map([[YARI, '7']]) };
    assert.deepEqual([...acilacakUrunler(y)], [[YARI, 3]]);
    // Ağacı açılan yarı mamulün fasondaki 10'u kendi talebine gider; muadiline pay kalmaz.
    const m: MrpGirdisi = { ...y, ihtiyaclar: new Map([[1, [{ malzemeNo: YARI, opNo: 10, brut: '10' }, { malzemeNo: HAM, opNo: 10, brut: '5' }]]]),
      serbest: new Map([[YARI, '0'], [HAM, '0']]), disarida: new Map([[YARI, '10']]), agaclar: new Map([[YARI, new Map([[HAM2, 1]])]]), esdegerler: new Map([[HAM, [HAM, YARI]], [YARI, [HAM, YARI]]]) };
    assert.equal(satir(mrpSatirlari(m), HAM)!.net, 5);
  });

  test('stok kaydı yoksa serbest ve net boş; brüt yine görünür', () => {
    const y = satir(mrpSatirlari(temel), YARI)!;
    assert.deepEqual([y.brut, y.serbest, y.net, y.acildi], [4, null, null, false], 'ağacı verilmeyen yarı mamul açılmaz');
    assert.equal(y.eksikTarihi, null, 'net bilinmezken eksik günü de boş');
  });

  test('verilmiş sarf düşülür; tamamı verilmiş malzeme satır vermez', () => {
    const l = mrpSatirlari({ ...temel, sarflar: [{ emirId: 2, malzemeId: HAM, miktar: '5' }, { emirId: 1, malzemeId: YARI, miktar: '4' }] });
    assert.deepEqual([satir(l, HAM)!.brut, satir(l, HAM)!.net, satir(l, HAM)!.emirler], [8, 4, ['E-1']]);
    assert.equal(satir(l, YARI), undefined);
  });

  test('açık sipariş yalnız geliş günü tüketim gününden sonra değilse düşer; tarihsiz geliş günü bilinen tüketime düşmez', () => {
    // Stok 4: E-2 (T0) 5 ister, 1 eksik. E-1 (T0+2) 8 ister. T0+1 gelen 6 E-1'e düşer, T0+5 gelen 10 ve tarihsiz 3 düşmez.
    const gelisler = new Map([[HAM, [{ tarih: '2026-11-03', miktar: '6' }, { tarih: '2026-11-07', miktar: '10' }, { tarih: null, miktar: '3' }]]]);
    const h = satir(mrpSatirlari({ ...temel, gelisler }), HAM)!;
    assert.deepEqual([h.acikSiparis, h.net, h.eksikTarihi], [19, 3, '2026-11-02']);
  });

  test('günü bilinmeyen tüketim en sona kalır; her geliş ona düşer, eksik günü boştur', () => {
    const g: MrpGirdisi = { ...temel, emirler: [{ id: 1, no: 'E-1', baslama: null }], baslangiclar: new Map(), serbest: new Map([[HAM, '0']]),
      gelisler: new Map([[HAM, [{ tarih: null, miktar: '3' }, { tarih: '2030-01-01', miktar: '2' }]]]) };
    const h = satir(mrpSatirlari(g), HAM)!;
    assert.deepEqual([h.brut, h.net, h.ihtiyacTarihi, h.eksikTarihi], [8, 3, null, null]);
  });

  test('rotası olan yarı mamul önce kendi stoğuyla netlenir, karşılanamayan miktar ağacıyla hammaddeye açılır', () => {
    // YARI 4 ister, stok 1: 3 açılır. 1 adet YARI = 2.5 HAM2 + 0.5 HAM.
    const g = { ...temel, serbest: new Map([[HAM, '4'], [YARI, '1']]) };
    assert.deepEqual([...acilacakUrunler(g)], [[YARI, 3]]);
    const l = mrpSatirlari({ ...g, agaclar: new Map([[YARI, new Map([[HAM2, 2.5], [HAM, 0.5]])]]) });
    const y = satir(l, YARI)!;
    assert.deepEqual([y.brut, y.serbest, y.net, y.acildi], [4, 1, 3, true]);
    const h2 = satir(l, HAM2)!;
    assert.deepEqual([h2.brut, h2.net, h2.acilanlar, h2.emirler, h2.ihtiyacTarihi], [7.5, null, [YARI], ['E-1'], '2026-11-05']);
    const h = satir(l, HAM)!;
    assert.deepEqual([h.brut, h.net, h.acilanlar], [14.5, 10.5, [YARI]], 'doğrudan ve açılımdan gelen ihtiyaç aynı satırda');
  });

  test('stoğu yeten yarı mamul açılmaz; hammadde türü ağaç verilse de açılmaz', () => {
    assert.deepEqual([...acilacakUrunler({ ...temel, serbest: new Map([[YARI, '9']]) })], []);
    const l = mrpSatirlari({ ...temel, agaclar: new Map([[HAM, new Map([[HAM2, 1]])]]) });
    assert.equal(satir(l, HAM2), undefined);
    assert.equal(satir(l, HAM)!.acildi, false);
  });

  test('ürünsüz emir ihtiyaç vermez; boş girdi boş rapor', () => {
    assert.deepEqual(mrpSatirlari({ ...temel, emirler: [{ id: 3, no: 'E-3', baslama: null }] }), []);
  });

  test('1543 a: tüketimden sonra kalan stok ve kullanılmayan sipariş kritik seviyenin altındaysa fark nete eklenir', () => {
    // HAM: brüt 13, stok 20 -> 7 kalır; kritik 10 -> emniyet 3. Kullanılmayan sipariş 2 -> emniyet 1.
    const g = { ...temel, serbest: new Map([[HAM, '20']]), kritik: new Map([[HAM, '10']]) };
    assert.deepEqual([satir(mrpSatirlari(g), HAM)!.net, satir(mrpSatirlari(g), HAM)!.emniyetPayi], [3, 3]);
    const s = satir(mrpSatirlari({ ...g, gelisler: new Map([[HAM, [{ tarih: '2030-01-01', miktar: '2' }]]]) }), HAM)!;
    assert.deepEqual([s.net, s.emniyetPayi], [1, 1]);
    // Eksik varken: stok 4, brüt 13 -> eksik 9, kalan stok 0, emniyet 10.
    const e = satir(mrpSatirlari({ ...temel, kritik: new Map([[HAM, '10']]) }), HAM)!;
    assert.deepEqual([e.net, e.emniyetPayi], [19, 10]);
    assert.equal(satir(mrpSatirlari(temel), HAM)!.emniyetPayi, null, 'kritik seviye tanımsız');
  });

  test('1545 a: satın alma görünmüyorsa açık sipariş ve net boş; stok görünmüyorsa serbest ve net boş', () => {
    const h = satir(mrpSatirlari({ ...temel, gelisler: null }), HAM)!;
    assert.deepEqual([h.brut, h.serbest, h.acikSiparis, h.net, h.emniyetPayi, h.eksikTarihi], [13, 4, null, null, null, null]);
    const s = satir(mrpSatirlari({ ...temel, serbest: new Map() }), HAM)!;
    assert.deepEqual([s.serbest, s.net, s.acikSiparis, s.eksikTarihi], [null, null, 0, null]);
    assert.equal(satir(mrpSatirlari(temel), HAM)!.eksikTarihi, '2026-11-02', 'ikisi de görünürken eksik günü dolu');
  });

  test('sıra: eksik günü, sonra ihtiyaç günü, sonra malzeme', () => {
    const l = mrpSatirlari({ ...temel, serbest: new Map([[HAM, '100'], [YARI, '0']]) });
    assert.deepEqual(l.map((x) => [x.malzemeNo, x.eksikTarihi]), [[YARI, '2026-11-05'], [HAM, null]]);
  });
});

// 4498 D1: açık üretim emrinin kalan çıktısı arzdır. Ana emir 1 (10 mamul) OP 20'de 10 YM tüketir; ayrı YM emri 7 (10 adet) YM başına 1 kg
// hammadde tüketir. YM'nin ağacı: 1 YM = 1 kg HAM. Arz günü sabit tarihle verilir.
describe('plan: MRP, açık üretim emrinin kalan çıktısı arz (4498 D1)', () => {
  const ym: MrpGirdisi = {
    emirler: [{ id: 1, no: 'E-1', baslama: null }, { id: 7, no: 'E-7', baslama: null }],
    ihtiyaclar: new Map([[1, [{ malzemeNo: YARI, opNo: 20, brut: '10' }]], [7, [{ malzemeNo: HAM, opNo: 10, brut: '10' }]]]),
    sarflar: [],
    baslangiclar: new Map([['1:20', T0 + 5 * GUN], ['7:10', T0]]),
    kartlar: new Map([[HAM, { tur: 'hammadde' }], [YARI, { tur: 'yarimamul' }]]),
    serbest: new Map([[HAM, '0'], [YARI, '0']]),
    kritik: new Map(),
    gelisler: new Map(),
    agaclar: new Map([[YARI, new Map([[HAM, 1]])]]),
  };
  const satirYm = (o: { adet?: number; saglam?: number; teslim?: string | null; sonIsEmriId?: number | null; malzemeNo?: number; emirId?: number } = {}) => ({
    emirId: o.emirId ?? 7, malzemeNo: o.malzemeNo ?? YARI, adet: o.adet ?? 10, teslim: o.teslim === undefined ? '2026-11-04' : o.teslim,
    sonIsEmriId: o.sonIsEmriId === undefined ? 70 : o.sonIsEmriId, saglam: o.saglam ?? 0,
  });
  const arz = (l: Parameters<typeof uretimArzlari>[0], bitis: ReadonlyMap<number, number> = new Map()) => uretimArzlari(l, bitis);

  test('T1: ayrı YM emri varken hammadde bir kez sayılır (10, 20 değil); YM satırı net 0', () => {
    const once = mrpSatirlari(ym);
    assert.deepEqual([satir(once, HAM)!.brut, satir(once, YARI)!.net], [20, 10], 'arzsız: çift sayım (bugünkü hata)');
    const l = mrpSatirlari({ ...ym, uretimArzlari: arz([satirYm()]) });
    assert.deepEqual([satir(l, YARI)!.brut, satir(l, YARI)!.net, satir(l, YARI)!.acikSiparis], [10, 0, 0], 'satın alma sütunu değişmez');
    assert.deepEqual([satir(l, HAM)!.brut, satir(l, HAM)!.net, satir(l, HAM)!.emirler], [10, 10, ['E-7']]);
    assert.deepEqual(acilacakUrunler({ ...ym, uretimArzlari: arz([satirYm()]) }), new Map(), 'karşılanan YM açılmaz');
  });

  test('T2, U2: son kök adımda 4 sağlam: arz 6; 4 stokta + 6 arz = 10, 14 değil', () => {
    assert.deepEqual(arz([satirYm({ saglam: 4 })]).get(YARI)!.map((x) => x.miktar), [6]);
    const l = mrpSatirlari({ ...ym, serbest: new Map([[HAM, '0'], [YARI, '4']]), uretimArzlari: arz([satirYm({ saglam: 4 })]) });
    assert.deepEqual([satir(l, YARI)!.net, satir(l, HAM)!.brut], [0, 10], 'stok 4 + arz 6 talebi tam karşılar, fazlası yok');
    const iki = mrpSatirlari({ ...ym, ihtiyaclar: new Map([[1, [{ malzemeNo: YARI, opNo: 20, brut: '14' }]], [7, [{ malzemeNo: HAM, opNo: 10, brut: '10' }]]]),
      serbest: new Map([[HAM, '0'], [YARI, '4']]), uretimArzlari: arz([satirYm({ saglam: 4 })]) });
    assert.equal(satir(iki, YARI)!.net, 4, 'talep 14: stok 4 + arz 6 = 10 karşılar, 4 eksik (sağlam iki kez sayılmaz)');
  });

  test('T3, T4: hurda arz değildir (kalan = adet - sağlam); sağlam adedi aşarsa arz yok, eksi arz yok', () => {
    assert.deepEqual(arz([satirYm({ saglam: 7 })]).get(YARI)!.map((x) => x.miktar), [3], '7 sağlam 2 hurda: kalan 3, hurda arzı büyütmez');
    assert.equal(arz([satirYm({ saglam: 12 })]).has(YARI), false);
    const l = mrpSatirlari({ ...ym, ihtiyaclar: new Map([[1, [{ malzemeNo: YARI, opNo: 20, brut: '10' }]]]),
      uretimArzlari: new Map([[YARI, [{ emirId: 7, tarih: '2026-11-04', miktar: -5 }]]]) });
    assert.equal(satir(l, YARI)!.net, 10, 'eksi arz talebi büyütmez');
  });

  test('T10: arz günü canlı plandaki son adım bitişi, yoksa teslim, o da yoksa tarihsiz; tarihsiz yalnız günü bilinmeyen tüketime', () => {
    const bitis = new Map([[70, Date.UTC(2026, 10, 9, 10)]]);
    assert.equal(arz([satirYm()], bitis).get(YARI)![0]!.tarih, '2026-11-09', 'plan teslimden önce gelir');
    assert.equal(arz([satirYm()]).get(YARI)![0]!.tarih, '2026-11-04', 'planda değilse teslim');
    assert.equal(arz([satirYm({ teslim: null })]).get(YARI)![0]!.tarih, null);
    assert.equal(arz([satirYm({ sonIsEmriId: null })], bitis).get(YARI)![0]!.tarih, '2026-11-04', 'iş emirsiz emirde teslim');
    // Tüketim 2026-11-07: 11-09'da biten arz yetişmez, 11-04 yetişir; tarihsiz arz günü belli tüketime düşmez, günsüze düşer.
    const gec = mrpSatirlari({ ...ym, uretimArzlari: arz([satirYm()], bitis) });
    assert.deepEqual([satir(gec, YARI)!.net, satir(gec, YARI)!.eksikTarihi], [10, '2026-11-07']);
    assert.equal(satir(mrpSatirlari({ ...ym, uretimArzlari: arz([satirYm()]) }), YARI)!.net, 0);
    assert.equal(satir(mrpSatirlari({ ...ym, uretimArzlari: arz([satirYm({ teslim: null })]) }), YARI)!.net, 10);
    const gunsuz = mrpSatirlari({ ...ym, baslangiclar: new Map(), uretimArzlari: arz([satirYm({ teslim: null })]) });
    assert.equal(satir(gunsuz, YARI)!.net, 0, 'günü bilinmeyen tüketime tarihsiz arz düşer');
  });

  test('T11: aynı malzemenin iki emrinin kalanı toplanır; başka malzemenin emri bu malzemenin arzı olmaz', () => {
    const a = arz([satirYm({ adet: 4 }), satirYm({ emirId: 8, adet: 5, saglam: 1 }), satirYm({ emirId: 9, malzemeNo: HAM2, adet: 50 })]);
    assert.deepEqual(a.get(YARI)!.map((x) => [x.emirId, x.miktar]), [[7, 4], [8, 4]]);
    const l = mrpSatirlari({ ...ym, uretimArzlari: a });
    assert.equal(satir(l, YARI)!.net, 2, '10 - (4 + 4)');
    assert.equal(satir(l, HAM)!.brut, 12, 'yalnız karşılanamayan 2 YM açılır: 10 + 2');
  });

  test('emniyet payı kalan üretim arzını da sayar', () => {
    const l = mrpSatirlari({ ...ym, kritik: new Map([[YARI, '3']]), uretimArzlari: arz([satirYm({ adet: 12 })]) });
    assert.deepEqual([satir(l, YARI)!.net, satir(l, YARI)!.emniyetPayi], [1, 1], 'arz 12, talep 10: 2 artar, kritik 3 -> 1');
  });

  test('Test eksik 5: arzların sırası sonucu değiştirmez (talepler zaman sırasıyla, önceki talebe uyan arz sonrakine de uyar)', () => {
    const gun = (n: number) => new Date(T0 + n * GUN).toISOString().slice(0, 10);
    const g: MrpGirdisi = {
      ...ym, emirler: [{ id: 1, no: 'E-1', baslama: null }, { id: 2, no: 'E-2', baslama: null }],
      ihtiyaclar: new Map([[1, [{ malzemeNo: HAM, opNo: 10, brut: '5' }]], [2, [{ malzemeNo: HAM, opNo: 10, brut: '5' }]]]),
      baslangiclar: new Map([['1:10', T0 + 2 * GUN], ['2:10', T0 + 6 * GUN]]), agaclar: new Map(),
      gelisler: new Map([[HAM, [{ tarih: gun(4), miktar: '5' }]]]),
    };
    const a1 = { emirId: 8, tarih: gun(1), miktar: 5 }, a5 = { emirId: 9, tarih: gun(5), miktar: 5 };
    const n = (l: { emirId: number; tarih: string; miktar: number }[]) => satir(mrpSatirlari({ ...g, uretimArzlari: new Map([[HAM, l]]) }), HAM)!.net;
    assert.equal(n([a1, a5]), n([a5, a1]));
    assert.equal(n([a1]), 0, 'gün 1 arzı ilk talebi, satın alma ikinciyi karşılar');
    assert.equal(n([a5]), 5, 'gün 5 arzı ilk talebe yetişmez');
  });

  test('Test eksik 4: bölünmüş adımın bitişi en geç parçanın bitişidir', () => {
    const b = sonBitisler([{ isEmriId: 70, bitis: new Date(T0 + 3 * GUN) }, { isEmriId: 70, bitis: new Date(T0 + 6 * GUN) }, { isEmriId: 70, bitis: new Date(T0 + 4 * GUN) }, { isEmriId: 71, bitis: new Date(T0) }]);
    assert.deepEqual([...b], [[70, T0 + 6 * GUN], [71, T0]]);
  });
});

// 5221 (kullanıcı 26.12): çıktısı fasondan dönecek emir ihtiyacı günü ne olursa olsun kapatır. Düzen 4498 D1 ile aynı: E-1 11-07'de 10 YM tüketir,
// YM emri E-7 kendi 10 kg hammaddesini ister.
describe('plan: MRP, fasondan dönecek çıktı günü sorulmadan arz (5221)', () => {
  const g: MrpGirdisi = {
    emirler: [{ id: 1, no: 'E-1', baslama: null }, { id: 7, no: 'E-7', baslama: null }],
    ihtiyaclar: new Map([[1, [{ malzemeNo: YARI, opNo: 20, brut: '10' }]], [7, [{ malzemeNo: HAM, opNo: 10, brut: '10' }]]]),
    sarflar: [], baslangiclar: new Map([['1:20', T0 + 5 * GUN], ['7:10', T0]]),
    kartlar: new Map([[HAM, { tur: 'hammadde' }], [YARI, { tur: 'yarimamul' }]]), serbest: new Map([[HAM, '0'], [YARI, '0']]),
    kritik: new Map(), gelisler: new Map(), agaclar: new Map([[YARI, new Map([[HAM, 1]])]]),
  };
  const cikti = (o: { hedef?: number; kayip?: number; donenSaglam?: number; kolaAyrilan?: number; kararBekleyen?: number; serbest?: number; dagitim?: number; emirId?: number; teslim?: string | null } = {}) => ({
    emirId: o.emirId ?? 7, malzemeNo: YARI, adet: 10, teslim: o.teslim ?? null, sonIsEmriId: 70, saglam: 0,
    fason: { hedef: o.hedef ?? 10, kayip: o.kayip ?? 0, donenSaglam: o.donenSaglam ?? 0, kolaAyrilan: o.kolaAyrilan ?? 0, kararBekleyen: o.kararBekleyen ?? 0, serbest: o.serbest ?? 0, dagitim: o.dagitim ?? null },
  });
  const talep = (...l: [number, number][]): Pick<MrpGirdisi, 'emirler' | 'ihtiyaclar' | 'baslangiclar'> => ({
    emirler: l.map((_, i) => ({ id: i + 1, no: `E-${String(i + 1)}`, baslama: null })),
    ihtiyaclar: new Map(l.map(([, adet], i) => [i + 1, [{ malzemeNo: YARI, opNo: 10, brut: String(adet) }]])),
    baslangiclar: new Map(l.map(([gun], i) => [`${String(i + 1)}:10`, T0 + gun * GUN])),
  });
  const fason = (miktar: number) => ({ emirId: 7, tarih: null, miktar, fasondan: true });
  const ic = (tarih: string, miktar: number) => ({ emirId: 8, tarih, miktar });
  const ym = (ek: Partial<MrpGirdisi>, arz: ReturnType<typeof uretimArzlari>) => satir(mrpSatirlari({ ...g, ...ek, uretimArzlari: arz }), YARI)!;

  test('K1, K13: teslimi erken, geç ya da boş; yarı mamul eksiği 0, hammadde 10 (20 değil), satır düşen miktarı taşır', () => {
    for (const teslim of ['2026-11-20', '2026-11-04', null]) {
      const l = mrpSatirlari({ ...g, uretimArzlari: uretimArzlari([cikti({ teslim })], new Map([[70, T0 + 30 * GUN]])) });
      assert.deepEqual([satir(l, YARI)!.net, satir(l, YARI)!.fasondan, satir(l, YARI)!.eksikTarihi, satir(l, HAM)!.brut], [0, 10, null, 10], String(teslim));
    }
  });

  test('kalan = hedef - kayıp - kararı verilmiş dönüş; kola ayrılan dönüş ve karar bekleyen kalanı küçültmez', () => {
    const k = (o: Parameters<typeof cikti>[0]) => uretimArzlari([cikti(o)], new Map()).get(YARI)?.[0]?.miktar ?? 0;
    assert.equal(k({ donenSaglam: 4 }), 6);
    assert.equal(k({ donenSaglam: 4, kararBekleyen: 4 }), 10);
    assert.equal(k({ hedef: 8, kayip: 1, donenSaglam: 5, kararBekleyen: 2 }), 4);
    assert.equal(k({ hedef: 6, donenSaglam: 4, kolaAyrilan: 4 }), 6);
    assert.equal(k({ hedef: 6, donenSaglam: 2, kararBekleyen: 4 }), 6, 'eksi dönüş kalanı büyütmez');
    assert.equal(k({ donenSaglam: 10 }), 0);
    assert.equal(k({ serbest: 10 }), 0, 'fasona gitmeyi bekleyen serbest');
    assert.equal(k({ serbest: 6, donenSaglam: 4 }), 4, 'dönenle bekleyen aynı serbesttedir, iki kez düşmez');
    assert.equal(k({ serbest: 1, donenSaglam: 4 }), 6, 'dönüp harcanan geri gelmez');
    assert.equal(k({ serbest: -4 }), 10);
  });

  test('dağıtılmış işin çıktısı ağacın bütününden okunur, kapanmış partinin parçası çıkar, partilerin kalanından bir kez düşer', () => {
    const ana = { id: 1, adet: 10, ustKayit: true, kapali: false, katildi: false };
    const parti = (id: number, adet: number, o: { kapali?: boolean; katildi?: boolean } = {}) => ({ id, adet, ustKayit: false, kapali: false, katildi: false, ...o });
    // Girişler: [emir, üretimden giren, fasona giden, fasondan dönen].
    const h = (...l: [number, number, number, number][]) => new Map(l.map(([id, uretim, fasona, donen]) => [id, { uretim, fasona, net: uretim - fasona + donen }]));
    const acik = [ana, parti(2, 6), parti(3, 4)], p4Kapali = [ana, parti(2, 6), parti(3, 4, { kapali: true })];
    assert.equal(dagitimCiktisi(acik, h()), 0);
    assert.equal(dagitimCiktisi(acik, h([1, 10, 0, 0])), 10);
    assert.equal(dagitimCiktisi(acik, h([1, 10, 0, 0], [3, 0, 4, 0])), 6);
    assert.equal(dagitimCiktisi(acik, h([1, 10, 0, 0], [2, 0, 6, 6])), 10, 'ara fasondan dönüp sonrakini bekleyen');
    assert.equal(dagitimCiktisi(acik, h([1, 10, 0, 0], [2, 0, 12, 6], [3, 0, 4, 4])), 4, 'art arda ikinci fasonda');
    assert.equal(dagitimCiktisi(p4Kapali, h([1, 10, 0, 0], [3, 0, 4, 4])), 6, 'biten partinin çıktısı ötekinin değildir');
    assert.equal(dagitimCiktisi(p4Kapali, h([1, 10, 0, 0], [3, 0, 4, 3])), 6, 'biten partide 1 hurda');
    assert.equal(dagitimCiktisi(p4Kapali, h([1, 10, 0, 0], [2, 0, 6, 0], [3, 0, 4, 4])), 0);
    assert.equal(dagitimCiktisi(p4Kapali, h([1, 10, 0, 0])), 6, 'göndermeden iptal edilen parti');
    assert.equal(dagitimCiktisi(p4Kapali, h([1, 10, 0, 0], [3, 0, 4, 0])), 6, 'parçası firmadayken iptal edilen parti');
    assert.equal(dagitimCiktisi(p4Kapali, h([1, 6, 0, 0], [3, 0, 4, 4])), 2, 'ana emir eksik ürettiyse gönderilen kapananındır');
    assert.equal(dagitimCiktisi(p4Kapali, h([1, 6, 0, 0])), 6);
    assert.equal(dagitimCiktisi(p4Kapali, h([2, 6, 0, 0], [3, 4, 4, 4])), 6, 'partiler kendi üretiyor');
    assert.equal(dagitimCiktisi([ana, parti(2, 10), parti(3, 4, { kapali: true, katildi: true })], h([1, 10, 0, 0], [3, 0, 4, 4])), 10, 'katılan kolun parçası açık partinindir');
    const arz = (bekleyen: number) => (uretimArzlari([cikti({ emirId: 2, hedef: 6, dagitim: 1 }), cikti({ emirId: 3, hedef: 4, dagitim: 1 }), cikti({ emirId: 9, hedef: 5, dagitim: 8 })], new Map(), new Map([[1, bekleyen]])).get(YARI) ?? []).map((x) => [x.emirId, x.miktar]);
    assert.deepEqual((uretimArzlari([cikti({ emirId: 2, hedef: 2, kayip: 5, dagitim: 1 }), cikti({ emirId: 3, hedef: 8, dagitim: 1 })], new Map(), new Map([[1, 4]])).get(YARI) ?? []).map((x) => [x.emirId, x.miktar]), [[3, 4]], 'kaybı hedefini aşan parti ötekinin kalanını değiştirmez');
    assert.deepEqual((uretimArzlari([cikti({ emirId: 2, hedef: 6, donenSaglam: 6, dagitim: 1 }), cikti({ emirId: 3, hedef: 4, dagitim: 1 })], new Map(), new Map([[1, 10]])).get(YARI) ?? []), [], 'dönen ile bekleyen aynı toplamdadır');
    assert.deepEqual((uretimArzlari([cikti({ emirId: 2, hedef: 6, donenSaglam: 6, dagitim: 1 }), cikti({ emirId: 3, hedef: 4, dagitim: 1 })], new Map(), new Map([[1, 6]])).get(YARI) ?? []).map((x) => [x.emirId, x.miktar]), [[3, 4]]);
    assert.deepEqual([arz(0), arz(7), arz(10)], [[[2, 6], [3, 4], [9, 5]], [[3, 3], [9, 5]], [[9, 5]]]);
  });

  test('K3, K16: içeride biten emirde gün kuralı sürer, fason yazısı çıkmaz', () => {
    const s = ym({}, new Map([[YARI, [ic('2026-11-09', 10)]]]));
    assert.deepEqual([s.net, s.fasondan], [10, 0]);
    const yetisen = ym({}, new Map([[YARI, [ic('2026-11-04', 10)]]]));
    assert.deepEqual([yetisen.net, yetisen.fasondan], [0, 0]);
  });

  test('K4, K9: çıktı bir kez sayılır: ihtiyaç 14 ise eksik 4; 6 ve 6 paylaşılınca eksik 2, ikinci işin gününde', () => {
    assert.deepEqual([ym(talep([5, 14]), new Map([[YARI, [fason(10)]]])).net], [4]);
    const s = ym(talep([3, 6], [7, 6]), new Map([[YARI, [fason(10)]]]));
    assert.deepEqual([s.net, s.fasondan, s.eksikTarihi], [2, 10, '2026-11-09']);
  });

  test('K10, R4: günü yetişen satın alma ve iç üretim önce düşer; fason yalnız açığı kapatır', () => {
    const gelisler = new Map([[YARI, [{ tarih: '2026-11-05', miktar: '6' }]]]);
    const s = ym({ ...talep([3, 6], [7, 6]), gelisler }, new Map([[YARI, [fason(6)]]]));
    assert.deepEqual([s.net, s.fasondan], [0, 6]);
    const bol = ym({}, new Map([[YARI, [fason(10), ic('2026-11-04', 10)]]]));
    assert.deepEqual([bol.net, bol.fasondan], [0, 0], 'iç üretim yetişiyorsa yazı çıkmaz');
  });

  test('K17: ihtiyaçtan artan fason emniyet payını da kapatır', () => {
    const s = ym({ kritik: new Map([[YARI, '5']]) }, new Map([[YARI, [fason(12)]]]));
    assert.deepEqual([s.net, s.emniyetPayi, s.fasondan], [3, 3, 12]);
  });

  test('satın alma görünmeyene düşen miktar da null (1545 a)', () => {
    assert.equal(ym({ gelisler: null }, new Map([[YARI, [fason(10)]]])).fasondan, null);
  });
});

// 4498 D1 (Risk B1, Test eksik 1): ağaçtaki ara yarı mamulün açık emri karşıladığı payı aşağı açtırmaz. Ağaç: kök > A (2 adet) > B (3 adet) > HAM
// (1 kg); A'nın yanında doğrudan C (1 kg). Toplamlar kök 10 adet içindir. Veriler uydurmadır.
describe('plan: MRP, ara yarı mamulün açık emri ağaçta arz (4498 D1)', () => {
  const A = 501, B = 502, H = 503, C = 504;
  const agac: AgacDugumuOzeti[] = [
    { ust: null, malzemeId: A, toplamMiktar: 20, acilir: true },
    { ust: 0, malzemeId: B, toplamMiktar: 60, acilir: true },
    { ust: 1, malzemeId: H, toplamMiktar: 60, acilir: false },
    { ust: null, malzemeId: C, toplamMiktar: 10, acilir: false },
  ];
  test('arz yokken ağacın yaprak toplamı', () => {
    assert.deepEqual([...arzliAgacYapraklari(agac, new Map())], [[H, 60], [C, 10]]);
  });
  test('B\'nin açık emri 60: HAM açılmaz, C değişmez; arz tükenir', () => {
    const kalan = new Map([[B, 60]]);
    assert.deepEqual([...arzliAgacYapraklari(agac, kalan)], [[H, 0], [C, 10]]);
    assert.equal(kalan.get(B), 0);
  });
  test('kısmi arz: B 24 -> HAM 36; A 5 (dörtte biri) -> B ihtiyacı 45, B 24 ile HAM 21', () => {
    assert.equal(arzliAgacYapraklari(agac, new Map([[B, 24]])).get(H), 36);
    assert.equal(arzliAgacYapraklari(agac, new Map([[A, 5], [B, 24]])).get(H), 21);
  });
  test('arz ağaçlar arasında paylaşılır: aynı kalan haritasıyla ikinci ağaç kalanı kullanır', () => {
    const kalan = new Map([[B, 40]]);
    assert.equal(arzliAgacYapraklari(agac, kalan).get(H), 20);
    assert.equal(arzliAgacYapraklari(agac, kalan).get(H), 60);
  });
  test('arz düğüm ihtiyacından fazlaysa yalnız ihtiyaç kadar düşer; artan sonraki ağaca kalır, alt düğüm eksiye inmez', () => {
    const kalan = new Map([[B, 100]]);
    assert.deepEqual([...arzliAgacYapraklari(agac, kalan)], [[H, 0], [C, 10]]);
    assert.equal(kalan.get(B), 40);
    assert.deepEqual([...arzliAgacYapraklari(agac, kalan)], [[H, 20], [C, 10]], 'ikinci ağaç artan 40\'ı kullanır');
    assert.equal(kalan.get(B), 0);
    assert.equal(arzliAgacYapraklari(agac, kalan).get(H), 60, 'arz bitti: üçüncü ağaç tam açılır');
  });
  test('açılmayan düğümün arzı kullanılmaz (yaprak doğrudan netlemede düşer)', () => {
    assert.deepEqual(arzliAgacYapraklari(agac, new Map([[H, 60]])).get(H), 60);
  });
});

// 4620 D7d1 (8 a): mamul ve yarı mamulde sayılan serbest = yürürlükteki + revizyonu bilinmeyen; farklı revizyon sayılmaz.
describe('plan: MRP serbest stoğun revizyon ayrımı (4620 D7d1)', () => {
  const r = (yururlukte: string | null, ayni: string, farkli: string, bilinmiyor: string) => ({ yururlukte, ayni, farkli, farkliRevizyonlar: farkli === '0' ? [] : ['B'], bilinmiyor });
  test('mamul ve yarı mamulde aynı + bilinmeyen sayılır, farklı ayrı görünür', () => {
    for (const tur of ['mamul', 'yarimamul']) {
      assert.deepEqual(revizyonluSerbest(tur, '16.5', r('C', '10.25', '4', '2.25')), { serbest: '12.5', revizyon: { yururlukte: 'C', farkli: 4, farkliRevizyonlar: ['B'], bilinmiyor: 2.25 } }, tur);
    }
  });
  test('hammadde, ticari mal ve türü bilinmeyen kart bugünkü gibi; kırılım yoksa bugünkü gibi', () => {
    for (const tur of ['hammadde', 'ticari_mal', 'sarf', null, undefined]) assert.deepEqual(revizyonluSerbest(tur, '16', r('C', '10', '4', '2')), { serbest: '16', revizyon: null }, String(tur));
    assert.deepEqual(revizyonluSerbest('mamul', '16', undefined), { serbest: '16', revizyon: null });
  });
  test('yürürlükte revizyonu olmayan kartta ayrım yok: serbest aynen, revizyon boş kırılım', () => {
    assert.deepEqual(revizyonluSerbest('mamul', '16', r(null, '16', '0', '0')), { serbest: '16', revizyon: { yururlukte: null, farkli: 0, farkliRevizyonlar: [], bilinmiyor: 0 } });
  });
  test('ondalık toplam kayan nokta artığı bırakmaz', () => {
    assert.equal(revizyonluSerbest('yarimamul', '0.3', r('C', '0.1', '0', '0.2')).serbest, '0.3');
  });
});

// 4620 D7d2a (9 a; Risk 1-3, Test A1-A9): sahipsiz ara lot aynı ürün ve revizyondaki açık emrin OP <= son OP ihtiyacından düşer.
describe('plan: MRP sahipsiz üretim lotu düşümü (4620 D7d2a)', () => {
  const URUN = 50;
  type Lot = Parameters<typeof lotAtamalariKurali>[0][number];
  type Emir = Parameters<typeof lotAtamalariKurali>[1][number] & { uygun: boolean };
  const lotAtamalari = (lotlar: readonly Lot[], emirler: readonly Emir[]) => lotAtamalariKurali(lotlar, emirler, new Map(lotlar.map((l) => [l.id,
    new Map(emirler.filter((e) => e.uygun).map((e) => [e.id, { opNo: l.sonOpNo, gecilen: [10, 20] }]))])));
  const lot = (id: number, ek: Partial<Lot> = {}): Lot => ({
    rotadakiOpNo: 20, id, lotNo: `UL-ORN-${String(id)}`, urunMalzemeNo: URUN, rotaRevizyonuId: 7, mamulRevizyonu: 'C', sonOpNo: 20, belirsiz: false, adet: 4, kalite: 'serbest', engel: null, ...ek,
  });
  const emir = (id: number, ek: Partial<Emir> = {}): Emir => ({
    id, no: `E-${String(id)}`, malzemeNo: URUN, adet: 10, teslim: '2026-11-10', uygun: true, parcaRevizyonu: 'c ', ustKayit: false, ...ek,
  });

  test('A1/A3 tek kullanım: lot en erken teslimli emre, eşitte düşük emir id; kalan başka emre geçmez (Test c)', () => {
    const l = lotAtamalari([lot(1, { adet: 12 })], [emir(3, { teslim: '2026-11-12' }), emir(5, { teslim: '2026-11-08' }), emir(4, { teslim: '2026-11-08' })]);
    assert.deepEqual(l.map((x) => [x.lotNo, x.emirNo, x.dusulen, x.opNo, x.neden]), [['UL-ORN-1', 'E-4', 10, 20, null]]);
  });
  test('A2 iki lot tek emir: emir kalanı lotlar arasında tutulur; dolunca sonraki emre', () => {
    const l = lotAtamalari([lot(2, { adet: 7 }), lot(1, { adet: 6 })], [emir(1), emir(2, { teslim: null })]);
    assert.deepEqual(l.map((x) => [x.lotNo, x.emirNo, x.dusulen]), [['UL-ORN-1', 'E-1', 6], ['UL-ORN-2', 'E-1', 4]]);
  });
  test('eşleşme: ürün, lotu alabilen iş ve MM rev (boşluk ve harf büyüklüğü gözetilmez); null eşit sayılmaz; üst kayıt aday değil', () => {
    for (const [ad, l, e] of [
      ['başka ürün', lot(1), emir(1, { malzemeNo: 99 })], ['lotu alamayan iş', lot(1), emir(1, { uygun: false })], ['MM rev', lot(1), emir(1, { parcaRevizyonu: 'B' })],
      ['lot MM null', lot(1, { mamulRevizyonu: null }), emir(1)],
      ['emir MM null', lot(1), emir(1, { parcaRevizyonu: null })], ['üst kayıt', lot(1), emir(1, { ustKayit: true })],
      ['iki MM null', lot(1, { mamulRevizyonu: null }), emir(1, { parcaRevizyonu: null })],
    ] as const) assert.deepEqual(lotAtamalari([l], [e]), [], ad);
  });
  test('Risk 1: engelli lot (son adım bitmiş, statüsüz) düşmez ve görünmez; karar bekleyen ve red yok', () => {
    assert.deepEqual(lotAtamalari([lot(1, { engel: 'Lot son adımı bitirmiş' }), lot(2, { kalite: 'karar_bekliyor' }), lot(3, { kalite: 'red' })], [emir(1)]), []);
  });
  test('A5 şartlı ve belirsiz düşmez, emirde görünür; emrin kalanını tüketmez', () => {
    const l = lotAtamalari([lot(1, { kalite: 'sartli' }), lot(2, { belirsiz: true }), lot(3, { adet: 10 })], [emir(1)]);
    assert.deepEqual(l.map((x) => [x.lotNo, x.dusulen, x.neden, x.opNo]), [['UL-ORN-1', 0, 'sartli', 20], ['UL-ORN-2', 0, 'belirsiz', null], ['UL-ORN-3', 10, null, 20]]);
  });
  test('5647: emirde geçilen operasyon numarayla değil listeyle bilinir; araya giren büyük numaralı operasyondan çıkan lot sonrakileri düşürmez', () => {
    const atanan = lotAtamalariKurali([lot(1, { sonOpNo: 40 })], [emir(1)], new Map([[1, new Map([[1, { opNo: 40, gecilen: [10, 40] }]])]]));
    assert.deepEqual(atanan.map((x) => [x.opNo, x.dusulen]), [[40, 4]]);
    const satirlar = [[HAM, 10], [YARI, 40], [HAM2, 20], [HAM2, 30]].map(([malzemeNo, opNo]) => ({ malzemeNo: malzemeNo!, opNo: opNo!, brut: '10' }));
    assert.deepEqual([...hazirLotDusumu(satirlar, atanan)], [[HAM, 4], [YARI, 4]]);
  });
  test('5647: ağaçta lotun kendi işindeki değil rotadaki numarası geçerlidir; rotada bulunmayan operasyonun lotu ağaca girmez', () => {
    assert.deepEqual(agacLotAdaylari([lot(1, { sonOpNo: 40, rotadakiOpNo: 20 }), lot(2, { rotadakiOpNo: null })], []).map((x) => [x.id, x.sonOpNo]), [[1, 20]]);
  });

  const girdi = (hazirLotlar: MrpGirdisi['hazirLotlar'], sarflar: MrpGirdisi['sarflar'] = []): MrpGirdisi => ({
    ...temel, emirler: [{ id: 1, no: 'E-1', baslama: null }], ihtiyaclar: new Map([[1, [{ malzemeNo: HAM, opNo: 10, brut: '6' }, { malzemeNo: HAM, opNo: 20, brut: '2' }, { malzemeNo: HAM2, opNo: 30, brut: '3' }]]]),
    serbest: new Map(), sarflar, hazirLotlar,
  });
  const h = (dusulen: number, opNo: number | null = 20, neden: 'sartli' | 'belirsiz' | null = null) => ({ lotNo: 'UL-ORN-1', emirId: 1, emirNo: 'E-1', emirAdet: 10, opNo, adet: 4, dusulen, neden, dugumMalzemeId: null, gecilen: opNo === null ? [] : [10, 20] });
  test('A4 düşüm emrin OP <= son OP satırlarından, oranla; OP > son OP değişmez; satırda hazır lot', () => {
    const l = mrpSatirlari(girdi([h(4)]));
    assert.deepEqual([satir(l, HAM)!.brut, satir(l, HAM2)!.brut], [4.8, 3], 'HAM (6 + 2) x 6/10; HAM2 OP30 aynen');
    assert.deepEqual(satir(l, HAM)!.hazirLotlar.map((x) => x.lotNo), ['UL-ORN-1']);
    assert.deepEqual(satir(l, HAM2)!.hazirLotlar, [], 'OP30 satırına dokunmaz');
  });
  test('A4 düşüm kalan brütten büyükse eksiye inmez; satır hazır lotla brüt 0 görünür (stok bilinmiyor: net null)', () => {
    const s = satir(mrpSatirlari(girdi([h(10)], [{ emirId: 1, malzemeId: HAM, miktar: '3' }])), HAM)!;
    assert.deepEqual([s.brut, s.net, s.hazirLotlar.length], [0, null, 1]);
  });
  test('Risk 1 lotMrpEngeli: D7d3 engeli aynen; statüsüz lot engelli; statülü engelsiz lot düşebilir', () => {
    assert.equal(lotMrpEngeli('Lot son adımı (OP20) bitirmiş.', true), 'Lot son adımı (OP20) bitirmiş.');
    assert.match(lotMrpEngeli(null, false) ?? '', /Statüsüz/);
    assert.equal(lotMrpEngeli(null, true), null);
  });
  test('Risk 2 yuvarlama: düşüm aşağı, ihtiyaç yukarı (dört hane)', () => {
    const g = girdi([h(1)]);
    const l = mrpSatirlari({ ...g, ihtiyaclar: new Map([[1, [{ malzemeNo: HAM, opNo: 10, brut: '1' }]]]), hazirLotlar: [{ ...h(1), emirAdet: 3 }] });
    assert.equal(satir(l, HAM)!.brut, 0.6667, '1 - 0.3333 (0.33333 aşağı)');
  });
  test('A5 şartlı ve belirsiz lot satırda görünür, brüt değişmez', () => {
    const l = mrpSatirlari(girdi([h(0, 20, 'sartli'), { ...h(0, null, 'belirsiz'), lotNo: 'UL-ORN-2' }]));
    assert.deepEqual([satir(l, HAM)!.brut, satir(l, HAM)!.hazirLotlar.map((x) => x.neden)], [8, ['sartli', 'belirsiz']]);
    assert.deepEqual(satir(l, HAM2)!.hazirLotlar.map((x) => x.neden), ['belirsiz'], 'belirsiz son adım bütün satırlarda görünür');
  });
});


// 4620 D7d2b (9 a; Test T2b-1..12): emri olmayan açılan ürünün ya da ara YM düğümünün sahipsiz lotu ağaçta düşer.
describe('plan: MRP sahipsiz lot ağaçta (4620 D7d2b)', () => {
  const R = 60; const Y = 61; const H1 = 70; const H2 = 71; const H3 = 72;
  const lotu = (ek: Partial<Parameters<typeof lotluAgacYapraklari>[2] extends infer G ? G extends { lotlar: readonly (infer L)[] } ? L : never : never> = {}) => ({
    id: 1, lotNo: 'UL-ORN-1', urunMalzemeNo: R, rotaRevizyonuId: 7, mamulRevizyonu: 'C', sonOpNo: 20, adet: 6, ...ek,
  });
  const girdi = (lotlar: ReturnType<typeof lotu>[], ek: { kalan?: Map<number, number>; rev?: Map<number, string>; kok?: { malzemeId: number; revizyonId: number | null; miktar: number } } = {}) => ({
    lotlar, lotKalan: ek.kalan ?? new Map(lotlar.map((l) => [l.id, l.adet])), yururlukteRev: ek.rev ?? new Map([[R, 'c'], [Y, 'B']]),
    kok: ek.kok ?? { malzemeId: R, revizyonId: 7, miktar: 10 },
  });
  // Kök R 10 adet: H1 OP10 (1/adet), H2 OP30 (2/adet).
  const duz: AgacDugumuOzeti[] = [
    { ust: null, malzemeId: H1, toplamMiktar: 10, acilir: false, opNo: 10 },
    { ust: null, malzemeId: H2, toplamMiktar: 20, acilir: false, opNo: 30 },
  ];
  // Kök R 10 adet: Y OP10 (1/adet, rota 8) altında H1 OP10, H2 OP30; kökte H3 OP20 (0,5/adet).
  const ara: AgacDugumuOzeti[] = [
    { ust: null, malzemeId: Y, toplamMiktar: 10, acilir: true, opNo: 10, revizyonId: 8 },
    { ust: 0, malzemeId: H1, toplamMiktar: 10, acilir: false, opNo: 10 },
    { ust: 0, malzemeId: H2, toplamMiktar: 20, acilir: false, opNo: 30 },
    { ust: null, malzemeId: H3, toplamMiktar: 5, acilir: false, opNo: 20 },
  ];
  const yap = (d: AgacDugumuOzeti[], g?: ReturnType<typeof girdi>, arz = new Map<number, number>()) => lotluAgacYapraklari(d, arz, g);

  test('T2b-1 emri olmayan açılan ürün: 6 adet OP20 lotu OP<=20 çocuğu 4 adetlik, OP30 çocuğu 10 adetlik açar', () => {
    const r = yap(duz, girdi([lotu()]));
    assert.deepEqual([...r.yapraklar], [[H1, 4], [H2, 20]]);
    assert.deepEqual(r.kullanimlar.map((k) => [k.lot.lotNo, k.dugumMalzemeId, k.adet, k.yapraklar]), [['UL-ORN-1', R, 6, [H1]]]);
  });
  test('T2b-2 ara YM düğümü: aynı oran düğümde; üst ürünün öteki çocuğu değişmez', () => {
    const r = yap(ara, girdi([lotu({ urunMalzemeNo: Y, rotaRevizyonuId: 8, mamulRevizyonu: 'b' })]));
    assert.deepEqual([...r.yapraklar], [[H1, 4], [H2, 20], [H3, 5]]);
    assert.deepEqual(r.kullanimlar.map((k) => [k.dugumMalzemeId, k.yapraklar]), [[Y, [H1]]]);
  });
  test('T2b-3 birim pay > 1 ve aşağı yuvarlama: 2/adet çocuk 2 x k azalır; kesirli düşüm dört haneye aşağı', () => {
    assert.equal(yap([{ ust: null, malzemeId: H1, toplamMiktar: 20, acilir: false, opNo: 10 }], girdi([lotu()])).yapraklar.get(H1), 8);
    const r = yap([{ ust: null, malzemeId: H1, toplamMiktar: 3, acilir: false, opNo: 10 }], girdi([lotu({ adet: 1 })], { kok: { malzemeId: R, revizyonId: 7, miktar: 3 } }));
    assert.equal(r.yapraklar.get(H1), 2);
    const k = yap([{ ust: null, malzemeId: H1, toplamMiktar: 1, acilir: false, opNo: 10 }], girdi([lotu({ adet: 1 })], { kalan: new Map([[1, 1 / 3]]), kok: { malzemeId: R, revizyonId: 7, miktar: 1 } }));
    assert.equal(Math.round(k.yapraklar.get(H1)! * 10_000) / 10_000, 0.6667, '1 - 0.3333 (0.33333 aşağı; satır dört haneye yuvarlar)');
  });
  test('T2b-4 D7d2a\'da emre atanan (düşülen, şartlı, belirsiz) lot ağaca girmez', () => {
    const l = (lotNo: string, ek = {}) => ({ id: 1, lotNo, urunMalzemeNo: R, rotaRevizyonuId: 7, mamulRevizyonu: 'C', sonOpNo: 20, rotadakiOpNo: 20, belirsiz: false, adet: 6, kalite: 'serbest', engel: null, ...ek });
    const atanan = { lotNo: 'UL-A', emirId: 1, emirNo: 'E-1', emirAdet: 10, opNo: 20, adet: 6, dusulen: 0, neden: 'sartli' as const, dugumMalzemeId: null, gecilen: [10, 20] };
    assert.deepEqual(agacLotAdaylari([l('UL-A'), l('UL-B')], [atanan]).map((x) => x.lotNo), ['UL-B']);
  });
  test('T2b-5 revizyon: rota farklı, MM farklı, iki MM null, iki rota null düşmez (her biri ayrı)', () => {
    for (const [ad, g] of [
      ['rota farklı', girdi([lotu({ rotaRevizyonuId: 9 })])],
      ['MM farklı', girdi([lotu({ mamulRevizyonu: 'B' })])],
      ['iki MM null', girdi([lotu({ mamulRevizyonu: null })], { rev: new Map() })],
      ['iki rota null', girdi([lotu({ rotaRevizyonuId: null })], { kok: { malzemeId: R, revizyonId: null, miktar: 10 } })],
    ] as const) assert.deepEqual([...yap(duz, g).yapraklar], [[H1, 10], [H2, 20]], ad);
  });
  test('T2b-6 lot düğüm ihtiyacından büyük: düğüm kadar; kalan sonraki ağaca; toplam lot adedini geçmez; sıra lot id', () => {
    const g = girdi([lotu({ id: 2, lotNo: 'UL-ORN-2', adet: 15 }), lotu({ id: 1, adet: 3 })]);
    const r = yap(duz, g);
    assert.deepEqual([...r.yapraklar], [[H1, 0], [H2, 20]]);
    assert.deepEqual(r.kullanimlar.map((k) => [k.lot.lotNo, k.adet]), [['UL-ORN-1', 3], ['UL-ORN-2', 7]]);
    const ikinci = yap(duz, g);
    assert.deepEqual([[...ikinci.yapraklar], ikinci.kullanimlar.map((k) => k.adet)], [[[H1, 2], [H2, 20]], [8]], 'kalan 8 ikinci ağaçta');
    assert.deepEqual([...g.lotKalan.values()], [0, 0]);
  });
  test('T2b-7 YM açık emir arzı ihtiyacı karşılıyorsa lot kullanılmaz, kalanı başka ağaca geçer', () => {
    const g = girdi([lotu({ urunMalzemeNo: Y, rotaRevizyonuId: 8, mamulRevizyonu: 'B' })]);
    const r = yap(ara, g, new Map([[Y, 10]]));
    assert.deepEqual([[...r.yapraklar], r.kullanimlar.length, g.lotKalan.get(1)], [[[H1, 0], [H2, 0], [H3, 5]], 0, 6]);
  });
  test('T2b-8 şartlı, belirsiz, engelli, son OP bilinmeyen ve adetsiz lot aday değil', () => {
    const l = (id: number, ek = {}) => ({ id, lotNo: `UL-${String(id)}`, urunMalzemeNo: R, rotaRevizyonuId: 7, mamulRevizyonu: 'C', sonOpNo: 20, rotadakiOpNo: 20, belirsiz: false, adet: 6, kalite: 'serbest', engel: null, ...ek });
    assert.deepEqual(agacLotAdaylari([l(1, { kalite: 'sartli' }), l(2, { belirsiz: true }), l(3, { engel: 'Son OP' }), l(4, { sonOpNo: null }), l(5, { adet: null }), l(6)], []).map((x) => x.id), [6]);
  });
  test('T2b-10 satırlar: açılan ürün satırında emirsiz kayıt, yaprak satırında azalttığı lot; arzliAgacYapraklari lotsuz aynı', () => {
    const r = yap(ara, girdi([lotu({ urunMalzemeNo: Y, rotaRevizyonuId: 8, mamulRevizyonu: 'B' })]));
    const k = agacLotKayitlari(r.kullanimlar);
    const beklenen = { lotNo: 'UL-ORN-1', emirId: null, emirNo: null, emirAdet: null, opNo: 20, adet: 6, dusulen: 6, neden: null, dugumMalzemeId: Y, gecilen: [] };
    assert.deepEqual([k.kok, [...k.yaprak]], [[beklenen], [[H1, [beklenen]]]]);
    assert.deepEqual([...arzliAgacYapraklari(ara, new Map())], [[H1, 10], [H2, 20], [H3, 5]]);
  });
  test('T2b-11 lotun son OP\'sindeki çocuk da k adetlik azalır (OP <= sonOp; OP20 lotu, OP20 çocuğu)', () => {
    const r = yap([{ ust: null, malzemeId: H3, toplamMiktar: 5, acilir: false, opNo: 20 }, { ust: null, malzemeId: H2, toplamMiktar: 20, acilir: false, opNo: 30 }], girdi([lotu()]));
    assert.deepEqual([...r.yapraklar], [[H3, 2], [H2, 20]], 'H3 0,5/adet: 5 - 6 x 0,5');
  });
  test('T2b-12 aynı düğüme eşleşen iki lot: önce küçük id; büyük id\'nin kalanı sonraki ağaca geçer', () => {
    const g = girdi([lotu({ id: 9, lotNo: 'UL-ORN-9', adet: 6 }), lotu({ id: 4, lotNo: 'UL-ORN-4', adet: 6 })]);
    assert.deepEqual(yap(duz, g).kullanimlar.map((k) => [k.lot.lotNo, k.adet]), [['UL-ORN-4', 6], ['UL-ORN-9', 4]]);
    assert.deepEqual(yap(duz, g).kullanimlar.map((k) => [k.lot.lotNo, k.adet]), [['UL-ORN-9', 2]], 'ikinci ağaçta yalnız 9\'un kalanı');
    assert.deepEqual([g.lotKalan.get(4), g.lotKalan.get(9)], [0, 0]);
  });
  test('T2b-13 (Risk K2) emniyet payı açılan ürünün netini büyütür ama ağaca açılmaz: düşüm lot payını aşmaz (yaprak = açılan x birim - lot payı)', () => {
    // YARI brüt 10, stok 0: açılan 10; kritik 5 ile net 15 olur, ağaç yine 10 açılır. HAM OP10 0,4/adet; 6 adetlik OP20 lotu 6 x 0,4 = 2,4 düşer.
    const g: MrpGirdisi = { ...temel, emirler: [{ id: 1, no: 'E-1', baslama: null }], ihtiyaclar: new Map([[1, [{ malzemeNo: YARI, opNo: 20, brut: '10' }]]]),
      baslangiclar: new Map(), serbest: new Map([[YARI, '0'], [HAM, '0']]) };
    assert.deepEqual([...acilacakUrunler(g)], [[YARI, 10]]);
    const r = lotluAgacYapraklari([{ ust: null, malzemeId: HAM, toplamMiktar: 4, acilir: false, opNo: 10 }], new Map(), {
      lotlar: [lotu({ urunMalzemeNo: YARI })], lotKalan: new Map([[1, 6]]), yururlukteRev: new Map([[YARI, 'C']]), kok: { malzemeId: YARI, revizyonId: 7, miktar: 10 } });
    const ek = { agaclar: new Map([[YARI, new Map([...r.yapraklar].map(([no, m]) => [no, m / 10]))]]), agacLotlari: new Map([[YARI, agacLotKayitlari(r.kullanimlar)]]) };
    const yuvarla = (x: number | undefined) => Math.round((x ?? NaN) * 10_000) / 10_000;
    const emniyetli = mrpSatirlari({ ...g, ...ek, kritik: new Map([[YARI, '5']]) });
    assert.deepEqual([satir(emniyetli, YARI)!.net, satir(emniyetli, YARI)!.emniyetPayi], [15, 5]);
    assert.equal(yuvarla(satir(emniyetli, HAM)!.brut), 1.6, '10 x 0,4 - 2,4; emniyet ağaca açılsaydı oran 15 x 0,16 = 2,4 olurdu');
    assert.equal(yuvarla(satir(mrpSatirlari({ ...g, ...ek }), HAM)!.brut), 1.6, 'emniyetsiz aynı');
  });
});

describe('5138 dağıtılmış ana işin ihtiyacı', () => {
  const satir = (malzemeNo: number, opNo: number, brut: string) => ({ malzemeNo, opNo, brut });
  const sarf = (emirId: number, malzemeId: number, miktar: string) => ({ emirId, malzemeId, miktar });
  const tamam = [10, 20].map((opNo) => ({ uretimEmriId: 2, opNo, durum: 'tamam' }));
  test('bitmemiş adımın malzemesi istenmez; o adımın satırı bitmiş adımın karşılanmasını değiştirmez', () => {
    const l = new Map([[2, [satir(HAM, 10, '45'), satir(HAM, 20, '2'), satir(HAM2, 20, '2')]]]);
    for (const durum of ['bekliyor', 'calisiyor']) {
      const adimlar = [tamam[0]!, { uretimEmriId: 2, opNo: 20, durum }, { uretimEmriId: 1, opNo: 20, durum: 'tamam' }];
      assert.deepEqual(ustKayitIhtiyaclari(l, adimlar, [2], [sarf(2, HAM, '45')]).get(2), []);
      assert.deepEqual(ustKayitIhtiyaclari(l, adimlar, [2], [sarf(2, HAM, '30')]).get(2), [satir(HAM, 10, '45')]);
    }
  });
  test('yalnız karşılanmamış malzemenin satırları kalır, öteki emirlere dokunulmaz', () => {
    const acik = [satir(HAM, 10, '45')];
    const l = ustKayitIhtiyaclari(new Map([[1, acik], [2, [satir(HAM, 10, '45'), satir(HAM2, 20, '18')]], [3, null]]), tamam, [2, 3], [sarf(1, HAM, '45'), sarf(2, HAM, '20'), sarf(2, HAM, '10'), sarf(2, HAM2, '18')]);
    assert.deepEqual([...l], [[1, acik], [2, [satir(HAM, 10, '45')]], [3, []]]);
  });
  test('malzeme iki adımda isteniyorsa toplamına bakılır; birkaç gram kalan satır açmaz', () => {
    const iki = [satir(HAM, 10, '30'), satir(HAM, 20, '15')];
    assert.deepEqual(ustKayitIhtiyaclari(new Map([[2, iki]]), tamam, [2], [sarf(2, HAM, '30')]).get(2), iki);
    assert.deepEqual(ustKayitIhtiyaclari(new Map([[2, iki]]), tamam, [2], [sarf(2, HAM, '44.998')]).get(2), []);
  });
});

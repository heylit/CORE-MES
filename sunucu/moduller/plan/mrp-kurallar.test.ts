import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { acilacakUrunler, arzliAgacYapraklari, lotAtamalari, lotMrpEngeli, mrpSatirlari, revizyonluSerbest, sonBitisler, uretimArzlari, type AgacDugumuOzeti, type MrpGirdisi } from './mrp-kurallar.ts';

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
const satir = (l: ReturnType<typeof mrpSatirlari>, no: number) => l.find((x) => x.malzemeNo === no);

describe('plan: MRP ihtiyaç kuralı (1472 M1)', () => {
  test('stok en erken tüketime düşer; net eksik, ihtiyaç ve eksik günü; emirler tüketim sırasıyla', () => {
    const h = satir(mrpSatirlari(temel), HAM)!;
    assert.deepEqual(
      [h.brut, h.serbest, h.net, h.ihtiyacTarihi, h.eksikTarihi, h.emirler, h.acildi],
      [13, 4, 9, '2026-11-02', '2026-11-02', ['E-2', 'E-1'], false],
    );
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
  const lot = (id: number, ek: Partial<Parameters<typeof lotAtamalari>[0][number]> = {}) => ({
    id, lotNo: `UL-ORN-${String(id)}`, urunMalzemeNo: URUN, rotaRevizyonuId: 7, mamulRevizyonu: 'C', sonOpNo: 20, belirsiz: false, adet: 4, kalite: 'serbest', engel: null, ...ek,
  });
  const emir = (id: number, ek: Partial<Parameters<typeof lotAtamalari>[1][number]> = {}) => ({
    id, no: `E-${String(id)}`, malzemeNo: URUN, adet: 10, teslim: '2026-11-10', rotaRevizyonuId: 7, parcaRevizyonu: 'c ', ustKayit: false, ...ek,
  });

  test('A1/A3 tek kullanım: lot en erken teslimli emre, eşitte düşük emir id; kalan başka emre geçmez (Test c)', () => {
    const l = lotAtamalari([lot(1, { adet: 12 })], [emir(3, { teslim: '2026-11-12' }), emir(5, { teslim: '2026-11-08' }), emir(4, { teslim: '2026-11-08' })]);
    assert.deepEqual(l.map((x) => [x.lotNo, x.emirNo, x.dusulen, x.opNo, x.neden]), [['UL-ORN-1', 'E-4', 10, 20, null]]);
  });
  test('A2 iki lot tek emir: emir kalanı lotlar arasında tutulur; dolunca sonraki emre', () => {
    const l = lotAtamalari([lot(2, { adet: 7 }), lot(1, { adet: 6 })], [emir(1), emir(2, { teslim: null })]);
    assert.deepEqual(l.map((x) => [x.lotNo, x.emirNo, x.dusulen]), [['UL-ORN-1', 'E-1', 6], ['UL-ORN-2', 'E-1', 4]]);
  });
  test('eşleşme: ürün, rota rev ve MM rev (boşluk ve harf büyüklüğü gözetilmez); null eşit sayılmaz; üst kayıt aday değil', () => {
    for (const [ad, l, e] of [
      ['başka ürün', lot(1), emir(1, { malzemeNo: 99 })], ['rota rev', lot(1), emir(1, { rotaRevizyonuId: 8 })], ['MM rev', lot(1), emir(1, { parcaRevizyonu: 'B' })],
      ['lot rota null', lot(1, { rotaRevizyonuId: null }), emir(1)], ['lot MM null', lot(1, { mamulRevizyonu: null }), emir(1)],
      ['emir MM null', lot(1), emir(1, { parcaRevizyonu: null })], ['üst kayıt', lot(1), emir(1, { ustKayit: true })],
      ['iki MM null', lot(1, { mamulRevizyonu: null }), emir(1, { parcaRevizyonu: null })], ['iki rota null', lot(1, { rotaRevizyonuId: null }), emir(1, { rotaRevizyonuId: null })],
    ] as const) assert.deepEqual(lotAtamalari([l], [e]), [], ad);
  });
  test('Risk 1: engelli lot (son adım bitmiş, statüsüz) düşmez ve görünmez; karar bekleyen ve red yok', () => {
    assert.deepEqual(lotAtamalari([lot(1, { engel: 'Lot son adımı bitirmiş' }), lot(2, { kalite: 'karar_bekliyor' }), lot(3, { kalite: 'red' })], [emir(1)]), []);
  });
  test('A5 şartlı ve belirsiz düşmez, emirde görünür; emrin kalanını tüketmez', () => {
    const l = lotAtamalari([lot(1, { kalite: 'sartli' }), lot(2, { belirsiz: true }), lot(3, { adet: 10 })], [emir(1)]);
    assert.deepEqual(l.map((x) => [x.lotNo, x.dusulen, x.neden, x.opNo]), [['UL-ORN-1', 0, 'sartli', 20], ['UL-ORN-2', 0, 'belirsiz', null], ['UL-ORN-3', 10, null, 20]]);
  });

  const girdi = (hazirLotlar: MrpGirdisi['hazirLotlar'], sarflar: MrpGirdisi['sarflar'] = []): MrpGirdisi => ({
    ...temel, emirler: [{ id: 1, no: 'E-1', baslama: null }], ihtiyaclar: new Map([[1, [{ malzemeNo: HAM, opNo: 10, brut: '6' }, { malzemeNo: HAM, opNo: 20, brut: '2' }, { malzemeNo: HAM2, opNo: 30, brut: '3' }]]]),
    serbest: new Map(), sarflar, hazirLotlar,
  });
  const h = (dusulen: number, opNo: number | null = 20, neden: 'sartli' | 'belirsiz' | null = null) => ({ lotNo: 'UL-ORN-1', emirId: 1, emirNo: 'E-1', emirAdet: 10, opNo, adet: 4, dusulen, neden });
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


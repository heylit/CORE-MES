import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
  DAL_GECERSIZ, ONCUL_GECERSIZ, adimAdetleri, adimEksikleri, adimKalani, gorunenAdimlar, raftakiHatali, adimArdillari, adimOnculleri, baslatilabilirAdimlar, onculdenGelen, oncekiBitmediIhlali, onculGirdisiIhlali, siraDisiBaslatmaUyarisi,
} from './kurallar.ts';
import type { OnculluAdim, ParalelAdim } from './kurallar.ts';

const adim = (sira: number, ek: Partial<OnculluAdim> = {}): OnculluAdim => ({ id: sira * 10, sira, bagimlilik: 'bekleyen', ...ek });
const idler = (adimlar: readonly OnculluAdim[], a: OnculluAdim): { id: number; tur: string; devirAdedi: number | null }[] =>
  adimOnculleri(adimlar, a).map((o) => ({ id: o.adim.id, tur: o.tur, devirAdedi: o.devirAdedi }));

describe('1248 a: adimOnculleri (plan, terminal ve rota için tek kural)', () => {
  test('liste yoksa plan motorunun bagOf kuralı (982 a): bağımsızlar birikir, sonraki adım hepsini bekler; akışlı yalnız en yakına', () => {
    const a = [adim(1), adim(2, { bagimlilik: 'akisli', devirAdedi: 5 }), adim(3, { bagimlilik: 'bagimsiz' }), adim(4)];
    assert.deepEqual(idler(a, a[0]!), []);
    assert.deepEqual(idler(a, a[1]!), [{ id: 10, tur: 'akisli', devirAdedi: 5 }]);
    assert.deepEqual(idler(a, a[2]!), []);
    assert.deepEqual(idler(a, a[3]!), [{ id: 20, tur: 'bekleyen', devirAdedi: null }, { id: 30, tur: 'bekleyen', devirAdedi: null }]);
    const b = [adim(1), adim(2, { bagimlilik: 'bagimsiz' }), adim(3, { bagimlilik: 'akisli', devirAdedi: 2 })];
    assert.deepEqual(idler(b, b[2]!), [{ id: 10, tur: 'bekleyen', devirAdedi: null }, { id: 20, tur: 'akisli', devirAdedi: 2 }]);
  });

  test('ilk adım bağımsız olsa da bağımlı sayılır: zincir onda durur', () => {
    const a = [adim(1, { bagimlilik: 'bagimsiz' }), adim(2, { bagimlilik: 'bagimsiz' }), adim(3)];
    assert.deepEqual(idler(a, a[2]!).map((o) => o.id), [10, 20]);
  });

  test('listeli emir: dallar birbirini beklemez, birleştirme adımı bütün öncüllerini bekler', () => {
    // A: 1 -> 2; B: 3 -> 4; birleştirme 5 (2 bekleyen, 4 akışlı 10).
    const a = [
      adim(1, { onculler: [] }), adim(2, { onculler: [{ id: 10, tur: 'bekleyen', devirAdedi: null }] }),
      adim(3, { onculler: [] }), adim(4, { onculler: [{ id: 30, tur: 'bekleyen', devirAdedi: null }] }),
      adim(5, { onculler: [{ id: 20, tur: 'bekleyen', devirAdedi: null }, { id: 40, tur: 'akisli', devirAdedi: 10 }] }),
    ];
    assert.deepEqual(idler(a, a[2]!), [], 'dal başı bir önceki sırayı beklemez');
    assert.deepEqual(idler(a, a[3]!), [{ id: 30, tur: 'bekleyen', devirAdedi: null }]);
    assert.deepEqual(idler(a, a[4]!), [{ id: 20, tur: 'bekleyen', devirAdedi: null }, { id: 40, tur: 'akisli', devirAdedi: 10 }]);
  });

  test('5453: görünmeyen adım çıkınca onu bekleyen, onun öncülünü bekler; art arda görünmeyenlerde de dal başına düşmez', () => {
    const bekle = (...idler: number[]) => ({ onculler: idler.map((id) => ({ id, tur: 'bekleyen' as const, devirAdedi: null })) });
    const a = [adim(1, bekle()), adim(2, bekle(10)), adim(3, bekle(20)), adim(4, bekle(30, 20)), adim(5, bekle())];
    const gorunen = gorunenAdimlar(a, new Set([20, 30]));
    assert.deepEqual(gorunen.map((x) => [x.id, x.onculler!.map((o) => o.id)]), [[10, []], [40, [10]], [50, []]]);
    assert.deepEqual(gorunenAdimlar(a, new Set()), a);
    assert.deepEqual(a[3]!.onculler!.map((o) => o.id), [30, 20], 'okunan adım değişmez');
  });

  test('listede olmayan ya da sırası büyük öncül atlanır; bekleyen öncülün devir adedi okunmaz', () => {
    const a = [adim(1, { onculler: [] }), adim(2, { onculler: [{ id: 30, tur: 'bekleyen', devirAdedi: null }, { id: 99, tur: 'bekleyen', devirAdedi: null }, { id: 10, tur: 'bekleyen', devirAdedi: 4 }] }), adim(3, { onculler: [] })];
    assert.deepEqual(idler(a, a[1]!), [{ id: 10, tur: 'bekleyen', devirAdedi: null }]);
  });

  test('eski ve listeli adım aynı emirde: listesi null olan adım eski kuraldadır', () => {
    const a = [adim(1, { onculler: [] }), adim(2, { onculler: [] }), adim(3)];
    assert.deepEqual(idler(a, a[2]!), [{ id: 20, tur: 'bekleyen', devirAdedi: null }]);
  });
});

describe('1248 a: terminal kuralları çok öncüllü adımda', () => {
  type A = ParalelAdim & { istasyonId: number | null; fasonFirmaId: number | null };
  const a = (sira: number, ek: Partial<A> = {}): A => ({
    id: sira * 10, sira, opNo: sira * 10, durum: 'bekliyor', bagimlilik: 'bekleyen', devirAdedi: null, istasyonId: sira, fasonFirmaId: null, onculler: [], ...ek,
  });
  // A dalı 1, B dalı 2; 3 ikisini birleştirir (1 bekleyen, 2 akışlı 5).
  const adimlar = (d1: A['durum'], d2: A['durum']): A[] => [a(1, { durum: d1 }), a(2, { durum: d2 }), a(3, {
    onculler: [{ id: 10, tur: 'bekleyen', devirAdedi: null }, { id: 20, tur: 'akisli', devirAdedi: 5 }],
  })];

  test('dal başları birbirini beklemeden başlatılabilir; birleştirme öncüller gelince', () => {
    assert.deepEqual(baslatilabilirAdimlar(adimlar('bekliyor', 'bekliyor'), () => 0), [10, 20]);
    assert.deepEqual(baslatilabilirAdimlar(adimlar('tamam', 'calisiyor'), (_x, o) => (o.id === 20 ? 5 : 0)), [30]);
    assert.deepEqual(baslatilabilirAdimlar(adimlar('tamam', 'calisiyor'), () => 4), []);
  });

  test('başlatma uyarısı her öncülü ayrı söyler', () => {
    const x = adimlar('calisiyor', 'calisiyor');
    assert.equal(siraDisiBaslatmaUyarisi(x, x[2]!, (o) => (o.id === 20 ? 2 : 0)),
      "OP 10 bitmeden OP 30 başlatıldı. OP 20'den devir adedi (5) gelmeden OP 30 başlatıldı; gelen 2.");
    assert.equal(siraDisiBaslatmaUyarisi(x, x[1]!, 0), null, 'dal başı uyarı vermez');
  });

  test('bitirme reddi bitmemiş öncülü söyler; eksik en az gelen öncülden', () => {
    const x = adimlar('tamam', 'calisiyor');
    assert.match(oncekiBitmediIhlali(x, x[2]!) ?? '', /OP 20 bitmeden OP 30 bitirilemez/);
    assert.equal(oncekiBitmediIhlali(adimlar('tamam', 'tamam'), x[2]!), null);
    const eksik = adimEksikleri(x.map((y, n) => ({ ...y, saglamAdet: n === 0 ? 8 : null, saglam: n === 1 ? 3 : 0, kararBekliyor: 0, hurda: 0, hataliEmirde: 0 })));
    assert.equal(eksik.get(30), 3);
    assert.equal(eksik.get(20), null);
  });
});

describe('1248 a: açılış girdisinde dal ve öncül', () => {
  const ie = (sira: number, ek: Record<string, unknown> = {}) => ({ sira, opNo: sira * 10, ...ek });
  test('geçerli liste ve listesiz girdi kabul', () => {
    assert.equal(onculGirdisiIhlali([ie(1), ie(2)]), null);
    assert.equal(onculGirdisiIhlali([
      ie(1, { dal: 'A', onculler: [] }), ie(2, { dal: 'B', onculler: [] }),
      ie(3, { onculler: [{ opNo: 10, tur: 'bekleyen', devirAdedi: null }, { opNo: 20, tur: 'akisli', devirAdedi: 5 }] }),
    ]), null);
  });
  test('ileri, olmayan, yinelenen ya da kendisi olan öncül reddedilir', () => {
    assert.equal(onculGirdisiIhlali([ie(1, { onculler: [{ opNo: 20, tur: 'bekleyen', devirAdedi: null }] }), ie(2)]), ONCUL_GECERSIZ);
    assert.equal(onculGirdisiIhlali([ie(1), ie(2, { onculler: [{ opNo: 99, tur: 'bekleyen', devirAdedi: null }] })]), ONCUL_GECERSIZ);
    assert.equal(onculGirdisiIhlali([ie(1), ie(2, { onculler: [{ opNo: 20, tur: 'bekleyen', devirAdedi: null }] })]), ONCUL_GECERSIZ);
    assert.equal(onculGirdisiIhlali([ie(1), ie(2, {
      onculler: [{ opNo: 10, tur: 'bekleyen', devirAdedi: null }, { opNo: 10, tur: 'bekleyen', devirAdedi: null }],
    })]), ONCUL_GECERSIZ);
  });
  test('akışlı öncülde devir adedi zorunlu ve artı; bekleyende boş', () => {
    assert.equal(onculGirdisiIhlali([ie(1), ie(2, { onculler: [{ opNo: 10, tur: 'akisli', devirAdedi: null }] })]), ONCUL_GECERSIZ);
    assert.equal(onculGirdisiIhlali([ie(1), ie(2, { onculler: [{ opNo: 10, tur: 'akisli', devirAdedi: 0 }] })]), ONCUL_GECERSIZ);
    assert.equal(onculGirdisiIhlali([ie(1), ie(2, { onculler: [{ opNo: 10, tur: 'bekleyen', devirAdedi: 3 }] })]), ONCUL_GECERSIZ);
  });
  test('dal etiketi boş ya da uzun olamaz, öncül listesi olmadan verilmez', () => {
    assert.equal(onculGirdisiIhlali([ie(1, { dal: ' ', onculler: [] })]), DAL_GECERSIZ);
    assert.equal(onculGirdisiIhlali([ie(1, { dal: 'x'.repeat(21), onculler: [] })]), DAL_GECERSIZ);
    assert.equal(onculGirdisiIhlali([ie(1, { dal: 'A' })]), DAL_GECERSIZ);
  });
});

describe('1257 a: dal çarpanı', () => {
  // A dalı (pim, çarpan 2): 1 -> 2; B dalı (gövde): 3; 4 ikisini birleştirir. Emir 100 adet.
  const dalli = (d: Partial<Record<number, { durum: string; saglamAdet: number | null }>> = {}) => [
    { id: 10, sira: 1, onculler: [], adetCarpani: 2 }, { id: 20, sira: 2, onculler: [{ id: 10 }], adetCarpani: 2 },
    { id: 30, sira: 3, onculler: [] }, { id: 40, sira: 4, onculler: [{ id: 20 }, { id: 30 }] },
  ].map((a) => ({ durum: 'bekliyor', saglamAdet: null, ...a, ...d[a.sira] }));
  const yuz = () => 100;

  test('dal adımının adedi emir x çarpan; birleştirme bir mamul için', () => {
    assert.deepEqual([...adimAdetleri(dalli(), yuz)], [[1, 200], [2, 200], [3, 100], [4, 100]]);
  });

  test('4772: kesirli çarpan tam parçaya yukarı yuvarlanır; kayıp yine aşağı', () => {
    const l = (saglamAdet: number | null) => [
      { sira: 1, durum: saglamAdet === null ? 'bekliyor' : 'tamam', saglamAdet, adetCarpani: 0.5 }, { sira: 2, durum: 'bekliyor', saglamAdet: null, adetCarpani: 1.5 },
    ];
    assert.deepEqual([...adimAdetleri(l(null), () => 3)], [[1, 2], [2, 5]]);
    assert.deepEqual([...adimAdetleri(l(1), () => 3)], [[1, 2], [2, 2]], '1 kayıp 2 mamuldür: 5 - 3');
  });

  test('4772: adımın kalanı işlenenle düşer (karar bekleyen, hurda ve emirde kalan hatalı dahil), eksi olmaz', () => {
    const s = { saglam: 5, kararBekliyor: 1, hurda: 2, hataliEmirde: 0 };
    assert.equal(adimKalani(10, undefined), 10);
    assert.equal(adimKalani(10, s), 2);
    assert.equal(adimKalani(10, { ...s, hataliEmirde: 1 }), 1);
    assert.equal(adimKalani(4, s), 0);
  });

  test('4852: adımın ardılları aradaki adımlarla sürer; öteki dal ve öncekiler gelmez', () => {
    const dali = (id: number) => ({ id, tur: 'bekleyen' as const, devirAdedi: null });
    const a = [adim(1, { onculler: [] }), adim(2, { onculler: [dali(10)] }), adim(3, { onculler: [] }), adim(4, { onculler: [dali(20), dali(30)] }), adim(5, { onculler: [dali(40)] })];
    assert.deepEqual([adimArdillari(a, 10), adimArdillari(a, 30), adimArdillari(a, 50)], [[20, 40, 50], [40, 50], []]);
    assert.deepEqual(adimArdillari([adim(3), adim(1), adim(2)], 10), [20, 30], 'listesiz emir, sırasız gelse de');
  });

  describe('4826: rafta duran hatalı parça', () => {
    const z = '2026-01-01T00:00:00.000Z';
    const kayit = (id: number, adet: number, karar: string | null) => ({ id, adet, karar, kararZamani: karar === null ? null : z });
    const kok = (...kayitlar: ReturnType<typeof kayit>[]) => ({ kayitId: null, islenen: 99, kayitlar });
    const tekrar = (kayitId: number, islenen: number, ...kayitlar: ReturnType<typeof kayit>[]) => ({ kayitId, islenen, kayitlar });
    const rafta = (...l: Parameters<typeof raftakiHatali>[0][number][]) => raftakiHatali(l).raftaHatali;
    test('karar bekleyen ve red kararlı tamamı, hurda ve kabul hiç; red ayrıca listelenir', () => {
      assert.deepEqual(raftakiHatali([kok(kayit(1, 2, null), kayit(2, 3, 'red'), kayit(3, 4, 'hurda'), kayit(4, 5, 'kabul'), kayit(5, 6, 'sartli_kabul'))]),
        { raftaHatali: 5, redler: [{ kayitId: 2, adet: 3, zaman: z }] });
      assert.deepEqual(raftakiHatali([]), { raftaHatali: 0, redler: [] });
    });
    test('reworkte tekrar adımında işlenen düşer; bölünen kolun adımı da sayılır, fazla sayım başka kaydın payını azaltmaz', () => {
      assert.equal(rafta(kok(kayit(1, 2, 'rework'))), 2, 'tekrar adımı yok');
      assert.equal(rafta(kok(kayit(1, 2, 'rework')), tekrar(1, 1)), 1);
      assert.equal(rafta(kok(kayit(1, 2, 'rework')), tekrar(1, 1), tekrar(1, 1)), 0);
      assert.equal(rafta(kok(kayit(1, 2, 'rework'), kayit(2, 2, 'rework')), tekrar(1, 3), tekrar(2, 0)), 2);
    });
    test('5451: rework adımında hurda olan ya da orada yeniden hatalı olup hurda kararı alan parça bir kez düşer', () => {
      const rework = (kayitId: number, islenen: number, ...kayitlar: ReturnType<typeof kayit>[]) => ({ ...tekrar(kayitId, islenen, ...kayitlar), rework: true });
      const k = kok(kayit(1, 3, 'rework'));
      assert.deepEqual([rafta(k, rework(1, 1)), rafta(k, rework(1, 1), tekrar(1, 2)), rafta(k, rework(1, 3))], [2, 0, 0]);
      assert.deepEqual([null, 'red', 'rework', 'hurda', 'kabul'].map((karar) => rafta(k, rework(1, 0, kayit(2, 3, karar)))), [3, 3, 3, 0, 3]);
      assert.deepEqual([rafta(k, rework(1, 0, kayit(2, 3, 'rework')), rework(2, 1)), rafta(k, rework(1, 0, kayit(2, 3, 'rework')), rework(2, 1), tekrar(1, 2))], [2, 0]);
    });
    test('tekrar adımında yeniden hatalı parça kendi kararıyla izlenir, kolun kolunda da', () => {
      const l = (karar: string | null) => rafta(kok(kayit(1, 2, 'rework')), tekrar(1, 0, kayit(2, 1, karar)));
      assert.deepEqual([null, 'red', 'rework', 'hurda', 'kabul'].map(l), [2, 2, 2, 1, 1]);
      assert.equal(rafta(kok(kayit(1, 2, 'rework')), tekrar(1, 1, kayit(2, 1, 'rework')), tekrar(2, 1)), 0);
    });
    test('kolun içindeki red de red listesindedir', () => {
      assert.deepEqual(raftakiHatali([kok(kayit(1, 3, 'rework')), tekrar(1, 1, kayit(2, 1, 'red'))]), { raftaHatali: 2, redler: [{ kayitId: 2, adet: 1, zaman: z }] });
    });
  });

  test('kayıp dalı içinde parça, birleştirmede mamul birimiyle; dallar birbirinin kaybını almaz; en çok kaybeden belirler', () => {
    // Pim 200'den 197 sağlam: pim dalında 197, birleştirmede 98 (3 pim = 1,5 mamul, aşağı); gövde 96 sağlam: birleştirmede 96.
    assert.deepEqual([...adimAdetleri(dalli({ 1: { durum: 'tamam', saglamAdet: 197 } }), yuz)], [[1, 200], [2, 197], [3, 100], [4, 98]]);
    assert.deepEqual([...adimAdetleri(dalli({ 1: { durum: 'tamam', saglamAdet: 197 }, 3: { durum: 'tamam', saglamAdet: 96 } }), yuz)],
      [[1, 200], [2, 197], [3, 100], [4, 96]]);
  });

  test('öncülden gelen bu adımın birimine çevrilir; çarpansız adım 1 sayılır', () => {
    assert.equal(onculdenGelen(140, { adetCarpani: 2 }, {}), 70);
    assert.equal(onculdenGelen(141, { adetCarpani: 2 }, { adetCarpani: null }), 70);
    assert.equal(onculdenGelen(60, {}, { adetCarpani: 2 }), 120);
    assert.equal(onculdenGelen(7, {}, {}), 7);
  });

  test('akışlı birleştirmede devir adedi mamul birimiyle: 9 pim (çarpan 2) 4 mamullük, devir 5 gelmemiş sayılır', () => {
    type A = ParalelAdim & { istasyonId: number | null; fasonFirmaId: number | null };
    const x: A[] = [
      { id: 10, sira: 1, opNo: 10, durum: 'calisiyor', bagimlilik: 'bekleyen', devirAdedi: null, istasyonId: 1, fasonFirmaId: null, onculler: [], adetCarpani: 2 },
      { id: 20, sira: 2, opNo: 20, durum: 'bekliyor', bagimlilik: 'akisli', devirAdedi: 5, istasyonId: 2, fasonFirmaId: null, onculler: [{ id: 10, tur: 'akisli', devirAdedi: 5 }] },
    ];
    assert.equal(siraDisiBaslatmaUyarisi(x, x[1]!, 9), "OP 10'den devir adedi (5) gelmeden OP 20 başlatıldı; gelen 4.");
    assert.equal(siraDisiBaslatmaUyarisi(x, x[1]!, 10), null);
  });
});

describe('ilk parça kararı bekleyen adet ve sonraki adımın adedi', () => {
  test('ilk parça kararı bekleyen adet kayıp değildir: sonraki adım onu da işler; karar bekleyen olmadan eski kural', () => {
    const sirali = (birinci: { saglamAdet: number; kararBekleyen?: number }) => [
      { sira: 1, durum: 'tamam', ...birinci }, { sira: 2, durum: 'bekliyor', saglamAdet: null },
    ];
    // OP10 30 adetten 0 sağlam ve 3 karar bekleyen (27 kayıp): OP20 3 işler, 0 değil.
    assert.deepEqual([...adimAdetleri(sirali({ saglamAdet: 0, kararBekleyen: 3 }), () => 30)], [[1, 30], [2, 3]]);
    assert.deepEqual([...adimAdetleri(sirali({ saglamAdet: 25, kararBekleyen: 5 }), () => 30)], [[1, 30], [2, 30]]);
    assert.deepEqual([...adimAdetleri(sirali({ saglamAdet: 25 }), () => 30)], [[1, 30], [2, 25]]);
    // Taban aşılmaz.
    assert.deepEqual([...adimAdetleri(sirali({ saglamAdet: 28, kararBekleyen: 5 }), () => 30)], [[1, 30], [2, 30]]);
  });
});

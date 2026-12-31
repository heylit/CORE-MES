import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { oncullerCikar, paralelOpNolari } from '#paylasilan/sozlesme/rota-dal-kurali.ts';
import { agacLotAdaylari, agacLotKayitlari, emirlerinParalelOplari, lotAtamalari as lotAtamalariKurali, lotluAgacYapraklari, mrpSatirlari, type AgacDugumuOzeti, type LotAdayEmri as Aday, type SahipsizLot } from './mrp-kurallar.ts';
import { acilacakUrunler, planIhtiyaclari, type IhtiyacGirdisi } from './plan-ihtiyaci-kurallar.ts';

// 5151: satın almanın plan ihtiyacı bitmiş işten kalan hazır parçayı MRP gibi düşer. Veriler uydurmadır.
const T0 = Date.UTC(2026, 10, 2, 9);
const [HAM, HAM2, MAMUL, YARI] = [10, 11, 50, 20];
// Lot, revizyonu aynı olan işe verilebilir ve numarasına kadar olan operasyonları geçmiştir (gerçek eşleşme stok modülündedir).
type LotAdayEmri = Aday & { rotaRevizyonuId: number | null };
const lotAtamalari = (lotlar: readonly SahipsizLot[], emirler: readonly LotAdayEmri[]) => lotAtamalariKurali(lotlar, emirler, new Map(lotlar.map((l) => [l.id,
  new Map(emirler.filter((e) => e.rotaRevizyonuId === l.rotaRevizyonuId).map((e) => [e.id, { opNo: l.sonOpNo, gecilen: [10, 20, 30, 40].filter((op) => op <= (l.sonOpNo ?? 0)) }]))])));
const lot = (id: number, ek: Partial<SahipsizLot> = {}): SahipsizLot => ({
  rotadakiOpNo: ek.sonOpNo ?? 20, id, lotNo: `UL-ORN-${String(id)}`, urunMalzemeNo: MAMUL, rotaRevizyonuId: 7, mamulRevizyonu: 'A', sonOpNo: 20, belirsiz: false, adet: 6, kalite: 'serbest', engel: null, ...ek,
});
const aday = (id: number, ek: Partial<LotAdayEmri> = {}): LotAdayEmri => ({
  id, no: `E-${String(id)}`, malzemeNo: MAMUL, adet: 10, teslim: `2026-12-${String(id).padStart(2, '0')}`, rotaRevizyonuId: 7, parcaRevizyonu: 'A', ustKayit: false, ...ek,
});
// OP10'da HAM 1/adet, OP30'da HAM2 1/adet; hepsi canlı planda.
const girdi = (canlida: readonly number[], lotlar: readonly SahipsizLot[], emirler: readonly LotAdayEmri[]): IhtiyacGirdisi => ({
  emirler: canlida.map((id) => ({ id, no: `E-${String(id)}` })),
  ihtiyaclar: new Map(emirler.map((e) => [e.id, [{ malzemeNo: HAM, opNo: 10, brut: String(e.adet) }, { malzemeNo: HAM2, opNo: 30, brut: String(e.adet) }]])),
  sarflar: [], baslangiclar: new Map(canlida.flatMap((id) => [[`${String(id)}:10`, T0 + id], [`${String(id)}:30`, T0 + id]] as const)),
  kartlar: new Map([[HAM, { tur: 'hammadde' }], [HAM2, { tur: 'hammadde' }], [YARI, { tur: 'yarimamul' }]]), serbest: new Map(), agaclar: new Map(),
  hazirLotlar: lotAtamalari(lotlar, emirler),
});
const miktar = (g: IhtiyacGirdisi, no: number) => planIhtiyaclari(g).find((x) => x.malzemeNo === no)?.miktar ?? 0;

describe('plan ihtiyacı ve hazır parça (5151)', () => {
  test('A1, A11: lotun geçtiği operasyonun hammaddesi düşer, sonrakinin düşmez; kırılım ve hazır parça adedi doğru', () => {
    const l = planIhtiyaclari(girdi([1], [lot(1)], [aday(1)]));
    assert.deepEqual(l.map((x) => [x.malzemeNo, x.miktar, x.hazirParca, x.dagilim.map((d) => [d.emirId, d.miktar])]), [[HAM, 4, 6, [[1, 4]]], [HAM2, 10, undefined, [[1, 10]]]]);
  });
  test('A3: lot canlı planda olmayan erken teslimli işe düşer; canlıdaki işten ikinci kez düşmez', () => {
    assert.equal(miktar(girdi([2], [lot(1)], [aday(1), aday(2)]), HAM), 10);
    assert.equal(miktar(girdi([1], [lot(1)], [aday(1), aday(2)]), HAM), 4);
    assert.deepEqual(agacLotAdaylari([lot(1)], girdi([2], [lot(1)], [aday(1), aday(2)]).hazirLotlar!), [], 'ağaca da girmez');
  });
  test('A4: ihtiyaçtan büyük lot sıfırlar, eksiye inmez, artanı başka işe geçmez', () => {
    const g = girdi([1, 2], [lot(1, { adet: 14 })], [aday(1), aday(2)]);
    assert.deepEqual(planIhtiyaclari(g).find((x) => x.malzemeNo === HAM)?.dagilim.map((d) => [d.emirId, d.miktar]), [[2, 10]]);
  });
  test('A5: şartlı, belirsiz, dal içinde, engelli, karar bekleyen ve başka revizyondaki lot düşmez', () => {
    for (const ek of [{ kalite: 'sartli' }, { belirsiz: true }, { dalda: true }, { engel: 'ORN' }, { kalite: 'karar_bekliyor' }, { mamulRevizyonu: 'B' }, { rotaRevizyonuId: 8 }] as const) {
      const g = girdi([1], [lot(1, ek)], [aday(1)]);
      assert.deepEqual([miktar(g, HAM), planIhtiyaclari(g)[0]!.hazirParca], [10, undefined], JSON.stringify(ek));
    }
    assert.deepEqual(lotAtamalari([lot(1, { dalda: true })], [aday(1)]).map((x) => [x.dusulen, x.neden]), [[0, 'dalda']]);
  });
  test('iki lot iki iş: ilk işi tamamlayan lotların toplamı düşer', () => {
    // 6 + 4 ilk işe (ikinci lotun 2 adedi boşta kalır), üçüncü lot ikinci işe: 20 - 10 - 6 = 4.
    assert.equal(miktar(girdi([1, 2], [lot(1), lot(2), lot(3)], [aday(1), aday(2)]), HAM), 4);
  });
  test('malzemesi verilmiş işe düşen lot kalanı eksiye indirmez, öteki işten düşmez ve notta sayılmaz', () => {
    const g = { ...girdi([1, 2], [lot(1)], [aday(1), aday(2)]), sarflar: [{ emirId: 1, malzemeId: HAM, miktar: '10' }] };
    const x = planIhtiyaclari(g).find((y) => y.malzemeNo === HAM)!;
    assert.deepEqual([x.miktar, x.hazirParca, x.dagilim.map((d) => d.emirId)], [10, undefined, [2]]);
  });
  test('aynı malzeme lotun operasyonundan önce ve sonra kullanılıyor: yalnız öncekinin payı düşer, parça bir kez sayılır', () => {
    const g = { ...girdi([1], [lot(1)], [aday(1)]), ihtiyaclar: new Map([[1, [10, 20, 30].map((opNo) => ({ malzemeNo: HAM, opNo, brut: '10' }))]]) };
    assert.deepEqual(planIhtiyaclari(g).map((x) => [x.miktar, x.hazirParca]), [[18, 6]]);
  });
  test('eşdeğer grubun ihtiyacı lot kadar bir kez azalır', () => {
    const g = { ...girdi([1], [lot(1)], [aday(1)]), serbest: new Map([[HAM, '0'], [99, '3']]), esdegerler: new Map([[HAM, [HAM, 99]]]) };
    assert.equal(miktar(g, HAM), 1);
  });
});

describe('dallı rotada paralel operasyonlar (5151)', () => {
  const op = (opNo: number, dal: string | null = null, birlesen: string[] = []) => ({ opNo, bagimlilik: 'bekleyen' as const, devirAdedi: null, dal, birlesen });
  const paralel = (l: ReturnType<typeof op>[]) => { const o = oncullerCikar(l); return [...paralelOpNolari(l.map((a, i) => ({ opNo: a.opNo, onculler: o[i]?.map((x) => x.opNo) ?? null })))]; };
  test('tek hatta boş; dalların içi paralel, ortak baş ve birleşmeden sonrası değil', () => {
    assert.deepEqual(paralel([op(10), op(20), op(30)]), []);
    assert.deepEqual(paralel([op(10, 'A'), op(20, 'B'), op(30, null, ['A', 'B']), op(40)]), [10, 20]);
    assert.deepEqual(paralel([op(10), op(20, 'A'), op(30, 'A'), op(40, 'B'), op(50, null, ['A', 'B'])]), [20, 30, 40]);
    assert.deepEqual(paralel([op(10), op(20, 'A'), op(30), op(40, null, ['A'])]), [20, 30], 'dalla yan yana yürüyen ana hat');
  });
  test('emrin adımları iş emri kimliğiyle: her emir kendi içinde', () => {
    const a = (uretimEmriId: number, isEmriId: number, opNo: number, onculIsEmriIdleri: number[] | null) => ({ uretimEmriId, isEmriId, opNo, onculIsEmriIdleri });
    const m = emirlerinParalelOplari([a(1, 101, 10, []), a(1, 102, 20, []), a(1, 103, 30, [101, 102]), a(2, 201, 10, null), a(2, 202, 20, null)]);
    assert.deepEqual([[...m.get(1)!], [...m.get(2)!]], [[10, 20], []]);
  });
});

// Beklenen değer iki hesabın kodundan bağımsızdır: her parça tek tek sayılır. Tohum sabittir.
describe('plan ihtiyacı, MRP ve parça parça sayım aynı (5151)', () => {
  let tohum = 5151;
  const rast = (n: number): number => { tohum = (tohum * 1_103_515_245 + 12_345) % 2_147_483_648; return Math.floor(tohum / 65_536) % n; };
  const OPLAR = [10, 20, 30, 40];

  test('600 rastgele örnek: doğrudan ve ağaçla açılan ihtiyaç', () => {
    let dusen = 0, agacta = 0;
    for (let n = 0; n < 600; n += 1) {
      const emirler = Array.from({ length: 1 + rast(4) }, (_, i) => aday(i + 1, { adet: 1 + rast(12), rotaRevizyonuId: 7 + rast(2) }));
      // Emrin adımları: HAM ve HAM2 rastgele adımda, YARI bazen OP10'da; hepsi adet başına tam sayı.
      const recete = emirler.map(() => [[HAM, OPLAR[rast(4)]!, 1 + rast(3)], [HAM2, OPLAR[rast(4)]!, 1 + rast(3)], ...(rast(2) === 0 ? [[YARI, 10, 1]] : [])] as [number, number, number][]);
      const lotlar = Array.from({ length: rast(5) }, (_, i) => lot(i + 1, {
        urunMalzemeNo: rast(3) === 0 ? YARI : MAMUL, rotaRevizyonuId: 7 + rast(2), sonOpNo: OPLAR[rast(3)]!, adet: 1 + rast(9),
        kalite: rast(5) === 0 ? 'sartli' : 'serbest', belirsiz: rast(9) === 0, dalda: rast(9) === 0,
      }));
      const serbest = new Map([[HAM, String(rast(8))], [HAM2, String(rast(8))], [YARI, String(rast(4))]]);
      // YARI'nın rotası (revizyon 7): OP10'da 2 HAM, OP30'da 1 HAM2.
      const agac: AgacDugumuOzeti[] = [{ ust: null, malzemeId: HAM, toplamMiktar: 2, acilir: false, opNo: 10 }, { ust: null, malzemeId: HAM2, toplamMiktar: 1, acilir: false, opNo: 30 }];

      const uygun = lotlar.filter((l) => l.kalite === 'serbest' && !l.belirsiz && l.dalda !== true);
      const parcalar = emirler.map((e) => ({ e, gecti: Array.from({ length: e.adet }, () => 0) }));
      for (const l of uygun.filter((x) => x.urunMalzemeNo === MAMUL)) {
        const p = parcalar.find((x) => x.e.rotaRevizyonuId === l.rotaRevizyonuId && x.gecti.includes(0));
        for (let k = 0; p !== undefined && k < l.adet! && p.gecti.includes(0); k += 1) { p.gecti[p.gecti.indexOf(0)] = l.sonOpNo!; dusen += 1; }
      }
      const ister = new Map([[HAM, 0], [HAM2, 0], [YARI, 0]]);
      parcalar.forEach((p, i) => { for (const [no, op, birim] of recete[i]!) for (const g of p.gecti) if (op > g) ister.set(no, ister.get(no)! + birim); });
      const yari = Array.from({ length: Math.max(0, ister.get(YARI)! - Number(serbest.get(YARI))) }, () => 0);
      for (const l of uygun.filter((x) => x.urunMalzemeNo === YARI && x.rotaRevizyonuId === 7)) for (let k = 0; k < l.adet! && yari.includes(0); k += 1) { yari[yari.indexOf(0)] = l.sonOpNo!; agacta += 1; }
      for (const g of yari) { if (10 > g) ister.set(HAM, ister.get(HAM)! + 2); if (30 > g) ister.set(HAM2, ister.get(HAM2)! + 1); }
      const beklenen = [HAM, HAM2].map((no) => Math.max(0, ister.get(no)! - Number(serbest.get(no))));

      const temel = {
        emirler: emirler.map((e) => ({ id: e.id, no: e.no, baslama: null })), sarflar: [], serbest,
        ihtiyaclar: new Map(emirler.map((e, i) => [e.id, recete[i]!.map(([malzemeNo, opNo, birim]) => ({ malzemeNo, opNo, brut: String(birim * e.adet) }))])),
        baslangiclar: new Map(emirler.flatMap((e) => OPLAR.map((op) => [`${String(e.id)}:${String(op)}`, T0 + rast(1000) * 3_600_000] as const))),
        kartlar: new Map([[HAM, { tur: 'hammadde' }], [HAM2, { tur: 'hammadde' }], [YARI, { tur: 'yarimamul' }]]),
        hazirLotlar: lotAtamalari(lotlar, emirler),
      };
      const kok = acilacakUrunler(temel).get(YARI) ?? 0;
      const adaylar = agacLotAdaylari(lotlar, temel.hazirLotlar);
      const r = kok === 0 ? null : lotluAgacYapraklari(agac.map((d) => ({ ...d, toplamMiktar: d.toplamMiktar * kok })), new Map(), {
        lotlar: adaylar, lotKalan: new Map(adaylar.map((l) => [l.id, l.adet])), yururlukteRev: new Map([[YARI, 'A']]), kok: { malzemeId: YARI, revizyonId: 7, miktar: kok },
      });
      const agaclar = new Map(r === null ? [] : [[YARI, new Map([...r.yapraklar].map(([no, m]) => [no, m / kok]))]]);
      const agacLotlari = new Map(r === null ? [] : [[YARI, agacLotKayitlari(r.kullanimlar)]]);
      const plan = planIhtiyaclari({ ...temel, agaclar, agacLotlari });
      const mrp = mrpSatirlari({ ...temel, agaclar, agacLotlari, kritik: new Map(), gelisler: new Map() });
      assert.deepEqual([HAM, HAM2].map((no) => plan.find((x) => x.malzemeNo === no)?.miktar ?? 0), beklenen, `plan, örnek ${String(n)}`);
      assert.deepEqual([HAM, HAM2].map((no) => mrp.find((x) => x.malzemeNo === no)?.net ?? 0), beklenen, `MRP, örnek ${String(n)}`);
    }
    assert.ok(dusen > 600 && agacta > 100, `lot gerçekten düştü: ${String(dusen)}, ağaçta ${String(agacta)}`);
  });
});

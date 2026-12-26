import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { MrpIhtiyaciCevabi, PlanCevabi, SenaryolarCevabi } from '#paylasilan/sozlesme/plan.ts';
import { canliPlanIhtiyaclari, planIhtiyaclariniBildir } from './plan-ihtiyaci.ts';
import { acilacakUrunler, EN_COK_EMIR, planIhtiyaclari, type IhtiyacGirdisi } from './plan-ihtiyaci-kurallar.ts';
import { planTestOrtami } from './plan-ortak.test.ts';

// Kart 898 a (Dal 2): canlı planın malzeme eksiği satın almanın plan ön talebine gider. Veriler uydurmadır.

const GUN = 86_400_000;
const T0 = Date.UTC(2026, 10, 2, 9);

describe('plan: malzeme ihtiyacı kuralı', () => {
  const temel: IhtiyacGirdisi = {
    emirler: [{ id: 1, no: 'E-1' }, { id: 2, no: 'E-2' }, { id: 3, no: 'E-3' }],
    ihtiyaclar: new Map([
      [1, [{ malzemeNo: 10, opNo: 10, brut: '6' }, { malzemeNo: 20, opNo: 10, brut: '1' }, { malzemeNo: 10, opNo: 20, brut: '2' }]],
      [2, [{ malzemeNo: 10, opNo: 10, brut: '5' }]],
      [3, null],
    ]),
    sarflar: [],
    baslangiclar: new Map([['1:10', T0 + 2 * GUN], ['1:20', T0 + 3 * GUN], ['2:10', T0]]),
    kartlar: new Map([[10, { tur: 'hammadde' }], [20, { tur: 'yarimamul' }]]),
    serbest: new Map([[10, '4']]),
    agaclar: new Map(),
  };

  test('stok en erken tüketime düşer; eksik toplanır, gereken gün ilk karşılanamayan tüketimdir', () => {
    // E-2 (T0) 5 ister, stok 4: 1 eksik T0'da; E-1 (T0+2) 8 ister, hepsi eksik. Yarı mamul satın almaya gitmez.
    assert.deepEqual(planIhtiyaclari(temel), [
      {
        malzemeNo: 10, miktar: 9, gerekenTarih: '2026-11-02', emirler: ['E-2', 'E-1'], stokBilinmiyor: false,
        dagilim: [{ emirId: 2, emirNo: 'E-2', miktar: 1, gerekenTarih: '2026-11-02' }, { emirId: 1, emirNo: 'E-1', miktar: 8, gerekenTarih: '2026-11-04' }],
      },
    ]);
  });

  test('stok yeterse ihtiyaç yok; verilmiş sarf düşülür; stok kaydı olmayan sıfır sayılır ve işaretlenir', () => {
    assert.deepEqual(planIhtiyaclari({ ...temel, serbest: new Map([[10, '13']]) }), []);
    const sarfli = planIhtiyaclari({ ...temel, sarflar: [{ emirId: 2, malzemeId: 10, miktar: '5' }] });
    assert.deepEqual(sarfli.map((x) => [x.miktar, x.gerekenTarih, x.emirler]), [[4, '2026-11-04', ['E-1']]]);
    assert.deepEqual(planIhtiyaclari({ ...temel, serbest: new Map() }).map((x) => [x.miktar, x.stokBilinmiyor]), [[13, true]]);
  });

  test('4216 A: eksik emir başına kırılır; stok en erken emri karşılar, kırılım toplamı eksiğe eşittir', () => {
    const sarfli = planIhtiyaclari({ ...temel, sarflar: [{ emirId: 1, malzemeId: 10, miktar: '3' }] });
    assert.deepEqual(sarfli.map((x) => [x.miktar, x.dagilim.map((d) => [d.emirNo, d.miktar])]), [[6, [['E-2', 1], ['E-1', 5]]]]);
    const yeter = planIhtiyaclari({ ...temel, serbest: new Map([[10, '5']]) });
    assert.deepEqual(yeter.map((x) => [x.miktar, x.dagilim.map((d) => [d.emirNo, d.miktar, d.gerekenTarih])]), [[8, [['E-1', 8, '2026-11-04']]]]);
    for (const x of planIhtiyaclari({ ...temel, serbest: new Map() })) assert.equal(x.dagilim.reduce((t, d) => t + d.miktar, 0), x.miktar);
  });

  test('4216 A: kırılım en çok EN_COK_EMIR emirdir; sınırı aşan emirin payı kırılımda yoktur, miktar tamdır', () => {
    const emirler = Array.from({ length: EN_COK_EMIR + 1 }, (_, i) => ({ id: i + 1, no: `E-${String(i + 1).padStart(3, '0')}` }));
    const l = planIhtiyaclari({
      ...temel, emirler, serbest: new Map(), sarflar: [],
      ihtiyaclar: new Map(emirler.map((e) => [e.id, [{ malzemeNo: 10, opNo: 10, brut: '1' }]])),
      baslangiclar: new Map(emirler.map((e) => [`${String(e.id)}:10`, T0 + e.id * 60_000])),
    });
    assert.deepEqual(l.map((x) => [x.miktar, x.emirler.length, x.dagilim.length, x.dagilim.reduce((t, d) => t + d.miktar, 0), x.dagilim.at(-1)?.emirNo]),
      [[EN_COK_EMIR + 1, EN_COK_EMIR, EN_COK_EMIR, EN_COK_EMIR, `E-${String(EN_COK_EMIR)}`]]);
  });

  test('canlıda yeri olmayan adımın malzemesi ve ürünsüz emir ihtiyaç vermez', () => {
    const l = planIhtiyaclari({ ...temel, baslangiclar: new Map([['1:20', T0]]), serbest: new Map() });
    assert.deepEqual(l.map((x) => [x.malzemeNo, x.miktar, x.emirler]), [[10, 8, ['E-1']]]);
    assert.deepEqual(planIhtiyaclari({ ...temel, baslangiclar: new Map() }), []);
  });
});

describe('plan: malzeme ihtiyacı, yarı mamul açılımı (1542 a)', () => {
  // E-1 opNo 20 (T0+3) 4 yarı mamul (20) ister. 1 yarı mamul = 2 hammadde 10 + 1 yarı mamul 30 (açılmaz, satın alınmaz).
  const g: IhtiyacGirdisi = {
    emirler: [{ id: 1, no: 'E-1' }],
    ihtiyaclar: new Map([[1, [{ malzemeNo: 20, opNo: 20, brut: '4' }, { malzemeNo: 10, opNo: 10, brut: '1' }]]]),
    sarflar: [],
    baslangiclar: new Map([['1:10', T0], ['1:20', T0 + 3 * GUN]]),
    kartlar: new Map([[10, { tur: 'hammadde' }], [20, { tur: 'yarimamul' }], [30, { tur: 'yarimamul' }]]),
    serbest: new Map([[10, '0'], [20, '1']]),
    agaclar: new Map([[20, new Map([[10, 2], [30, 1]])]]),
  };

  test('yarı mamul kendi stoğuyla netlenir, kalanı hammaddeye açılır; açılan ihtiyaç tüketen adımın günüyle gelir', () => {
    assert.deepEqual([...acilacakUrunler(g)], [[20, 3]]);
    assert.deepEqual(planIhtiyaclari(g), [
      {
        malzemeNo: 10, miktar: 7, gerekenTarih: '2026-11-02', emirler: ['E-1'], stokBilinmiyor: false,
        dagilim: [{ emirId: 1, emirNo: 'E-1', miktar: 7, gerekenTarih: '2026-11-02' }],
      },
    ], 'doğrudan 1 + açılan 3 x 2; satın alınmayan alt yarı mamul listeye girmez');
  });

  test('stoğu yeten ya da ağacı verilmeyen yarı mamul açılmaz (önceki davranış)', () => {
    assert.deepEqual([...acilacakUrunler({ ...g, serbest: new Map([[10, '0'], [20, '4']]) })], []);
    assert.deepEqual(planIhtiyaclari({ ...g, agaclar: new Map() }).map((x) => [x.malzemeNo, x.miktar]), [[10, 1]]);
  });
});

// 4498 D1: açık YM emrinin kalan çıktısı, ürün stoktan sonra netlenir; satın almaya giden hammadde bir kez sayılır. Günler sabittir.
describe('plan: malzeme ihtiyacı, açık üretim emri arzı (4498 D1)', () => {
  const g: IhtiyacGirdisi = {
    emirler: [{ id: 1, no: 'E-1' }, { id: 7, no: 'E-7' }],
    ihtiyaclar: new Map([[1, [{ malzemeNo: 20, opNo: 20, brut: '10' }]], [7, [{ malzemeNo: 10, opNo: 10, brut: '10' }]]]),
    sarflar: [],
    baslangiclar: new Map([['1:20', T0 + 5 * GUN], ['7:10', T0]]),
    kartlar: new Map([[10, { tur: 'hammadde' }], [20, { tur: 'yarimamul' }]]),
    serbest: new Map([[10, '0'], [20, '0']]),
    agaclar: new Map([[20, new Map([[10, 1]])]]),
  };
  const arz = (tarih: string | null, miktar = 10) => new Map([[20, [{ emirId: 7, tarih, miktar }]]]);
  test('T9: arzsız çift sayım; arzla hammadde 10; geç ya da tarihsiz arz yetişmez', () => {
    assert.deepEqual(planIhtiyaclari(g).map((x) => [x.malzemeNo, x.miktar]), [[10, 20]]);
    assert.deepEqual(planIhtiyaclari({ ...g, uretimArzlari: arz('2026-11-04') }).map((x) => [x.malzemeNo, x.miktar]), [[10, 10]]);
    assert.deepEqual(acilacakUrunler({ ...g, uretimArzlari: arz('2026-11-04') }), new Map());
    assert.deepEqual(planIhtiyaclari({ ...g, uretimArzlari: arz('2026-11-09') }).map((x) => x.miktar), [20], 'tüketim 11-07, arz 11-09');
    assert.deepEqual(planIhtiyaclari({ ...g, uretimArzlari: arz(null) }).map((x) => x.miktar), [20]);
    assert.deepEqual(planIhtiyaclari({ ...g, serbest: new Map([[10, '0'], [20, '4']]), uretimArzlari: arz('2026-11-04', 6) }).map((x) => x.miktar), [10], 'stok 4 + arz 6');
  });
  test('5221 K2: fasondan dönecek çıktı günü sorulmadan düşer; bir kez, fazlası açılır', () => {
    const fason = (miktar: number) => new Map([[20, [{ emirId: 7, tarih: null, miktar, fasondan: true }]]]);
    assert.deepEqual(planIhtiyaclari({ ...g, uretimArzlari: fason(10) }).map((x) => [x.malzemeNo, x.miktar]), [[10, 10]]);
    assert.deepEqual(acilacakUrunler({ ...g, uretimArzlari: fason(10) }), new Map());
    assert.deepEqual(planIhtiyaclari({ ...g, uretimArzlari: fason(6) }).map((x) => x.miktar), [14], '4 yarı mamul açılır');
    const ikiIs = { ...g, emirler: [...g.emirler, { id: 2, no: 'E-2' }], ihtiyaclar: new Map([...g.ihtiyaclar, [2, [{ malzemeNo: 20, opNo: 20, brut: '6' }]]]), baslangiclar: new Map([...g.baslangiclar, ['2:20', T0 + 6 * GUN]]) };
    assert.deepEqual(planIhtiyaclari({ ...ikiIs, uretimArzlari: fason(10) }).map((x) => x.miktar), [16], '16 yarı mamul, 10 fasondan: 6 açılır');
  });
});

describe('plan (gerçek PostgreSQL): canlı planın malzeme ihtiyacı', () => {
  const { c, vt, istek, tamam, kartAc, yeniAdim, isEmirleriAc, taslaktaOner, durum, yururlugeAlinmisRota } = planTestOrtami();
  const canliyaAl = async (p: PlanCevabi) => {
    const surum = (await tamam<SenaryolarCevabi>(c.planlama, 'POST', `/plan/senaryolar/${p.taslak!.id}/onaya-gonder`, { surum: p.taslak!.surum }))
      .senaryolar.find((x) => x.id === p.taslak!.id)!.surum;
    const r = await istek(c.mudur, 'POST', `/plan/senaryolar/${p.taslak!.id}/canliya-al`, { surum, cakismalariKabul: true });
    assert.equal(r.statusCode, 200, r.body);
  };

  test('canlıya alınan emrin hammaddesi stok kaydı yoksa tamamı ihtiyaçtır; canlıda olmayan emir sayılmaz', async () => {
    const ham = await kartAc('hammadde');
    const [is] = await isEmirleriAc([yeniAdim({ bilesenler: [{ malzemeId: ham, miktar: 2, fireYuzde: 0 }] })], 5);
    assert.deepEqual((await vt().tx((db) => canliPlanIhtiyaclari(db))).filter((x) => x.malzemeNo === ham), []);
    const p = await taslaktaOner();
    assert.ok(p.yerlesimler.some((y) => y.isEmriId === is));
    await canliyaAl(p);
    const l = (await vt().tx((db) => canliPlanIhtiyaclari(db))).filter((x) => x.malzemeNo === ham);
    assert.equal(l.length, 1);
    assert.deepEqual([l[0]!.miktar, l[0]!.stokBilinmiyor, l[0]!.emirler.length], [10, true, 1]);
    assert.match(l[0]!.gerekenTarih, /^\d{4}-\d{2}-\d{2}$/);
    await vt().tx((db) => planIhtiyaclariniBildir(db));
    const { ortam } = durum();
    const satir = await ortam!.sahip.tek<{ miktar: string; stok: boolean }>('SELECT miktar::text AS miktar, stok_bilinmiyor AS stok FROM satin_alma_plan_ihtiyaci WHERE malzeme_no = $1', [ham]);
    assert.deepEqual(satir, { miktar: '10.0000', stok: true }, 'satın almaya tam liste yazılır');
  });

  test('1542 a: canlıdaki emrin rotalı yarı mamulü ağacıyla açılır, altındaki hammadde ihtiyaca girer', async () => {
    const ham = await kartAc('hammadde');
    const yari = await kartAc('yarimamul');
    // 1 yarı mamul = 3 ham; emir 5 adet, adım başına 2 yarı mamul: 10 yarı mamul, stok kaydı yok -> 30 ham.
    await yururlugeAlinmisRota(yari, [yeniAdim({ bilesenler: [{ malzemeId: ham, miktar: 3, fireYuzde: 0 }] })]);
    await isEmirleriAc([yeniAdim({ bilesenler: [{ malzemeId: yari, miktar: 2, fireYuzde: 0 }] })], 5);
    await canliyaAl(await taslaktaOner());
    const l = await vt().tx((db) => canliPlanIhtiyaclari(db));
    assert.deepEqual(l.filter((x) => x.malzemeNo === ham).map((x) => [x.miktar, x.emirler.length]), [[30, 1]]);
    assert.equal(l.find((x) => x.malzemeNo === yari), undefined, 'yarı mamul satın almaya gitmez');
  });

  test('3463-1b K1: eşdeğer kartın stoğu plan ihtiyacında ve MRP\'de birlikte sayılır (A stok 10, A ve B 8\'er, B kayıtsız)', async () => {
    const a = await kartAc('hammadde');
    const b = await kartAc('hammadde');
    const { ortam } = durum();
    await ortam!.sahip.sorgu(`INSERT INTO malzeme_esdeger_bagi (kart_no, grup, ekleyen_kisi_id) SELECT x, $1, (SELECT min(id) FROM kisi) FROM unnest($2::int[]) x`, [Math.min(a, b), [a, b]]);
    await ortam!.sahip.sorgu("INSERT INTO stok_bakiye (malzeme_id, konum_id, miktar, ilk_giris) SELECT $1, id, '10', now() FROM stok_konum WHERE kod = 'KABUL'", [a]);
    await isEmirleriAc([yeniAdim({ bilesenler: [{ malzemeId: a, miktar: 2, fireYuzde: 0 }, { malzemeId: b, miktar: 2, fireYuzde: 0 }] })], 4);
    const mrp = await tamam<MrpIhtiyaciCevabi>(c.planlama, 'GET', '/plan/mrp-ihtiyaci');
    const s = (no: number) => mrp.satirlar.find((x) => x.malzeme.id === no)!;
    assert.deepEqual([s(a).brut, s(a).serbest, s(a).net, s(b).brut, s(b).serbest, s(b).net], [8, 10, 0, 8, null, 6], 'MRP: B net grubun stoğuyla');
    await canliyaAl(await taslaktaOner());
    const l = (await vt().tx((db) => canliPlanIhtiyaclari(db))).filter((x) => x.malzemeNo === a || x.malzemeNo === b);
    assert.deepEqual(l.map((x) => [x.malzemeNo, x.miktar, x.stokBilinmiyor]), [[b, 6, false]], 'A artanı 2 B\'ye geçer; B stoğu bilinir');
  });
  test('4889 K2, K12, K15: hurdadaki stok MRP serbestinde, emrin fişinde ve plan ihtiyacında yok; eşdeğer üyenin hurdası da sayılmaz', async () => {
    const [ham, a, b] = [await kartAc('hammadde'), await kartAc('hammadde'), await kartAc('hammadde')];
    const sahip = durum().ortam!.sahip;
    const hurda = (await sahip.tek<{ id: number }>("INSERT INTO stok_konum (depo_id, kod, tur) SELECT id, 'ORN-HURDA', 'hurda' FROM stok_depo WHERE kod = 'ANA' RETURNING id"))!.id;
    const kabul = (await sahip.tek<{ id: number }>("SELECT id FROM stok_konum WHERE kod = 'KABUL'"))!.id;
    const bakiye = (no: number, konum: number, miktar: number) => sahip.sorgu('INSERT INTO stok_bakiye (malzeme_id, konum_id, miktar, ilk_giris) VALUES ($1, $2, $3, now())', [no, konum, miktar]);
    await sahip.sorgu('INSERT INTO malzeme_esdeger_bagi (kart_no, grup, ekleyen_kisi_id) SELECT x, $1, (SELECT min(id) FROM kisi) FROM unnest($2::int[]) x', [a, [a, b]]);
    await bakiye(ham, kabul, 50);
    await bakiye(ham, hurda, 230);
    await bakiye(a, hurda, 10);
    await sahip.sorgu('INSERT INTO stok_malzeme_ayari (malzeme_id, kritik_seviye) VALUES ($1, 100)', [ham]);
    const [is] = await isEmirleriAc([yeniAdim({ bilesenler: [{ malzemeId: ham, miktar: 17, fireYuzde: 0 }, { malzemeId: a, miktar: 1, fireYuzde: 0 }, { malzemeId: b, miktar: 2, fireYuzde: 0 }] })], 3);
    const emir = (await sahip.tek<{ u: number }>('SELECT uretim_emri_id AS u FROM uretim_emirleri_is_emri WHERE id = $1', [is]))!.u;
    for (const yol of ['/plan/mrp-ihtiyaci', `/plan/uretim-emirleri/${String(emir)}/mrp`]) {
      const { satirlar } = await tamam<MrpIhtiyaciCevabi>(c.planlama, 'GET', yol);
      const s = (no: number) => { const x = satirlar.find((y) => y.malzeme.id === no)!; return [x.brut, x.serbest, x.net]; };
      assert.deepEqual([s(ham), s(a), s(b)], [[51, 50, 101], [3, 0, 3], [6, null, null]], yol);
    }
    await canliyaAl(await taslaktaOner());
    const l = (await vt().tx((db) => canliPlanIhtiyaclari(db))).filter((x) => [ham, a, b].includes(x.malzemeNo));
    assert.deepEqual(l.map((x) => [x.malzemeNo, x.miktar, x.stokBilinmiyor]).sort((x, y) => Number(x[0]) - Number(y[0])), [[ham, 1, false], [a, 3, false], [b, 6, true]], 'bütün stoğu hurdada olan kart kayıtlıdır; hiç kaydı olmayan bilinmez');
  });
  // 4498 D1 (T9): açık YM emrinin kalan çıktısı satın almaya giden ihtiyaçta da arzdır; hammadde bir kez sayılır (60 değil 30).
  test('4498 T9: ayrı YM emri canlıdayken YM açılmaz, hammadde yalnız YM emrinden gelir', async () => {
    const ham = await kartAc('hammadde');
    const yari = await kartAc('yarimamul');
    const ymRota = await yururlugeAlinmisRota(yari, [yeniAdim({ bilesenler: [{ malzemeId: ham, miktar: 3, fireYuzde: 0 }] })]);
    await tamam(c.planlama, 'POST', `/rota/revizyonlar/${ymRota}/emre-kopyala`, { projeId: durum().denemeProjeId, adet: 10, teslim: null, oncelik: 1 });
    const ham2 = await kartAc('hammadde');
    await isEmirleriAc([yeniAdim({ bilesenler: [{ malzemeId: ham2, miktar: 1, fireYuzde: 0 }] }), yeniAdim({ bilesenler: [{ malzemeId: yari, miktar: 2, fireYuzde: 0 }] })], 5);
    await canliyaAl(await taslaktaOner());
    const l = await vt().tx((db) => canliPlanIhtiyaclari(db));
    assert.deepEqual(l.filter((x) => x.malzemeNo === ham).map((x) => x.miktar), [30]);
  });
  // 5221 K2: YM emrinin son adımı fasonsa canlı planda bitişi yoktur; teslimi çok ilerideyken de satın almaya hammadde bir kez gider.
  test('5221 K2: son adımı fason YM emri canlıdayken hammadde yalnız YM emrinden gelir (30, 60 değil)', async () => {
    const ham = await kartAc('hammadde');
    const yari = await kartAc('yarimamul');
    const ymRota = await yururlugeAlinmisRota(yari, [
      yeniAdim({ bilesenler: [{ malzemeId: ham, miktar: 3, fireYuzde: 0 }] }),
      yeniAdim({ ad: 'Deneme kaplama', kaynak: { tur: 'fason', id: null }, ayarSuresiDk: null, birimSureDk: null, terminGun: 5, bilesenler: [] }),
    ]);
    await tamam(c.planlama, 'POST', `/rota/revizyonlar/${ymRota}/emre-kopyala`, { projeId: durum().denemeProjeId, adet: 10, teslim: '2099-01-20', oncelik: 1 });
    const ham2 = await kartAc('hammadde');
    await isEmirleriAc([yeniAdim({ bilesenler: [{ malzemeId: ham2, miktar: 1, fireYuzde: 0 }] }), yeniAdim({ bilesenler: [{ malzemeId: yari, miktar: 2, fireYuzde: 0 }] })], 5);
    await canliyaAl(await taslaktaOner());
    const l = await vt().tx((db) => canliPlanIhtiyaclari(db));
    assert.deepEqual(l.filter((x) => x.malzemeNo === ham).map((x) => x.miktar), [30]);
  });
  // 4498 D1 (Risk B1): YM emri ağacın ara katmanındaysa (emir > A > B > HAM, B'nin ayrı emri) A'nın ağacında B açılmaz (60 değil 30).
  // 4498 D1 (Test tur 2 eksik 7): B hem doğrudan bileşen (iş emri 2) hem A'nın ağacında ara düğüm (iş emri 1); B emrinin arzı (10) doğrudan
  // talepte düşer, ağaçta ikinci kez düşmez: hammadde B emrinden 30 + A ağacından 30 = 60.
  test('4498: doğrudan ihtiyaç olan YM\'nin canlı emri ağaçta ikinci kez düşmez', async () => {
    const ham = await kartAc('hammadde');
    const b = await kartAc('yarimamul');
    const bRota = await yururlugeAlinmisRota(b, [yeniAdim({ bilesenler: [{ malzemeId: ham, miktar: 3, fireYuzde: 0 }] })]);
    const a = await kartAc('yarimamul');
    await yururlugeAlinmisRota(a, [yeniAdim({ bilesenler: [{ malzemeId: b, miktar: 1, fireYuzde: 0 }] })]);
    await tamam(c.planlama, 'POST', `/rota/revizyonlar/${bRota}/emre-kopyala`, { projeId: durum().denemeProjeId, adet: 10, teslim: null, oncelik: 1 });
    const ham2 = await kartAc('hammadde');
    await isEmirleriAc([yeniAdim({ bilesenler: [{ malzemeId: ham2, miktar: 1, fireYuzde: 0 }] }), yeniAdim({ bilesenler: [{ malzemeId: a, miktar: 2, fireYuzde: 0 }, { malzemeId: b, miktar: 2, fireYuzde: 0 }] })], 5);
    await canliyaAl(await taslaktaOner());
    const l = await vt().tx((db) => canliPlanIhtiyaclari(db));
    assert.deepEqual(l.filter((x) => x.malzemeNo === ham).map((x) => x.miktar), [60]);
  });
  test('4498: ağaçtaki ara YM\'nin canlı emri A\'nın ağacında arz, hammadde bir kez', async () => {
    const ham = await kartAc('hammadde');
    const b = await kartAc('yarimamul');
    const bRota = await yururlugeAlinmisRota(b, [yeniAdim({ bilesenler: [{ malzemeId: ham, miktar: 3, fireYuzde: 0 }] })]);
    const a = await kartAc('yarimamul');
    await yururlugeAlinmisRota(a, [yeniAdim({ bilesenler: [{ malzemeId: b, miktar: 1, fireYuzde: 0 }] })]);
    await tamam(c.planlama, 'POST', `/rota/revizyonlar/${bRota}/emre-kopyala`, { projeId: durum().denemeProjeId, adet: 10, teslim: null, oncelik: 1 });
    const ham2 = await kartAc('hammadde');
    await isEmirleriAc([yeniAdim({ bilesenler: [{ malzemeId: ham2, miktar: 1, fireYuzde: 0 }] }), yeniAdim({ bilesenler: [{ malzemeId: a, miktar: 2, fireYuzde: 0 }] })], 5);
    await canliyaAl(await taslaktaOner());
    const l = await vt().tx((db) => canliPlanIhtiyaclari(db));
    assert.deepEqual(l.filter((x) => x.malzemeNo === ham).map((x) => x.miktar), [30]);
  });
});

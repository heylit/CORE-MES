import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { degerlendirmeSonucu } from '#paylasilan/sozlesme/planlama.ts';
import { degerlendirmeYap } from './degerlendirme.ts';
import { cozumGirdisi, planGirdisi } from './plan-girdisi.ts';
import { motorYukle } from './plan-motoru.ts';

// 4981 (1559 a): çok katmanlı emrin alt düğüm adımında emirde değişen istasyon, süre, bekleme, dış kontrol ve içeri alma iki yolda da geçer:
// Kokpit'in planı (planGirdisi) ve canlı planı dizen çözüm (cozumGirdisi). Kök ürün 50 (OP10, OP20) iki düğümün de çıktısını tüketir:
// 0.1 OP10'da, 0.2 OP20'de; ikisi de ürün 60'tır (OP10 istasyon 10, OP20 istasyon 20 ya da aday 30, OP30 fason 3 gün, OP40 istasyon 10).
// Üç katmanlı örnekte 0.1'in OP20'si 0.1.1'in (ürün 70: OP10 istasyon 10) çıktısını bekler. Makineler: istasyon 10: 100, 20: 200, 30: 300, 40: 400; istasyon 90'ın makinesi yok. Veriler uydurmadır.

type Alan = Record<string, unknown>;
const adim = (p: string, op: number, ist: string | null, cycle: number | null, a: Alan = {}): Alan => ({
  id: `${p}-o${String(op)}`, seq: op, opNo: op, opId: '13', stationId: ist, fasonId: null, kisiId: null, terminGun: null, setup: 0, cycle, alts: [], altTimes: {}, ins: [], ...a });
const ROTALAR: Record<string, Alan[]> = {
  50: [adim('50', 10, '10', 10, { ins: [{ itemId: '60', qty: 1 }] }), adim('50', 20, '10', 10, { ins: [{ itemId: '60', qty: 1 }] })],
  60: [adim('60', 10, '10', 10), adim('60', 20, '20', 30, { alts: ['30'], altTimes: { 30: { setup: 5, cycle: 40 } } }), adim('60', 30, null, null, { fasonId: '7', terminGun: 3 }), adim('60', 40, '10', 10)],
  70: [adim('70', 10, '10', 60)],
};
const ROTADAKI: Record<number, Alan> = {
  10: { fasonId: null, terminGun: null, stationId: '10', setup: 0, cycle: 10 }, 20: { fasonId: null, terminGun: null, stationId: '20', setup: 0, cycle: 30 },
  30: { fasonId: '7', terminGun: 3, stationId: null, setup: null, cycle: null }, 40: { fasonId: null, terminGun: null, stationId: '10', setup: 0, cycle: 10 },
};
type Adimlar = Record<number, Alan>;
const emir = (id: string, dugumler: Alan[] | null, a: Alan = {}): Alan => ({
  id, no: `UE-${id}`, itemId: '50', qty: 4, start: '2026-10-19', due: '2026-12-20', priority: 2, note: '', status: 'serbest', rev: 'r50', ...(dugumler ? { dugumler } : {}), ...a });
const dugum = (ad: string, ustOpNo: number, temel: number, adimlar: Adimlar): Alan => ({
  dugum: ad, itemId: '60', carpan: 1, birim: 1, ust: '0', ustOpNo,
  adimlar: [10, 20, 30, 40].map((op) => ({ opNo: temel + op, kaynakOpNo: op, durum: 'bekliyor', yer: ROTADAKI[op], ...adimlar[op] })) });
// carpan: 0.1'in kök başına adedi; emirler, opYer ve calisanAdimlar varsayılan iki emrin yanına eklenir.
interface Ek { rota60?: Alan[]; carpan?: number; ucKatman?: boolean; emirler?: Alan[]; opYer?: Alan; calisanAdimlar?: Alan[] }
const altAlt: Alan = { dugum: '0.1.1', itemId: '70', carpan: 1, birim: 1, ust: '0.1', ustOpNo: 20, adimlar: [{ opNo: 3010, kaynakOpNo: 10, durum: 'bekliyor', yer: ROTADAKI[10] }] };
const kaynak = (d1: Adimlar, x: Ek = {}): { durum: Alan; ek: Alan } => ({
  durum: {
    wcs: [{ id: '1', code: 'IM-1', name: 'Merkez', week: null, aktif: true }],
    stations: ['10', '20', '30', '40', '90'].map((id) => ({ id, code: `I${id}`, name: `Istasyon ${id}`, wcId: '1', eff: 100, opPer: 1, count: 1, aktif: true })),
    machines: [['100', '10'], ['200', '20'], ['300', '30'], ['400', '40']].map(([id, st]) => ({ id, code: `M${id!}`, name: `Makine ${id!}`, stationId: st, status: 'aktif', aktif: true })),
    people: [], fasonFirms: [{ id: '7', name: 'ORN-Kaplama' }],
    items: [{ id: '50', code: 'ORN-1', name: 'Ornek govde', type: 'mamul', unit: 'adet', stock: 0 }, { id: '60', code: 'ORN-2', name: 'Ornek mil', type: 'yari', unit: 'adet', stock: 0 },
      { id: '70', code: 'ORN-3', name: 'Ornek pim', type: 'yari', unit: 'adet', stock: 0 }],
    opdefs: [{ id: '13', code: 'OP', name: 'Isleme' }],
    routes: { 50: { steps: ROTALAR['50'] }, 60: { steps: x.rota60 ?? ROTALAR['60'] }, 70: { steps: ROTALAR['70'] } },
    routeRevs: ['50', '60', '70'].map((id) => ({ id: `r${id}`, itemId: id, status: 'yururlukte' })),
    cal: { shifts: [{ id: '3', name: 'Gunduz', start: '08:00', end: '16:00', breaks: [] }], holidays: [] },
    emirler: {
      orders: [...['1', '2'].map((id) => emir(id, [...(id === '1' && x.ucKatman ? [altAlt] : []), { ...dugum('0.1', 10, 1000, id === '1' ? d1 : {}), ...(x.carpan === undefined ? {} : { carpan: x.carpan, birim: x.carpan }) }, dugum('0.2', 20, 2000, {})])), ...(x.emirler ?? [])],
      opStatus: {}, opProg: {}, opYer: x.opYer ?? {},
    },
    ...(x.calisanAdimlar ? { calisanAdimlar: x.calisanAdimlar } : {}),
  },
  ek: { takvim: { hafta: { 1: { 1: ['3'], 2: ['3'], 3: ['3'], 4: ['3'], 5: ['3'] } }, kisiVardiyasi: {} }, makineNotu: null, kisiGorevi: null },
});
const KAYIT = { version: 7, savedAt: 9, items: [], opdefs: [], machines: [], routes: {}, orders: [] };
const calisma = (): Alan => ({
  surum: 2, D: { meta: { ad: 'Ornek', baslangic: '2026-10-19' }, vardiyalar: [], calismaGunleri: {}, tatiller: [], urunler: [], malzemeler: [], tezgahlar: [], personel: [], siparisler: [], ayarlar: {} },
  rrSavedAt: 9, dataVer: 1, down: [], ekMesai: [], locks: {}, gercek: {}, w: { famK: 0.3, mat: 'sert', dondurma: 0, fasonGun: 7 },
  param: { tampon: false, tamponZ: 0, acilPay: 0 }, kapali: [], olaylar: [], plan: null,
});
interface Is { S: number; C: number; m: string }
interface Tezgah { id: string; ayar: number; cevrim: number }
interface RotaAdimi { k: string; fason?: string; bekleme?: number; tezgahlar?: Tezgah[] }
interface Veri { siparisler: { id: string; urun: string; adimYeri?: Alan }[]; urunler: { id: string; rota: RotaAdimi[] }[]; fasoncular?: { id: string; sureGun: number }[] }

function kokpit(d1: Adimlar, c: Alan = calisma(), x?: Ek): { S: Alan & { dataVer: number; D: Veri }; ops: Record<string, Is>; fail: string[] } {
  const g = planGirdisi({ calisma: c, kayit: KAYIT, kaynak: kaynak(d1, x), bugun: '2026-10-19' });
  assert.ok(g);
  const p = motorYukle().schedule(g.st, 'dagit', null) as unknown as { ops: Record<string, Is>; fail?: string[] };
  return JSON.parse(JSON.stringify({ S: g.S, ops: p.ops, fail: p.fail ?? [] }));
}
const ANAHTARLAR = ['UE-1|3010', 'UE-1|1010', 'UE-1|1020', 'UE-1|1040', 'UE-1|2010', 'UE-1|2020', 'UE-1|2040', 'UE-1|10', 'UE-1|20', 'UE-2|1010', 'UE-3|10'];
interface Canli { D: Veri; urun: (sid: string) => string; adim: (sid: string, op: number) => RotaAdimi; gun: (sid: string, op: number) => number | undefined; coz: () => Record<string, Is> }
function canli(d1: Adimlar, kisi?: string, x?: Ek, calisanlar: Alan[] = []): Canli {
  const suren = calisanlar.map((y) => y['anahtar']);
  const g = cozumGirdisi({ calisma: calisma(), kayit: KAYIT, kaynak: kaynak(d1, x), istek: {
    simdi: '2026-10-19T05:00:00Z', kuyruklar: [{ makineId: 100, anahtarlar: ANAHTARLAR.filter((a) => a !== kisi && !suren.includes(a)) }], sabitler: [], calisanlar,
    ...(kisi === undefined ? {} : { kisiKuyruklari: [{ kisiId: 31, anahtarlar: [kisi] }] }),
  } } as unknown as Parameters<typeof cozumGirdisi>[0]) as unknown as { st: { D: Veri; w?: Alan }; taban: unknown } | null;
  assert.ok(g);
  const D = g.st.D, urun = (sid: string) => D.siparisler.find((s) => s.id === sid)!.urun;
  const adimi = (sid: string, op: number) => D.urunler.find((u) => u.id === urun(sid))!.rota[[10, 20, 30, 40].indexOf(op)]!;
  const coz = (): Record<string, Is> => {
    const m = motorYukle() as unknown as { W0: Alan; stHazirla: (st: Alan) => unknown; takvimliCoz: (st: unknown, kip: string, taban: unknown) => { ops: Record<string, Is> } };
    return JSON.parse(JSON.stringify(m.takvimliCoz(m.stHazirla({ ...g.st, w: { ...m.W0, ...g.st.w } }), 'yeni', g.taban).ops)) as Record<string, Is>;
  };
  const gun = (sid: string, op: number): number | undefined => {
    const c = (motorYukle().compile(g.st as never) as unknown as { byId: Record<string, { c: { gun?: number; gecen?: number }[] }> }).byId[`${sid}.${String(adimi(sid, op).k)}`]?.c[0];
    return c?.gun === undefined ? undefined : c.gun - (c.gecen ?? 0);
  };
  return { D, urun, adim: adimi, gun, coz };
}
const sure = (r: RotaAdimi) => (r.tezgahlar ?? []).map((t) => [t.id, t.ayar, t.cevrim]);
const yer = (op: number, a: Alan): Adimlar => ({ [op]: { yer: { ...ROTADAKI[op], ...a } } });
const ICERIDE = { fasonId: null, terminGun: null, stationId: '40', setup: 10, cycle: 20 };
// Vardiya 08:00-16:00: geceye taşan işin arası (16 saat) işlem süresi değildir.
const sureDk = (x: Is) => Math.round((x.C - x.S) * 60) % 960;

describe('4981: alt parça adımının emirdeki yeri', () => {
  test('K12, K15: yeri değişmemiş alt parçada fark kaydı ve ürün kopyası oluşmaz; yer alanı gelmeyen kayıtla plan aynıdır', () => {
    const once = kokpit({ 10: { yer: undefined }, 20: { yer: undefined }, 30: { yer: undefined }, 40: { yer: undefined } }), r = kokpit({});
    assert.deepEqual(r.fail, []);
    assert.deepEqual(r.ops, once.ops);
    assert.equal(r.S.D.siparisler.some((s) => 'adimYeri' in s), false);
    const c = canli({});
    assert.deepEqual(['1', '1-Y1', '1-Y2'].map(c.urun), ['50', '60', '60']);
  });

  test('K1: istasyonu değişen adım yeni istasyonun makinesine emrin süresiyle yerleşir; reçetedeki istasyonlar aday kalır', () => {
    const y = yer(20, { stationId: '40', setup: 10, cycle: 20 }), r = kokpit(y), x = r.ops['1-Y1.20']!;
    assert.deepEqual([x.m, sureDk(x)], ['400', 90]);
    // Kuyruğun makinesi (100) her çözümde adaylara eklenir.
    assert.deepEqual(sure(canli(y).adim('1-Y1', 20)), [['400', 10, 20], ['200', 0, 30], ['300', 5, 40], ['100', 10, 20]]);
  });

  test('K2: yalnız ayarı ya da çevrimi değişen adım emrin süresiyle; boş süre reçeteninkidir', () => {
    for (const [a, tz] of [[{ setup: 15 }, [15, 30]], [{ cycle: 45 }, [0, 45]], [{ setup: null, cycle: 45 }, [0, 45]], [{ setup: 15, cycle: null }, [15, 30]]] as const) {
      const y = yer(20, a), fark = kokpit(y).S.D.siparisler.find((s) => s.id === '1-Y1')!.adimYeri!['20'] as RotaAdimi;
      assert.deepEqual(sure(fark), [['200', ...tz], ['300', 5, 40]], JSON.stringify(a));
      assert.deepEqual(sure(canli(y).adim('1-Y1', 20))[0], ['200', ...tz], JSON.stringify(a));
    }
  });

  test('K3: içeri alınan adım istasyonunun makinesindedir; istasyonsuz ya da makinesiz istasyonda fason kalır', () => {
    const y = yer(30, ICERIDE), x = kokpit(y).ops['1-Y1.30']!, c = canli(y);
    assert.deepEqual([x.m, sureDk(x)], ['400', 90]);
    assert.deepEqual([c.adim('1-Y1', 30).fason, sure(c.adim('1-Y1', 30))], [undefined, [['400', 10, 20]]]);
    for (const stationId of [null, '90']) {
      const f = yer(30, { ...ICERIDE, stationId });
      assert.equal(kokpit(f).ops['1-Y1.30']!.m, '@7', String(stationId));
      assert.ok(canli(f).adim('1-Y1', 30).fason, String(stationId));
    }
  });

  test('K4: dış kontrole alınan adım tezgâh tutmaz; geçen gün düşülür', () => {
    const y = yer(20, { stationId: null, setup: null, cycle: null, kontrolDisi: true, terminGun: 4, gecenGun: 1 }), x = kokpit(y).ops['1-Y1.20']!, c = canli(y);
    assert.deepEqual([x.m, x.C - x.S], ['@~dis-kontrol', 72]);
    assert.deepEqual([c.adim('1-Y1', 20).tezgahlar, c.gun('1-Y1', 20)], [[], 3]);
  });

  test('fasondaki alt parça adımında eski alanlar (fasonId, terminGun) da gelir; yer alanı esastır: tahmin günü ve bekleme geçer', () => {
    const o = kokpit({ 20: { fasonId: '7', terminGun: null, yer: { fasonId: '7', terminGun: null, stationId: null, setup: null, cycle: null, tahminGun: 5, bekleme: 600 } } }).ops, x = o['1-Y1.20']!;
    assert.deepEqual([x.m, x.C - x.S], ['@7', 120]);
    assert.ok(o['1-Y1.30']!.S >= x.C + 10);
  });

  test('K5: emirde değişen bekleme ardılı bekletir; kaldırılan bekleme bekletmez', () => {
    const ara = (y: Adimlar, rota60?: Alan[]) => { const o = kokpit(y, calisma(), rota60 && { rota60 }).ops; return o['1-Y1.20']!.S - o['1-Y1.10']!.C; };
    const bekleyen = ROTALAR['60']!.map((s) => (s['opNo'] === 10 ? { ...s, beklemeDk: 2880 } : s));
    assert.ok(ara(yer(10, { bekleme: 2880 })) >= 48);
    assert.equal(canli(yer(10, { bekleme: 2880 })).adim('1-Y1', 10).bekleme, 48);
    const rotadan = canli({}, undefined, { rota60: bekleyen }).adim('1-Y1', 10).bekleme;
    assert.equal(rotadan, 48, 'örnek: reçetede bekleme var');
    assert.equal(canli(yer(10, { bekleme: null }), undefined, { rota60: bekleyen }).adim('1-Y1', 10).bekleme, undefined);
    assert.ok(ara(yer(10, { bekleme: 2880 }), bekleyen) >= 48);
    assert.ok(ara(yer(10, { bekleme: null }), bekleyen) < 48);
  });

  test('K6, K14: fasona alınan adım termin günü, yoksa tahmin günü kadar sürer; yer alanı olmayan eski kayıtta firma ve termin günü yeter', () => {
    const f = (a: Alan) => yer(20, { stationId: null, setup: null, cycle: null, fasonId: '7', ...a });
    for (const [y, gun] of [[f({ terminGun: 2 }), 2], [f({ tahminGun: 5 }), 5], [{ 20: { yer: undefined, fasonId: '7', terminGun: 2 } }, 2]] as [Adimlar, number][]) {
      const x = kokpit(y).ops['1-Y1.20']!;
      assert.deepEqual([x.m, x.C - x.S, canli(y).gun('1-Y1', 20)], ['@7', gun * 24, gun]);
    }
  });

  test('K7, K13: geri alınan adım tezgâhına döner; yer değişikliği planı bir kez eskitir', () => {
    const ilk = kokpit({}), y = yer(20, { stationId: '40', setup: 10, cycle: 20 });
    const degisti = kokpit(y, ilk.S), tekrar = kokpit(y, degisti.S), donen = kokpit({}, tekrar.S);
    assert.deepEqual([degisti.S.dataVer, tekrar.S.dataVer, donen.S.dataVer].map((v) => v - ilk.S.dataVer), [1, 1, 2]);
    assert.deepEqual(donen.ops, ilk.ops);
  });

  test('K8: kişinin yaptığı alt parça adımı emrin süresiyle kişinin tezgâhındadır', () => {
    const c = canli(yer(40, { setup: 5, cycle: 25 }), 'UE-1|1040').adim('1-Y1', 40);
    assert.deepEqual((c.tezgahlar ?? []).map((t) => [t.id.startsWith('kisi-31'), t.ayar, t.cevrim]), [[true, 5, 25]]);
  });

  test('K9: ana parçanın alt parçayı tüketen adımı alt parçanın yeni bitişini bekler', () => {
    const uzun = yer(40, { cycle: 600 });
    for (const [ad, once, r] of [['Kokpit', kokpit({}).ops, kokpit(uzun).ops], ['canlı', canli({}).coz(), canli(uzun).coz()]] as const) {
      assert.ok(r['1-Y1.40']!.C > once['1-Y1.40']!.C, ad);
      assert.ok(r['1.10']!.S >= r['1-Y1.40']!.C, ad);
    }
  });

  test('K10: aynı ürünün öteki düğümü, başka emri ve ürünün kendisi değişmez', () => {
    const y = yer(20, { stationId: '40', setup: 10, cycle: 20 }), r = kokpit(y), c = canli(y);
    assert.deepEqual(r.S.D.siparisler.filter((s) => 'adimYeri' in s).map((s) => [s.id, Object.keys(s.adimYeri!)]), [['1-Y1', ['20']]]);
    assert.deepEqual(r.S.D.urunler, kokpit({}).S.D.urunler);
    assert.deepEqual(['1', '1-Y1', '1-Y2', '2-Y1'].map(c.urun), ['50', '60#1-Y1', '60', '60']);
  });

  test('K11 ve rotada bulunmayan adım: biten adımın ve op numarası rotada olmayan adımın yeri geçmez', () => {
    const y = { 20: { yer: { ...ROTADAKI[20], stationId: '40', setup: 10, cycle: 20 }, kaynakOpNo: 99 } };
    assert.equal(kokpit(y).S.D.siparisler.some((s) => 'adimYeri' in s), false);
    assert.equal(canli(y).urun('1-Y1'), '60');
    const bitti = { 10: { durum: 'tamam', yer: { ...ROTADAKI[10], stationId: '40', setup: 10, cycle: 20 } } }, biten = kokpit(bitti);
    assert.equal('1-Y1.10' in biten.ops, false);
    assert.equal(biten.S.D.siparisler.some((s) => 'adimYeri' in s), false);
    assert.equal(canli(bitti).urun('1-Y1'), '60');
  });

  test('E1: bölünmüş partinin alt parçası ile ana emrinki birbirini etkilemez', () => {
    const y = { ...ROTADAKI[20], stationId: '40', setup: 10, cycle: 20 }, parti = (a: Adimlar) => ({ emirler: [emir('3', [dugum('0.1', 10, 1000, a), dugum('0.2', 20, 2000, {})], { parentId: '1', qty: 2 })] });
    const yerliler = (r: ReturnType<typeof kokpit>) => r.S.D.siparisler.filter((s) => 'adimYeri' in s).map((s) => s.id);
    assert.deepEqual(yerliler(kokpit({}, calisma(), parti({ 20: { yer: y } }))), ['3-Y1']);
    assert.deepEqual(yerliler(kokpit({ 20: { yer: y } }, calisma(), parti({}))), ['1-Y1']);
  });

  test('E2: dış kontrolde geçen gün artınca plan yeniden eskimez', () => {
    const y = (gecenGun: number) => yer(20, { stationId: null, setup: null, cycle: null, kontrolDisi: true, terminGun: 4, gecenGun });
    const bir = kokpit(y(1));
    assert.equal(kokpit(y(2), bir.S).S.dataVer, bir.S.dataVer);
  });

  test('E4: üç katmanda ortadaki düğümün yeri değişen adımı alttakini bekler, kökü bekletir', () => {
    const y = yer(20, { stationId: '40', setup: 10, cycle: 20 });
    for (const [ad, r] of [['Kokpit', kokpit(y, calisma(), { ucKatman: true }).ops], ['canlı', canli(y, undefined, { ucKatman: true }).coz()]] as const) {
      assert.equal(sureDk(r['1-Y1.20']!), 90, ad);
      assert.ok(r['1-Y1.20']!.S >= r['1-Y1-Y1.10']!.C, ad);
      assert.ok(r['1.10']!.S >= r['1-Y1.40']!.C && r['1-Y1.40']!.S >= r['1-Y1.20']!.C, ad);
    }
  });

  test('E5: kök başına iki adet isteyen düğümde süre emrin parça süresi çarpı düğüm adedidir', () => {
    const x = kokpit(yer(20, { stationId: '40', setup: 10, cycle: 20 }), calisma(), { carpan: 2 }).ops['1-Y1.20']!;
    assert.deepEqual([x.m, sureDk(x)], ['400', 170]);
  });

  test('E6: tezgâhta süren alt parça adımı sürdüğü tezgâhta sunucunun kalanıyla biter; emirdeki yeni ayar yeniden eklenmez', () => {
    const suren = { anahtar: 'UE-1|1020', makineId: '200', baslangic: '2026-10-19T05:00:00Z', sayimAni: null, kalanVerimliDk: 60, saglam: 2, adet: 4 };
    const ek = { calisanAdimlar: [suren] }, calisiyor = (a: Alan): Adimlar => ({ 10: { durum: 'tamam', yer: undefined }, 20: { durum: 'calisiyor', yer: { ...ROTADAKI[20], ...a } } });
    const y = { stationId: '40', setup: 90, cycle: 45 };
    for (const [ad, once, r] of [
      ['Kokpit', kokpit(calisiyor({}), calisma(), ek).ops, kokpit(calisiyor(y), calisma(), ek).ops],
      ['canlı', canli(calisiyor({}), undefined, {}, [{ ...suren, makineId: 200 }]).coz(), canli(calisiyor(y), undefined, {}, [{ ...suren, makineId: 200 }]).coz()],
    ] as const) assert.deepEqual([r['1-Y1.20']!.m, r['1-Y1.20']!.C], ['200', once['1-Y1.20']!.C], ad);
  });

  test('E7: aynı düğümde iki adım birden değişir, ikisi de geçer', () => {
    const y = { ...yer(10, { stationId: '40', setup: 10, cycle: 20 }), ...yer(20, { stationId: null, setup: null, cycle: null, fasonId: '7', terminGun: 2 }) };
    const r = kokpit(y), c = canli(y), fark = r.S.D.siparisler.find((s) => s.id === '1-Y1')!.adimYeri!;
    assert.deepEqual([sure(fark['10'] as RotaAdimi)[0], r.ops['1-Y1.20']!.m], [['400', 10, 20], '@7']);
    assert.deepEqual([sure(c.adim('1-Y1', 10))[0], c.gun('1-Y1', 20), c.urun('1-Y1')], [['400', 10, 20], 2, '60#1-Y1']);
    assert.equal(c.D.urunler.filter((u) => u.id.startsWith('60#')).length, 1);
  });

  test('E8: iç adımın yeni istasyonunda makine yoksa reçetedeki yeri kalır', () => {
    const y = yer(20, { stationId: '90', setup: 10, cycle: 20 });
    assert.equal(kokpit(y).S.D.siparisler.some((s) => 'adimYeri' in s), false);
    assert.equal(canli(y).urun('1-Y1'), '60');
  });

  // Ürün 60 bir emirde (3) ana ürün, ötekinde (1) alt parçadır.
  const anaUrun = (opYer: Alan = {}): Ek => ({ emirler: [emir('3', null, { itemId: '60', rev: 'r60' })], opYer });

  test('E9: elle kilitli adımın istasyonu emirde değişince alt parçada sonuç ana parçadakiyle aynıdır', () => {
    const y = { ...ROTADAKI[20], stationId: '40', setup: 10, cycle: 20 };
    for (const m of ['200', '400']) {
      const kilit = (id: string) => ({ ...calisma(), locks: { [`${id}.20`]: { m, S: 24 * 7 + 8 } } });
      const alt = kokpit({ 20: { yer: y } }, kilit('1-Y1'), anaUrun()).ops['1-Y1.20']!, ana = kokpit({}, kilit('3'), anaUrun({ '3|root|2': y })).ops['3.20']!;
      assert.deepEqual([alt.m, alt.S, alt.C], [ana.m, ana.S, ana.C], m);
      assert.deepEqual([alt.m, alt.S], [m, 24 * 7 + 8], 'kilit geçer');
    }
  });

  test('E10: aynı ürünün ana ürün olduğu emir alt parçadaki değişiklikten etkilenmez', () => {
    const y = yer(20, { stationId: '40', setup: 10, cycle: 20 });
    assert.deepEqual(kokpit(y, calisma(), anaUrun()).S.D.siparisler.filter((s) => 'adimYeri' in s).map((s) => s.id), ['1-Y1']);
    assert.equal(canli(y, undefined, anaUrun()).urun('3'), '60');
  });

  test('E11: Kokpit ve canlı çözüm aynı adıma aynı adayları aynı sürelerle verir', () => {
    for (const [op, a] of [[20, { stationId: '40', setup: 10, cycle: 20 }], [20, { setup: 15 }], [20, { cycle: 45 }], [30, ICERIDE]] as const) {
      const y = yer(op, a), k = kokpit(y).S.D.siparisler.find((s) => s.id === '1-Y1')!.adimYeri![String(op)] as RotaAdimi;
      assert.deepEqual(sure(k), sure(canli(y).adim('1-Y1', op)).filter((t) => t[0] !== '100'), JSON.stringify([op, a]));
    }
  });
});

describe('4984: alt parçada biten adımın yeri ve dış kontrolde geçen gün', () => {
  test('K5: biten adımın yeri plana girmez, siparişin farkında kalır; canlı çözüm onu okumaz', () => {
    const y: Adimlar = { 10: { durum: 'tamam', yer: undefined, bitenYer: { ...ROTADAKI[10], stationId: '40', setup: 10, cycle: 20 } } };
    const r = kokpit(y), yersiz = kokpit({ 10: { durum: 'tamam', yer: undefined } });
    assert.deepEqual(r.ops, yersiz.ops);
    assert.deepEqual(sure(r.S.D.siparisler.find((s) => s.id === '1-Y1')!.adimYeri!['10'] as RotaAdimi)[0], ['400', 10, 20]);
    assert.equal(canli(y).urun('1-Y1'), '60');
  });

  test('K7, K8, K10, K12: dış kontrolde geçen gün iki yolda aynı düşer', () => {
    for (const [gecenGun, saat] of [[undefined, 96], [3, 24], [9, 0]] as const) {
      const y = yer(20, { stationId: null, setup: null, cycle: null, kontrolDisi: true, terminGun: 4, ...(gecenGun === undefined ? {} : { gecenGun }) });
      for (const [ad, o] of [['Kokpit', kokpit(y).ops], ['canlı', canli(y).coz()]] as const) assert.equal(o['1-Y1.20']!.C - o['1-Y1.20']!.S, saat, `${ad} ${String(gecenGun)}`);
    }
  });

  test('"Planı güncelle" ve "Baştan kur" da alt parçada geçen günü düşer', async () => {
    const kontrol = (gecenGun: number) => yer(20, { stationId: null, setup: null, cycle: null, kontrolDisi: true, terminGun: 4, gecenGun });
    const ilk = kokpit(kontrol(1)), c = { ...ilk.S, plan: { ops: ilk.ops, fail: [], J: {}, dataVer: ilk.S.dataVer } };
    for (const isler of [['1-Y1'], ['*']]) {
      const r = await degerlendirmeYap({ calisma: c, kayit: KAYIT, kaynak: kaynak(kontrol(3)), bugun: '2026-10-19', istek: { tur: 'plan-uygula', isler } }, Date.parse('2026-10-19T05:00:00Z'));
      assert.ok(r && !('hata' in r), JSON.stringify(r));
      const s = degerlendirmeSonucu.parse(r.sonuc);
      if (s.tur !== 'plan-uygula') return assert.fail(s.tur);
      const x = (s.plan as unknown as { ops: Record<string, Is> }).ops['1-Y1.20']!;
      assert.equal(x.C - x.S, 24, isler[0]);
    }
  });
});

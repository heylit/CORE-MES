import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { planGirdisi } from './plan-girdisi.ts';
import vm from 'node:vm';
import { motorKodu, motorYukle } from './plan-motoru.ts';

// 4381 a: firmalı fasonun dönüş süresi adımındır: adımın termin günü, yoksa motor ayarının fason günü. Firma başına süre (rotalardaki en
// büyük termin günü) ve sabit 7 gün kalkar; firmanın çıkış günü, saati ve kapasitesi aynı kalır. Kokpit'in çalışma planı (çalışma + kayıt +
// kaynak okuması); sunucu çözümü aynı hattı ve süreyi kullanır (5186). Veriler uydurmadır: vardiya 08-16 hafta içi.
const tezgah = (id: string, grup: string): Record<string, unknown> => ({ id, ad: id, grup, ucret: 750, verim: 1, vardiyalar: ['3'], opOran: 0 });
const ic = (seq: number) => ({ id: `50-o${String(seq)}`, seq, opNo: seq, opId: '13', stationId: '10', setup: 0, cycle: 30, alts: [], altTimes: {}, ins: [] });
const fasonAdim = (seq: number, ek: Record<string, unknown>) => ({ id: `50-o${String(seq)}`, seq, opNo: seq, opId: '14', stationId: null, setup: 0, cycle: 0, alts: [], altTimes: {}, ins: [], ...ek });
// İki fason adımı aynı firmada (ORN-Kaplama, 7): OP20 ve OP40; aralarda tornalama.
const adimlar = (f20: Record<string, unknown>, f40: Record<string, unknown> | null = null) =>
  [ic(10), fasonAdim(20, f20), ic(30), ...(f40 ? [fasonAdim(40, f40), ic(50)] : [])];
const kayit = (f20: Record<string, unknown>, f40: Record<string, unknown> | null = null) => ({
  version: 7, savedAt: 9,
  items: [{ id: '50', code: 'MM-1', name: 'Ornek mil', type: 'mamul' }],
  opdefs: [{ id: '13', name: 'Tornalama' }, { id: '14', name: 'Kaplama' }],
  machines: [{ id: '100', code: 'T1', name: 'Torna 1', stationId: '10', plan: tezgah('100', '10') }],
  routes: { 50: { base: null, steps: adimlar(f20, f40) } },
  orders: [{ id: 'O1', no: 'E-1', itemId: '50', qty: 4, start: '2026-10-19', due: '2026-11-20', priority: 2, status: 'serbest' }],
});
const kaynak = (opYer?: Record<string, unknown>, holidays: string[] = []) => ({
  durum: {
    wcs: [{ id: '1', code: 'IM-1', name: 'Talasli', week: null, aktif: true }],
    stations: [{ id: '10', code: 'TOR', name: 'Torna', wcId: '1', eff: 100, opPer: 1, count: 1, aktif: true }],
    machines: [{ id: '100', code: 'T1', name: 'Torna 1', stationId: '10', status: 'aktif', aktif: true }],
    people: [],
    fasonFirms: [{ id: '7', name: 'ORN-Kaplama' }],
    cal: { shifts: [{ id: '3', name: 'Gunduz', start: '08:00', end: '16:00', breaks: [] }], holidays },
    emirler: { orders: [{ id: 'O1', no: 'E-1', itemId: '50', qty: 4, start: '2026-10-19', due: '2026-11-20', priority: 2, status: 'serbest' }], opStatus: {}, opProg: {}, ...(opYer ? { opYer } : {}) },
  },
  ek: { takvim: { hafta: { 1: { 1: ['3'], 2: ['3'], 3: ['3'], 4: ['3'], 5: ['3'] } }, kisiVardiyasi: {} }, makineNotu: null, kisiGorevi: null },
});
const calisma = (w: Record<string, unknown> = {}, ek: Record<string, unknown> = {}, D: Record<string, unknown> = {}): Record<string, unknown> => ({
  surum: 2, D: { meta: { ad: 'Ornek', baslangic: '2026-10-19' }, vardiyalar: [], calismaGunleri: {}, tatiller: [], urunler: [], malzemeler: [], tezgahlar: [], personel: [], siparisler: [], ayarlar: {}, ...D },
  rrSavedAt: 9, dataVer: 1, down: [], ekMesai: [], locks: {}, gercek: {}, w: { famK: 0.3, mat: 'sert', dondurma: 4, ...w },
  param: { tampon: false, tamponZ: 0, acilPay: 0 }, kapali: [], olaylar: [], plan: null, ...ek,
});
type Is = { S: number; C: number; m: string; fas?: unknown };
type Calisma = Record<string, unknown> & { D: { fasoncular?: unknown } };
function coz(c: Record<string, unknown>, f20: Record<string, unknown>, f40: Record<string, unknown> | null = null, tatiller: string[] = []) {
  const g = planGirdisi({ calisma: c, kayit: kayit(f20, f40), kaynak: kaynak(undefined, tatiller), bugun: '2026-10-19' });
  assert.ok(g);
  const p = motorYukle().schedule(g.st, 'dagit', null) as unknown as { ops: Record<string, Is>; fail?: string[] };
  assert.equal((p.fail ?? []).length, 0, String(p.fail));
  return { ops: p.ops, st: g.st as { D: { fasoncular: { id: string; sureGun?: number; kapasite?: unknown }[] } } };
}
const saat = (g: number, s: number): number => (g - 19) * 24 + s;
const gun = (r: Is | undefined) => { assert.ok(r); return (r.C - r.S) / 24; };
const firma = (k: Record<string, unknown> = {}) => ({ fason: true, fasonId: '7', ...k });

describe('4381: firmalı fasonun süresi adım başına', () => {
  // 4477: dönüşü GKK'ya giren fasonun kontrol beklemesi termin gününe eklenir; "Yalnız adet ve hasar"da eklenmez.
  test('4477: GKK dönüşlü fason termin + kontrol beklemesi kadar, adet-hasar dönüşlü yalnız termin kadar döner', () => {
    const { ops } = coz(calisma(), firma({ terminGun: 5, kontrolBeklemeGun: 2 }), firma({ terminGun: 5, kontrolBeklemeGun: 2, donusKontrolu: 'adet_hasar' }));
    assert.deepEqual([gun(ops['O1.20']), gun(ops['O1.40'])], [7, 5]);
  });
  // 4477: dış kontrol (muayene) adımı GKK dönüşü değildir; kontrol beklemesi taşısa da günü yalnız kendi termin günüdür.
  test('4477: dış kontrol adımının günüme kontrol beklemesi eklenmez', () => {
    const { ops } = coz(calisma(), { kontrolDisi: true, fason: false, opId: '13', terminGun: 3, kontrolBeklemeGun: 2 });
    assert.equal(gun(ops['O1.20']), 3);
  });

  test('aynı firmanın iki adımı: termini olmayan ayarın günüyle (7), 15 günlük adım kendi günüyle döner', () => {
    const { ops } = coz(calisma(), firma(), firma({ terminGun: 15 }));
    assert.equal(ops['O1.20']?.m, '@7');
    assert.deepEqual([gun(ops['O1.20']), gun(ops['O1.40'])], [7, 15]);
  });

  test('çıkış tam öncülün bittiği saatteyse o gün, geçmişse sonraki çıkış gününde; tatilde çıkılmaz', () => {
    const cikis = (ek: Record<string, unknown>, tatiller: string[] = []): number => {
      const { ops } = coz(calisma({}, {}, { fasoncular: [{ id: '7', ...ek }] }), firma({ terminGun: 1 }), null, tatiller);
      assert.equal(ops['O1.10']!.C, saat(19, 10), 'örnek: öncül pazartesi 10:00\'da biter');
      return ops['O1.20']!.S;
    };
    assert.deepEqual([cikis({ cikisSaat: 10 }), cikis({ cikisSaat: 9 }), cikis({ cikisSaat: 9, cikisGunleri: ['pzt', 'car'] }), cikis({ cikisSaat: 9 }, ['2026-10-20'])],
      [saat(19, 10), saat(20, 9), saat(21, 9), saat(21, 9)]);
  });

  test('5186: firmadaki iş, acil iş önce dizilse de sınırda yer tutar; acil iş onun dönüşünden sonraki çıkışta gider', () => {
    const k = kayit(firma({ terminGun: 3 })), ilk = k.orders[0]!;
    const orders = [ilk, { ...ilk, id: 'O2', no: 'E-2', due: '2026-10-23', priority: 1 }];
    const kay = kaynak();
    const g = planGirdisi({ calisma: calisma({ dondurma: 0 }, {}, { fasoncular: [{ id: '7', kapasite: 1 }] }), kayit: { ...k, orders }, kaynak: { ...kay, durum: { ...kay.durum, emirler: { ...kay.durum.emirler, orders } } }, bugun: '2026-10-19' });
    assert.ok(g);
    Object.assign(g.st, { now: saat(20, 9), gercek: { 'O1.10': { m: '100', S: saat(19, 8), C: saat(19, 10) }, 'O2.10': { m: '100', S: saat(19, 10), C: saat(19, 12) } }, fasonGidis: { 'O1.20': saat(19, 16) } });
    const { ops } = motorYukle().schedule(g.st, 'dagit', null) as unknown as { ops: Record<string, Is> };
    assert.deepEqual([ops['O1.20']!.C, ops['O2.20']!.S], [saat(22, 16), saat(22, 16)]);
  });

  test('5186: gönderilmemiş fason saat geçince de yalnız kaçan çıkış kadar ilerler', () => {
    const g = () => { const x = planGirdisi({ calisma: calisma({ dondurma: 0 }), kayit: kayit(firma({ terminGun: 2 })), kaynak: kaynak(), bugun: '2026-10-19' }); assert.ok(x); return x.st; };
    const coz5 = (now: number, taban: Parameters<ReturnType<typeof motorYukle>['schedule']>[2]) =>
      motorYukle().schedule(Object.assign(g(), { now, gercek: { 'O1.10': { m: '100', S: saat(19, 8), C: saat(19, 10) } } }), 'dagit', taban);
    const yer = (t: number, taban: Parameters<typeof coz5>[1]) => { const r = coz5(t, taban).ops['O1.20']!; return [r.S, r.C]; };
    const anlar = [saat(19, 15), saat(19, 17), saat(20, 12)], bugun = [saat(19, 16), saat(21, 16)], yarin = [saat(20, 16), saat(22, 16)];
    assert.deepEqual(anlar.map((t) => yer(t, null)), [bugun, yarin, yarin]);
    // Kayıtlı planı koruyan hesapta başlaması geçmiş iş, tezgâh işi gibi, planlandığı yerde kalır.
    const ilk = coz5(saat(19, 11), null);
    assert.deepEqual(anlar.map((t) => yer(t, ilk)), [bugun, bugun, bugun]);
  });

  test('termin günü yoksa ayarın fason günü: 3 (eskisi sabit 7)', () => {
    assert.equal(gun(coz(calisma({ fasonGun: 3 }), firma()).ops['O1.20']), 3);
  });

  test('firmanın çıkış saati korunur: öncül pazartesi 10:00\'da biter, fason 16:00\'da çıkar', () => {
    const f = coz(calisma(), firma({ terminGun: 2 })).ops['O1.20']!;
    assert.deepEqual([f.S, f.C], [saat(19, 16), saat(21, 16)]);
  });

  test('termin modelinin katsayısı adımın gününe uygulanır', () => {
    assert.equal(gun(coz(calisma({}, {}, { terminAyar: { katFas: 1.5 } }), firma({ terminGun: 4 })).ops['O1.20']), 6);
  });

  test('senaryo olayı (+2 gün) firmanın dönüşüne eklenir; her kurulumda bir kez, çalışmanın firma kaydı değişmez', () => {
    const c = calisma({}, { olaylar: [{ tip: 'fason', f: '7', gun: 2 }] }) as Calisma;
    const ilk = coz(c, firma({ terminGun: 4 }));
    assert.equal(gun(ilk.ops['O1.20']), 6);
    assert.equal(gun(coz(c, firma({ terminGun: 4 })).ops['O1.20']), 6, 'ikinci kurulumda 8 olmaz');
    assert.equal(JSON.stringify(c.D.fasoncular ?? null).includes('ekGun'), false);
  });

  test('firma kaydı süre taşımaz; önceki kayıttaki süre kopyalanmaz, kapasite korunur', () => {
    const c = calisma({}, {}, { fasoncular: [{ id: '7', ad: 'ORN-Kaplama', sureGun: 9, kapasite: 2 }] });
    const { ops, st } = coz(c, firma());
    const f = st.D.fasoncular.find((x) => x.id === '7');
    assert.equal(f?.sureGun, undefined);
    assert.equal(f?.kapasite, 2);
    assert.equal(gun(ops['O1.20']), 7, 'eski 9 gün okunmaz');
  });
});

// Termin modeli olmadan (motorun kendi girdisi, sunucu çözümünün dışındaki çağrılar) da dönüş adımın günüdür; firmanın süresi okunmaz.
describe('4381: motorun kendi fason yerleşimi (termin modeli yok)', () => {
  test('firma 5 gün dese de adımın 2 günü; olaysız ve katsayısız', () => {
    const b = vm.createContext({}); b['self'] = b;
    vm.runInContext(motorKodu(), b);
    const m = vm.runInContext('({ W0, stHazirla, schedule })', b) as { W0: Record<string, unknown>; stHazirla: (x: unknown) => unknown; schedule: (st: unknown, k: string, t: unknown) => { ops: Record<string, Is> } };
    const GUN = ['pzt', 'sal', 'car', 'per', 'cum', 'cmt', 'paz'];
    const st = m.stHazirla({
      D: {
        meta: { baslangic: '2026-01-05' }, ayarlar: {}, vardiyalar: [{ id: 'V1', bas: '08:00', bit: '16:00' }], calismaGunleri: Object.fromEntries(GUN.map((g, i) => [g, i < 5 ? ['V1'] : []])),
        tezgahlar: [{ id: 'T1', grup: 'G' }], personel: [{ id: 'P1', vardiya: 'V1', gruplar: ['G'], ayar: true }], malzemeler: [],
        fasoncular: [{ id: 'F', ad: 'Fason', sureGun: 5, cikisGunleri: GUN, cikisSaat: 16 }],
        urunler: [{ id: 'U', rota: [{ k: '10', ad: 'OP 10', tezgahlar: [{ id: 'T1', cevrim: 60, ayar: 0 }] }, { k: '20', ad: 'Kaplama', fason: 'F', fasonGun: 2, bag: [['10', 'b']] }] }],
        siparisler: [{ id: 'S1', urun: 'U', adet: 2, termin: null }],
      },
      now: 8, down: [], ekMesai: [], eksik: [], locks: {}, pref: {}, boost: {}, gercek: {}, sapma: {}, saGecik: {}, ogren: {}, w: { ...m.W0, tampon: false },
    });
    const f = m.schedule(st, 'yeni', null).ops['S1.20'];
    assert.deepEqual([f?.S, gun(f)], [16, 2]);
  });
});

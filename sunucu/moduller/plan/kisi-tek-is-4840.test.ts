import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import vm from 'node:vm';
import { TESIS_SAAT_DILIMI } from '#paylasilan/zaman.ts';
import { degerlendirmeKodu } from './degerlendirme.ts';
import { planaAlmaHesabi } from './plana-al.ts';
import { tasimaItmesi, type TasimaGirdisi, type TasimaIsi } from './tasima-kurallar.ts';
import { yazimAni } from './planlama-kurallar.ts';

// 4840 a: kişi birden çok insanlı istasyonda çalışsa da aynı anda tek iş yapar; personel kısıtı kapalıyken de. Kişi 5 iki istasyonda (kisi-5,
// kisi-5-21), kişi 6 yalnız ikincisindedir. Vardiya hafta içi 08:00-16:00, eksen pazartesi 00:00. Veriler uydurmadır.
type Kayit = Record<string, unknown>;
type Yer = { id: string; m: string; S: number; C: number; why?: { t: string; r?: string } };
type Plan = { ops: Record<string, Yer>; fail: string[] };
interface Ic {
  W0: Kayit; stHazirla: (st: unknown) => Kayit; compile: (st: unknown) => unknown;
  schedule: (st: unknown, kip: string, taban: unknown) => Plan;
  evaluate: (p: Plan, st: unknown, ref: null) => { warn: { t: string; txt: string }[] };
  lnsDecode: (st: unknown, taban: unknown, hamle: unknown[], cx: unknown, serbest: boolean) => Plan;
  tutulamayaniOnar: (p: Plan, st: unknown, cx: unknown, serbest: boolean) => Plan;
  gecmisArkasi: (st: unknown, cx: unknown, taban: Record<string, unknown>) => string[];
  cakisanIsler: (p: Plan, cx: unknown) => { t: string; id: string; txt: string }[];
  GEVSEK: Record<string, (st: unknown) => void>;
}
// degistir: motorun bir parçasını değiştiren kod; değişikliğin planı etkileyip etkilemediğini ölçmek içindir.
function motor(degistir?: string): Ic {
  const b = vm.createContext({ GIRDI_SAAT_DILIMI: TESIS_SAAT_DILIMI }); b['self'] = b;
  vm.runInContext(degerlendirmeKodu(), b);
  if (degistir !== undefined) vm.runInContext(degistir, b);
  return vm.runInContext('({ W0, stHazirla, compile, schedule, evaluate, lnsDecode, tutulamayaniOnar, gecmisArkasi, cakisanIsler, GEVSEK })', b) as Ic;
}
const GUN = ['pzt', 'sal', 'car', 'per', 'cum', 'cmt', 'paz'];
const HAFTA = Object.fromEntries(GUN.map((g, i) => [g, i < 5 ? ['V1'] : []]));
// Emir: [kimlik, aday tezgâhlar, parça başı dakika, adet (yoksa 1)]. Tek adımlıdır; adım kimliği '<emir>.10'.
type Emir = [string, string[], number, number?];
const veri = (emirler: readonly Emir[], molalar: { bas: string; bit: string }[] = []) => ({
  meta: { ad: 'Ornek', baslangic: '2026-01-05' }, ayarlar: {}, vardiyalar: [{ id: 'V1', bas: '08:00', bit: '16:00', molalar }], calismaGunleri: HAFTA, tatiller: [],
  tezgahlar: [{ id: 'kisi-5', ad: 'ORN-Montaj', grup: 'A', vardiyalar: ['V1'] }, { id: 'kisi-5-21', ad: 'ORN-Capak', grup: 'B', vardiyalar: ['V1'] }, { id: 'kisi-6', ad: 'ORN-Capak 2', grup: 'B', vardiyalar: ['V1'] }, { id: 'T1', grup: 'G', opOran: 1 }, { id: 'T2', grup: 'G', opOran: 1 }],
  personel: [{ id: '5', vardiya: 'V1', gruplar: ['A', 'B'], ayar: true, makineler: ['kisi-5', 'kisi-5-21'] }, { id: '6', vardiya: 'V1', gruplar: ['B'], makineler: ['kisi-6'] },
    { id: '4', vardiya: 'V1', gruplar: ['G'], makineler: ['T1', 'T2'] }],
  malzemeler: [], urunler: emirler.map(([id, t, dk]) => ({ id: `U${id}`, rota: [{ k: '10', ad: 'OP 10', transfer: 1, bag: [], tezgahlar: t.map((m) => ({ id: m, cevrim: dk, ayar: 0 })) }] })),
  siparisler: emirler.map(([id, , , adet]) => ({ id, urun: `U${id}`, adet: adet ?? 1, termin: '2026-01-30 16:00' })),
});
function durum(m: Ic, emirler: readonly Emir[], kapali: readonly string[], ek: Kayit = {}, molalar: { bas: string; bit: string }[] = []) {
  const st = m.stHazirla({ D: veri(emirler, molalar), now: 8, down: [], ekMesai: [], eksik: [], locks: {}, pref: {}, boost: {}, gercek: {}, sapma: {}, saGecik: {}, ogren: {}, ...ek, w: { ...m.W0, tampon: false } });
  for (const k of kapali) m.GEVSEK[k]!(st);
  return st;
}
const kesisen = (p: Plan, tezgahlar: readonly string[]) => {
  const l = Object.values(p.ops).filter((r) => tezgahlar.includes(r.m));
  return l.flatMap((a) => l.filter((b) => a.id < b.id && a.S < b.C - 1e-6 && b.S < a.C - 1e-6).map((b) => `${a.id} ${b.id}`));
};
const karisik = (tohum: number) => Array.from({ length: 24 }, (_, n): Emir =>
  [`E${String(n + 10)}`, [['T1', 'T2'], ['kisi-5'], ['kisi-5-21', 'kisi-6'], ['kisi-5-21']][(n + ((n * tohum) % 7)) % 4]!, 7 + ((n * 37 * tohum) % 200)]);
const KISI5 = ['kisi-5', 'kisi-5-21'];

describe('motor: kişi aynı anda tek iş yapar (4840)', () => {
  const m = motor();
  test('T1: personel kısıtı kapalı, iki istasyonda iki iş: kesişmez, arka arkaya dizilir, neden kişidir', () => {
    const p = m.schedule(durum(m, [['E1', ['kisi-5'], 60], ['E2', ['kisi-5-21'], 60]], ['personel']), 'yeni', null);
    const l = Object.values(p.ops).sort((a, b) => a.S - b.S);
    assert.deepEqual(l.map((r) => [r.S, r.C]), [[8, 9], [9, 10]]);
    assert.deepEqual([l[1]!.why?.t, l[1]!.why?.r], ['kisi', l[0]!.id]);
  });
  test('T3: kısa işler dakikasıyla arka arkaya gelir, on beş dakikalık dilime yuvarlanmaz', () => {
    const emirler = Array.from({ length: 20 }, (_, n): Emir => [`E${String(n + 10)}`, [KISI5[n % 2]!], 4]);
    const p = m.schedule(durum(m, emirler, ['personel']), 'yeni', null);
    assert.deepEqual(kesisen(p, KISI5), []);
    assert.ok(Math.abs(Math.max(...Object.values(p.ops).map((r) => r.C)) - (8 + 80 / 60)) < 1e-6);
  });
  test('T4: kısıt kapalıyken makinelerin operatör oranı yine sayılmaz; açıkken sayılır', () => {
    const E: Emir[] = [['E1', ['T1'], 120], ['E2', ['T2'], 120]];
    const S = (kapali: string[]) => Object.values(m.schedule(durum(m, E, kapali), 'yeni', null).ops).map((r) => r.S).sort((a, b) => a - b);
    assert.deepEqual(S(['personel']), [8, 8]);
    assert.deepEqual(S([]), [8, 10]);
  });
  test('T5: makinede de çalışan kişi, kısıt kapalıyken makine işiyle aynı saatte el işinde görünebilir', () => {
    const st = durum(m, [['E1', ['T1'], 60], ['E2', ['kisi-5'], 60]], ['personel']);
    assert.deepEqual(Object.values(m.schedule(st, 'yeni', null).ops).map((r) => r.S), [8, 8]);
  });
  test('kişinin bir tezgâhı dolunca öteki tezgâhının önceki denemesi de yenilenir: plan her deneme taze yapılmış gibi çıkar', () => {
    const taze = motor('yerDegisti = (cx, ctx) => { for (const x in cx.M) ctx.ver[x] = (ctx.ver[x] || 0) + 1; }');
    for (let tohum = 1; tohum <= 15; tohum += 1) {
      const kos = (z: Ic, ek: Kayit) => JSON.stringify(Object.values(z.schedule(durum(z, karisik(tohum), ['personel'], ek), 'dagit', null).ops).map((r) => [r.id, r.m, r.S, r.C]));
      for (const ek of [{}, { sira: { E12: 0, E19: 1, E26: 2 }, siraKur: 1 }]) assert.equal(kos(m, ek), kos(taze, ek), `tohum ${String(tohum)} ${JSON.stringify(ek)}`);
    }
  });
  test('T6: kısıt açıkken plan kişi bağı olmadan kurulanla aynıdır; kapalıyken ayrılır', () => {
    const y = motor('kisiTezgahlariniBagla = () => {}');
    let ayrilan = 0;
    for (let tohum = 1; tohum <= 15; tohum += 1) {
      const E = karisik(tohum);
      const kos = (z: Ic, kapali: string[]) => JSON.stringify(Object.values(z.schedule(durum(z, E, kapali), 'dagit', null).ops).map((r) => [r.id, r.m, r.S, r.C]));
      assert.equal(kos(m, []), kos(y, []), `tohum ${String(tohum)}`);
      if (kos(m, ['personel']) !== kos(y, ['personel'])) ayrilan += 1;
    }
    assert.equal(ayrilan, 15);
  });
  test('T7: öteki kişi kısıtları da kapalıyken kişinin işleri kesişmez, plan boş kalmaz', () => {
    for (const k of [['personel', 'yetkin'], ['personel', 'devam'], ['personel', 'ayarci'], ['yetkin']]) {
      const p = m.schedule(durum(m, [['E1', ['kisi-5'], 60], ['E2', ['kisi-5-21'], 60]], k), 'yeni', null);
      assert.deepEqual([p.fail.length, Object.keys(p.ops).length, kesisen(p, KISI5)], [0, 2, []], k.join(' '));
    }
  });
  test('T10: iki kişiye bölünmüş adımın payları aynı anda yürür; kişinin öteki işi kendi payıyla kesişmez', () => {
    const elleBol = { 'E1.10': [{ adet: 2, m: 'kisi-5-21' }, { adet: 2, m: 'kisi-6' }] };
    const p = m.schedule(durum(m, [['E1', ['kisi-5-21', 'kisi-6'], 60, 4], ['E2', ['kisi-5'], 60]], ['personel'], { elleBol }), 'yeni', null);
    const pay = Object.values(p.ops).filter((r) => r.id.startsWith('E1.'));
    assert.deepEqual(pay.map((r) => r.m).sort(), ['kisi-5-21', 'kisi-6']);
    assert.ok(pay[0]!.S < pay[1]!.C && pay[1]!.S < pay[0]!.C, 'paylar aynı anda');
    assert.deepEqual(kesisen(p, KISI5), []);
  });
  test('T11: ikinci iş vardiya sonunu aşınca ertesi vardiyada sürer', () => {
    const p = m.schedule(durum(m, [['E1', ['kisi-5'], 360], ['E2', ['kisi-5-21'], 240]], ['personel']), 'yeni', null);
    const l = Object.values(p.ops).sort((a, b) => a.S - b.S);
    assert.deepEqual(kesisen(p, KISI5), []);
    assert.equal(l[1]!.S, l[0]!.C);
    assert.equal(l[1]!.C, 34);
  });
  test('T11: öğle arası bugünkü gibi düşer: araya gelen iş aradan sonra sürer, sıradaki onun bitişinde başlar', () => {
    const st = durum(m, [['E1', ['kisi-5'], 300], ['E2', ['kisi-5-21'], 60]], ['personel'], {}, [{ bas: '12:00', bit: '12:30' }]);
    const l = Object.values(m.schedule(st, 'yeni', null).ops).sort((a, b) => a.S - b.S);
    assert.deepEqual(kesisen({ ops: Object.fromEntries(l.map((r) => [r.id, r])), fail: [] }, KISI5), []);
    // Toplam 6 saat iş ve yarım saat ara: 08:00-14:30.
    assert.deepEqual([l[0]!.S, l[0]!.C === l[1]!.S, l[1]!.C], [8, true, 14.5]);
  });
  describe('elle sıra (4824) ile birlikte', () => {
    // geç: emrin en erken başlangıcı (serbest bırakma).
    const kur = (emirler: readonly Emir[], sira: readonly string[], gec: Record<string, string> = {}) => {
      const st = durum(m, emirler, ['personel'], { sira: Object.fromEntries(sira.map((j, i) => [j, i])), siraKur: 1 });
      // Dondurma süresi tabandaki işleri yerinde tutardı; ölçülen sıradır.
      (st['w'] as Kayit)['dondurma'] = 0;
      for (const s of (st['D'] as { siparisler: (Kayit & { id: string })[] }).siparisler) if (gec[s.id]) s['serbest'] = gec[s.id];
      return st;
    };
    const kos = (kip: 'dagit' | 'sabit', st: Kayit) => {
      const taban = kip === 'sabit' ? m.schedule({ ...st, sira: {}, siraKur: 0 }, 'dagit', null) : null;
      const p = m.schedule(st, kip, taban);
      return { p, saat: Object.fromEntries(Object.values(p.ops).map((r) => [r.id.split('.')[0]!, [r.S, r.C]])), bekleme: m.evaluate(p, st, null).warn.filter((w) => w.t === 'sira').map((w) => w.txt) };
    };
    for (const kip of ['dagit', 'sabit'] as const) {
      test(`öne alınan iş öteki istasyondaki işten önce gelir, ikisi üst üste binmez (${kip})`, () => {
        const E: Emir[] = [['E1', ['kisi-5'], 60], ['E2', ['kisi-5-21'], 90]];
        assert.deepEqual(kos(kip, kur(E, ['E2'])).saat, { E2: [8, 9.5], E1: [9.5, 10.5] });
        assert.deepEqual(kos(kip, kur(E, ['E1'])).saat, { E1: [8, 9], E2: [9, 10.5] });
      });
      test(`geç hazır olan öndeki işin önüne yalnız sığan iş girer, öteki istasyondan da (${kip})`, () => {
        const E: Emir[] = [['E1', ['kisi-5'], 60], ['E2', ['kisi-5-21'], 120], ['E3', ['kisi-5-21'], 180], ['E4', ['kisi-5'], 120]];
        const { p, saat } = kos(kip, kur(E, ['E1', 'E2', 'E3', 'E4'], { E1: '2026-01-05 12:00' }));
        assert.deepEqual(kesisen(p, KISI5), []);
        assert.deepEqual(saat, { E1: [12, 13], E2: [8, 10], E3: [13, 16], E4: [10, 12] });
      });
      test(`kişi öteki istasyonda çalışırken tezgâh sırayı boş bekliyor sayılmaz (${kip})`, () => {
        const gec = { E1: '2026-01-05 12:00' };
        // E3 arkada hazır ve sığmıyor: kişi 08:00-12:00 arası öteki istasyonda ise beklemiyordur, işi yoksa 4 saat bekler.
        const dolu = kos(kip, kur([['E1', ['kisi-5'], 60], ['E2', ['kisi-5-21'], 240], ['E3', ['kisi-5'], 300]], ['E1', 'E2', 'E3'], gec));
        assert.deepEqual([dolu.saat['E2'], dolu.saat['E1'], dolu.bekleme.length], [[8, 12], [12, 13], 0]);
        const bos = kos(kip, kur([['E1', ['kisi-5'], 60], ['E3', ['kisi-5'], 300]], ['E1', 'E3'], gec));
        assert.equal(bos.bekleme.length, 1);
        assert.match(bos.bekleme[0]!, /4 sa boş bekliyor/);
      });
    }
  });
  test('T12: istasyonda başka yetkin kişi varsa iş ona gider; herkes doluysa bekler, yerleşmeyen iş olmaz', () => {
    const ikisi = ['kisi-5-21', 'kisi-6'];
    const locks = { 'E1.10': { m: 'kisi-5', S: 8 } };
    const p = m.schedule(durum(m, [['E1', ['kisi-5'], 240], ['E2', ikisi, 60], ['E3', ikisi, 60]], ['personel'], { locks }), 'yeni', null);
    assert.equal(p.fail.length, 0);
    assert.deepEqual(kesisen(p, KISI5), []);
    assert.deepEqual([p.ops['E2.10']!, p.ops['E3.10']!].map((r) => r.m), ['kisi-6', 'kisi-6']);
    assert.deepEqual([p.ops['E2.10']!.S, p.ops['E3.10']!.S].sort((a, b) => a - b), [8, 9]);
  });
  test('T8: kişinin üst üste duran elle kilitli işleri yerinde kalır, plan kurulur ve çakışma söylenir', () => {
    const E: Emir[] = [['E1', ['kisi-5'], 120], ['E2', ['kisi-5-21'], 120], ['E3', ['kisi-5'], 60]];
    const st = durum(m, E, ['personel'], { locks: { 'E1.10': { m: 'kisi-5', S: 10 }, 'E2.10': { m: 'kisi-5-21', S: 11 } } });
    const cx = m.compile(st), p = m.tutulamayaniOnar(m.schedule(st, 'yeni', null), st, cx, true);
    assert.deepEqual([p.fail.length, p.ops['E1.10']!.S, p.ops['E2.10']!.S], [0, 10, 11]);
    // Kilitlerin önündeki boşluğa sığan iş oraya girer, ikisiyle de kesişmez.
    assert.deepEqual([p.ops['E3.10']!.S, p.ops['E3.10']!.C], [8, 9]);
    const u = [...m.cakisanIsler(p, cx)];
    assert.deepEqual(u.map((x) => [x.t, x.id]), [['cakisma', 'E2.10']]);
    assert.match(u[0]!.txt, /ORN-Montaj tezgâhındaki E1\.10 .* iki iş üst üste geliyor/);
  });
  test('T8: kısıttan önce kurulan planda üst üste süren işler yerinde kalır; geçici kilitli iş arkaya geçer', () => {
    const E: Emir[] = [['E1', ['kisi-5'], 240], ['E2', ['kisi-5-21'], 120], ['E3', ['kisi-5-21'], 60]];
    const op = (id: string, tz: string, S: number, C: number) => ({ id, job: id.slice(0, 2), m: tz, S, C, Su: S, su: 0, run: C - S, lot1: C });
    const taban = { ops: { 'E1.10': op('E1.10', 'kisi-5', 8, 12), 'E2.10': op('E2.10', 'kisi-5-21', 8, 10), 'E3.10': op('E3.10', 'kisi-5-21', 11, 12) }, fail: [] };
    const st = durum(m, E, ['personel'], { now: 9, locks: { 'E3.10': { m: 'kisi-5-21', S: 11, gecici: 1 } } });
    const cx = m.compile(st), p = m.tutulamayaniOnar(m.lnsDecode(st, taban, [], cx, true), st, cx, true);
    assert.deepEqual([p.ops['E1.10']!.S, p.ops['E2.10']!.S, p.ops['E3.10']!.S], [8, 8, 12]);
    assert.deepEqual([...m.cakisanIsler(p, cx)].map((x) => x.id), ['E2.10']);
  });
  test('5332: süresi geçmiş işin arkasındakiler kişinin öteki istasyonundan da kaydırılır; başka kişinin ve öndeki işin yeri tutulur', () => {
    const emirler: Emir[] = [['E1', ['kisi-5'], 60], ['E2', ['kisi-5-21'], 60], ['E3', ['kisi-6'], 60], ['E4', ['kisi-5-21'], 60]];
    const is = (id: string, tz: string, S: number) => ({ id: `${id}.10`, job: id, m: tz, S, C: S + 1 }), l = [is('E4', 'kisi-5-21', 8), is('E1', 'kisi-5', 9), is('E2', 'kisi-5-21', 13), is('E3', 'kisi-6', 13)];
    const locks = Object.fromEntries(l.map((r) => [r.id, { m: r.m, S: r.S, gecici: 1, ...(r.id === 'E4.10' ? {} : { yerinde: 1 }) }]));
    const st = durum(m, emirler, ['personel'], { now: 12, locks });
    assert.deepEqual([...m.gecmisArkasi(st, m.compile(st), Object.fromEntries(l.map((r) => [r.id, r])))].sort(), ['E1.10', 'E2.10']);
    assert.deepEqual(Object.keys(st['locks'] as object).sort(), ['E3.10', 'E4.10']);
  });
  test('T19: aynı girdi iki kez aynı planı verir', () => {
    const E = Array.from({ length: 12 }, (_, n): Emir => [`E${String(n + 10)}`, n % 3 === 0 ? ['T1'] : [KISI5[n % 2]!], 25 + n]);
    const kos = () => Object.values(m.schedule(durum(m, E, ['personel']), 'dagit', null).ops).map((r) => [r.id, r.m, r.S, r.C]);
    assert.equal(kos().length, 12);
    assert.deepEqual(kos(), kos());
  });
});

describe('elle taşıma ve plana alma: kişi tek kaynaktır (4840)', () => {
  const is = (id: string, tz: string, S: number, d: number, sabit = false): [string, TasimaIsi] => [id, { id, job: id.split('.')[0]!, opNo: '10', m: tz, S, C: S + d, lot1: S + d, sabit, fas: false }];
  const tasi = (isler: [string, TasimaIsi][], S: number, tezgah = 'kisi-5-21') => {
    const m = new Map(isler), sure = (id: string) => m.get(id)!.C - m.get(id)!.S;
    const g: TasimaGirdisi = { isler: m, onculler: new Map(), simdi: 0, donuk: 0, ufuk: 1000, tasimaSaat: 0, yer: (id, _m, t) => ({ S: t, C: t + sure(id), lot1: t + sure(id) }), saatMetni: String, tezgahAdi: String };
    return tasimaItmesi(g, 'E1.10', tezgah, S);
  };
  test('T9: kişinin öteki istasyondaki işinin önüne bırakılan iş onu arkaya iter', () => {
    const r = tasi([is('E1.10', 'kisi-5-21', 20, 4), is('E2.10', 'kisi-5', 10, 4)], 9);
    assert.deepEqual(r.isler.map((x) => [x.isId, x.S, x.tur]), [['E1.10', 9, 'tasinan'], ['E2.10', 13, 'kayan']]);
  });
  test('T9: başlamış iş itilmez, taşınan iş onun arkasına oturur; başka kişinin aynı istasyondaki işi engel değildir', () => {
    const r = tasi([is('E1.10', 'kisi-5-21', 20, 4), is('E2.10', 'kisi-5', 10, 4, true)], 9);
    assert.deepEqual(r.isler.map((x) => [x.isId, x.S]), [['E1.10', 14]]);
    const baska = tasi([is('E1.10', 'kisi-5-21', 20, 4), is('E2.10', 'kisi-6-21', 10, 4)], 9);
    assert.deepEqual(baska.isler.map((x) => [x.isId, x.S]), [['E1.10', 9]]);
  });
  test('plana alma kişinin öteki istasyondaki işini dolu sayar', () => {
    const calisma = {
      surum: 2, dataVer: 1, down: [], ekMesai: [], locks: {}, gercek: {}, kapali: ['personel'], kisitSurum: 99, olaylar: [], w: { famK: 0.3, mat: 'uyari', dondurma: 0 },
      param: { tampon: false, tamponZ: 0, acilPay: 0 }, D: veri([['E1', ['kisi-5'], 120], ['E2', ['kisi-5-21'], 120]]),
      plan: { dataVer: 1, ops: { 'E1.10': { job: 'E1', m: 'kisi-5', S: 8, C: 10, lot1: 10, act: 0, done: 0, fas: 0 } } },
    };
    const r = planaAlmaHesabi(calisma, 8, { emirId: 'E2', tezgah: 'kisi-5-21', baslangic: 8 });
    assert.deepEqual(r.isler.map((x) => [x.tezgah, x.S, x.C]), [['kisi-5-21', 10, 12]]);
  });
});

describe('canlıya yazımın başlangıç anı (4840)', () => {
  const BAS = '2026-01-05', an = (saat: string) => Date.parse(`2026-01-05T${saat}+03:00`);
  test('plan yeniyse kendi başlangıcından, eskiyse şimdinin çeyreğinden yazılır', () => {
    const y = (simdi: string, ...S: number[]) => new Date(yazimAni(an(simdi), BAS, S.map((x) => ({ S: x })))).toISOString();
    const s = (x: string) => new Date(an(x)).toISOString();
    assert.equal(y('10:01', 10, 12), s('10:00'));
    assert.equal(y('10:16', 10, 12), s('10:00'), 'bir önceki çeyrekte kurulan plan');
    assert.equal(y('10:31', 10, 12), s('10:30'), 'daha eski başlangıç şimdiye çekilir');
    assert.equal(y('10:31'), s('10:30'));
  });
});

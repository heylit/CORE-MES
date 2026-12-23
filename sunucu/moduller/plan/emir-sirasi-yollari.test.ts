import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import vm from 'node:vm';
import { degerlendirmeSonucu, type DegerlendirmeIstegi } from '#paylasilan/sozlesme/planlama.ts';
import { degerlendirmeYap } from './degerlendirme.ts';
import { planGirdisi } from './plan-girdisi.ts';
import { motorKodu, motorYukle } from './plan-motoru.ts';

// 4824 (kullanıcı kartı 23.12, a "Sığıyorsa araya girsin"): elle verilen emir sırası üç yolda (Sıranın etkisi, Baştan kur, Planı kur) aynı
// planı verir. Sırada önde olan iş hazır değilken arkadaki iş yalnız onu geciktirmeden sığıyorsa araya girer, yoksa makine bekler.
// Şimdi pazartesi 19.10 08:00 (tesis), vardiya 08:00-20:00, hafta içi, hazırlık süresi 0. Veriler uydurmadır.

const tezgah = (id: string, grup: string): Record<string, unknown> => ({ id, ad: id, grup, ucret: 750, verim: 1, vardiyalar: ['3'], opOran: 0 });
// Ürün kodu: adımlar "istasyon:dakika". 10 torna, 20 freze, 30 ilgisiz makine.
const adimlar = (p: string) => p.split(' ').map((x, i) => { const [st, dk] = x.split(':'); return { id: `${p}-o${String(i)}`, seq: (i + 1) * 10, opNo: (i + 1) * 10, opId: '13', stationId: st, setup: 0, cycle: Number(dk), alts: [], altTimes: {}, ins: [] }; });
const ISTASYON = [['10', '100', 'T1'], ['20', '200', 'F1'], ['30', '300', 'M3']] as const;
type Emirler = Record<string, string>;
const F = '20:240 10:60';
const kayit = (e: Emirler) => ({
  version: 7, savedAt: 9,
  items: [...new Set(Object.values(e))].map((u) => ({ id: u, code: `MM-${u}`, name: `Ornek ${u}`, type: 'mamul' })),
  opdefs: [{ id: '13', name: 'Isleme' }],
  machines: ISTASYON.map(([st, id, code]) => ({ id, code, name: code, stationId: st, plan: tezgah(id, st) })),
  routes: Object.fromEntries([...new Set(Object.values(e))].map((u) => [u, { base: null, steps: adimlar(u) }])),
  orders: Object.entries(e).map(([id, u], i) => ({ id, no: `ORN-${id}`, itemId: u, qty: 1, start: '2026-10-19', due: id === 'ACIL' ? '2026-10-19' : `2026-10-${String(20 + i)}`, priority: 2, status: 'serbest' })),
});
const KAYNAK = {
  durum: {
    wcs: [{ id: '1', code: 'IM-1', name: 'Talasli', week: null, aktif: true }],
    stations: ISTASYON.map(([id, , code]) => ({ id, code, name: code, wcId: '1', eff: 100, opPer: 1, count: 1, aktif: true })),
    machines: ISTASYON.map(([st, id, code]) => ({ id, code, name: code, stationId: st, status: 'aktif', aktif: true })),
    people: [],
    cal: { shifts: [{ id: '3', name: 'Gunduz', start: '08:00', end: '20:00', breaks: [] }], holidays: [] },
  },
  ek: { takvim: { hafta: { 1: { 1: ['3'], 2: ['3'], 3: ['3'], 4: ['3'], 5: ['3'] } }, kisiVardiyasi: {} }, makineNotu: null, kisiGorevi: null },
};
const AN = Date.parse('2026-10-19T05:00:00Z');
type Is = { job: string; m: string; S: number; C: number };
type Uyari = { t: string; j?: string; id?: string; txt: string };
interface Sonuc { ops: Record<string, Is>; warn: Uyari[]; fail: string[] }
type Calisma = Record<string, unknown>;

function planli(e: Emirler, w: Calisma = {}, ek: Calisma = {}): Calisma {
  const k = kayit(e);
  let S: Calisma = {
    surum: 2, D: { meta: { ad: 'Ornek', baslangic: '2026-10-19' }, vardiyalar: [], calismaGunleri: {}, tatiller: [], urunler: [], malzemeler: [], tezgahlar: [], personel: [], siparisler: [], ayarlar: {} },
    rrSavedAt: 5, dataVer: 1, down: [], ekMesai: [], locks: {}, gercek: {}, w: { famK: 0.3, mat: 'sert', dondurma: 0, sure: 1 },
    param: { tampon: false, tamponZ: 0, acilPay: 0 }, kapali: [], olaylar: [], plan: null,
  };
  let g = planGirdisi({ calisma: S, kayit: k, kaynak: KAYNAK, bugun: '2026-10-19' });
  for (let i = 0; i < 4 && g && g.S['dataVer'] !== S['dataVer']; i++) { S = g.S; g = planGirdisi({ calisma: S, kayit: k, kaynak: KAYNAK, bugun: '2026-10-19' }); }
  assert.ok(g);
  const p = motorYukle().schedule(g.st, 'dagit', null);
  return { ...S, ...ek, w: { ...(S['w'] as object), ...w }, plan: { ops: p.ops, fail: [], J: {}, dataVer: S['dataVer'] } };
}
async function hesap(c: Calisma, e: Emirler, istek: DegerlendirmeIstegi, an: number): Promise<Sonuc> {
  const r = await degerlendirmeYap({ calisma: c, kayit: kayit(e), kaynak: KAYNAK, bugun: '2026-10-19', istek }, an);
  assert.ok(r && !('hata' in r), JSON.stringify(r));
  const s = degerlendirmeSonucu.parse(r.sonuc);
  if (s.tur !== 'plan-uygula' && s.tur !== 'plan-kur') return assert.fail(s.tur);
  return { ops: s.plan['ops'] as Record<string, Is>, warn: (s.plan['warn'] ?? []) as Uyari[], fail: (s.plan['fail'] ?? []) as string[] };
}
const YOLLAR = ['Sıranın etkisi', 'Baştan kur', 'Planı kur'] as const;
type Yol = (typeof YOLLAR)[number];
// Komutun yazdığı bekleyen satır (taslak-kurallar): etkilenen emirler ya da '*', kilitsiz.
const kos = (yol: Yol, c: Calisma, e: Emirler, an = AN): Promise<Sonuc> => {
  const isler = yol === 'Baştan kur' ? ['*'] : Object.keys(e);
  const b = { ...c, bekleyen: [{ id: 'ORN-k', ne: 'Plan sırası değişti', ayrinti: '', kim: '', t: 1, isler, geri: [], kilitsiz: true }] };
  return hesap(b, e, yol === 'Planı kur' ? { tur: 'plan-kur' } : { tur: 'plan-uygula', isler }, an);
};
const yuvarla = (x: number) => Math.round(x * 100) / 100;
// Makinenin işleri: "O1 8-10"; saat ilk günün saatidir (ertesi gün 08:00 = 32).
const cizelge = (s: Sonuc, m = '100') => Object.values(s.ops).filter((r) => r.m === m).sort((a, b) => a.S - b.S).map((r) => `${r.job} ${String(yuvarla(r.S))}-${String(yuvarla(r.C))}`);
const siraUyarilari = (s: Sonuc) => s.warn.filter((w) => w.t === 'sira').map((w) => w.txt).sort();

const SIRASIZ: Emirler = { O1: '10:300 30:60', O2: '20:90 10:120', O3: '10:120', O4: '20:480 10:60', O5: '30:240 20:150 10:45', O6: '10:660 20:30' };
const SIRASIZ_KILIT = { locks: { 'O3.10': { m: '100', S: 34 } } };
const SIRASIZ_PLAN: Record<Yol, Record<string, string[]>> = {
  'Sıranın etkisi': { 100: ['O1 8-13', 'O2 13-15', 'O4 17.5-18.5', 'O5 32-32.75', 'O3 34-36', 'O6 36-59'], 200: ['O2 8-9.5', 'O4 9.5-17.5', 'O5 17.5-20', 'O6 59-59.5'], 300: ['O5 8-12', 'O1 13-14'] },
  'Baştan kur': { 100: ['O1 8-13', 'O4 17.5-18.5', 'O2 18.5-32.5', 'O5 32.5-33.25', 'O3 34-36', 'O6 36-59'], 200: ['O2 8-9.5', 'O4 9.5-17.5', 'O5 17.5-20', 'O6 59-59.5'], 300: ['O5 8-12', 'O1 13-14'] },
  'Planı kur': { 100: ['O1 8-13', 'O4 17.5-18.5', 'O2 18.5-32.5', 'O5 32.5-33.25', 'O3 34-36', 'O6 36-59'], 200: ['O2 8-9.5', 'O4 9.5-17.5', 'O5 17.5-20', 'O6 59-59.5'], 300: ['O5 8-12', 'O1 13-14'] },
};

describe('4824: emir sırası üç yolda aynı planı verir', () => {
  const ORNEKLER: { ad: string; e: Emirler; beklenen: string[] }[] = [
    { ad: 'T1 kısa işler boşluğa girer', e: { O1: '10:120', O2: '10:120', F }, beklenen: ['O1 8-10', 'O2 10-12', 'F 12-13'] },
    { ad: 'T2 sığmayan iş arkaya kalır, sığan araya girer', e: { O1: '10:300', O2: '10:120', F }, beklenen: ['O2 8-10', 'F 12-13', 'O1 13-18'] },
    { ad: 'T3 sığan iş yoksa makine bekler', e: { O1: '10:300', F }, beklenen: ['F 12-13', 'O1 13-18'] },
    { ad: 'T4 tam sığan iş girer', e: { O1: '10:240', O2: '10:120', F }, beklenen: ['O1 8-12', 'F 12-13', 'O2 13-15'] },
  ];
  for (const o of ORNEKLER) for (const yol of YOLLAR) {
    test(`${o.ad} (${yol})`, async () => {
      // Listede yalnız F, ayrıca bütün emirler: sırasız emir de sıradakini geciktirmez.
      for (const sira of [['F'], ['F', ...Object.keys(o.e).filter((x) => x !== 'F')]]) {
        assert.deepEqual(cizelge(await kos(yol, planli(o.e, { sira }), o.e)), o.beklenen, sira.join());
      }
    });
  }

  test('T5: ilgisiz makinedeki iş (yarım saat, 8 saat) tornanın saatlerini değiştirmez', async () => {
    for (const o of ORNEKLER) for (const z of ['30:30', '30:480']) for (const yol of YOLLAR) {
      const e = { ...o.e, Z: z };
      assert.deepEqual(cizelge(await kos(yol, planli(e, { sira: ['F'] }), e)), o.beklenen, `${o.ad} ${z} ${yol}`);
    }
  });

  test('T7: sırada art arda geç hazır iki iş: araya giren iş ikisini de geciktirmez', async () => {
    const e = { O1: '10:120', O2: '10:300', G: '30:360 10:60', F };
    for (const yol of YOLLAR) assert.deepEqual(cizelge(await kos(yol, planli(e, { sira: ['F', 'G'] }), e)), ['O1 8-10', 'F 12-13', 'G 14-15', 'O2 15-20'], yol);
  });

  test('T8: öndeki iş günler sonra hazırsa ve arkadaki sığmıyorsa makine sınırsız bekler; bekleme çalışma saatiyle yazılır', async () => {
    // F: 48 saat freze (dört vardiya, cuma 08:00'de tornaya hazır). O1 60 saat: dört günlük boşluğa sığmaz.
    const e = { O1: '10:3600', F: '20:2880 10:60' };
    for (const yol of YOLLAR) {
      const s = await kos(yol, planli(e, { sira: ['F'] }), e);
      assert.ok(s.ops['F.20']!.S >= 3 * 24 + 20 - 1e-6 && s.ops['O1.10']!.S >= s.ops['F.20']!.C - 1e-6, yol);
      assert.equal(siraUyarilari(s).length, 1, JSON.stringify(s.warn));
      assert.match(siraUyarilari(s)[0]!, /F\.20 işini 48 sa boş bekliyor; öncülü F\.10 /, yol);
    }
  });

  // T11: elle sıra yokken plan bu kuraldan önceki motorla aynıdır. Beklenen değerler 4824'ten önceki motorun çıktısıdır;
  // Baştan kur 4950'den beri sırayı da arar ve Planı kur ile aynı planı verir.
  test('T11: elle sıra yokken üç yolun planı değişmez', async () => {
    for (const yol of YOLLAR) {
      const s = await kos(yol, planli(SIRASIZ, {}, SIRASIZ_KILIT), SIRASIZ);
      assert.deepEqual(Object.fromEntries(Object.keys(SIRASIZ_PLAN[yol]).map((m) => [m, cizelge(s, m)])), SIRASIZ_PLAN[yol], yol);
      assert.deepEqual(siraUyarilari(s), [], yol);
    }
  });

  test('T12: sıra geri alınınca, boş listede ve listede çalışmada olmayan emir varken plan sırasız planla aynıdır', async () => {
    const e = { O1: '10:120', O2: '10:120', F };
    for (const yol of YOLLAR) {
      const sirasiz = await kos(yol, planli(e), e);
      for (const sira of [[], ['YOK']]) assert.deepEqual((await kos(yol, planli(e, { sira }), e)).ops, sirasiz.ops, yol);
    }
  });

  test('T13: elle kilitli iş oynamaz, araya giren iş üstüne binmez', async () => {
    // O3 tornada 10-11 kilitli: F'ten önceki boşluk 08-10 ve 11-12'dir; O2 (2 saat) ilkine girer, O1 (3 saat) hiçbirine girmez.
    const e = { O1: '10:180', O2: '10:120', O3: '10:60', F };
    for (const yol of YOLLAR) {
      const s = await kos(yol, planli(e, { sira: ['F'] }, { locks: { 'O3.10': { m: '100', S: 10 } } }), e);
      assert.deepEqual(cizelge(s), ['O2 8-10', 'O3 10-11', 'F 12-13', 'O1 13-16'], yol);
    }
  });

  test('T14: sırası bozulan emir başına tek uyarı, üç yolda aynı metin; listede olmayan emir uyarı almaz', async () => {
    const e = { O1: '10:300', O2: '10:120', F };
    const metin: string[][] = [];
    for (const yol of YOLLAR) metin.push(siraUyarilari(await kos(yol, planli(e, { sira: ['F', 'O1'] }), e)));
    assert.deepEqual(metin[0], metin[1]); assert.deepEqual(metin[0], metin[2]);
    assert.equal(metin[0]!.length, 3, JSON.stringify(metin[0]));
    assert.match(metin[0]![0]!, /^F: elle verilen sırada tutulamadı; öncülü F\.10 .* bitiyor$/);
    assert.equal(metin[0]![1], 'O1: elle verilen sırada tutulamadı; F.20 işinden önceki boşluğa sığmıyor, O2.10 sığdı');
    assert.match(metin[0]![2]!, /F\.20 işini 2 sa boş bekliyor; öncülü F\.10 .* bitiyor$/);
    // Emrin aynı makinede iki işi de geride kalırsa yine tek satır.
    const iki = { O1: '10:120', F: '20:240 10:60 10:60' };
    for (const yol of YOLLAR) assert.equal(siraUyarilari(await kos(yol, planli(iki, { sira: ['F'] }), iki)).filter((x) => x.startsWith('F:')).length, 1, yol);
  });

  test('T15: arama, sırayı bozmak gecikmeyi düşürse de sırayı bozmaz; "Planı iyileştir" de', async () => {
    // ACIL (10 saat, termini bugün) F'ten önce başlasa bugün biterdi; sırada F önde olduğu için ertesi güne sarkar.
    const e = { ACIL: '10:600', O2: '10:120', F };
    const beklenen = ['O2 8-10', 'F 12-13', 'ACIL 13-35'], w = { sira: ['F'], sure: 6 };
    assert.equal(cizelge(await kos('Planı kur', planli(e, { sure: 6 }), e))[0], 'ACIL 8-18', 'sırasız planda önce acil iş');
    for (const yol of YOLLAR) assert.deepEqual(cizelge(await kos(yol, planli(e, w), e)), beklenen, yol);
    const c = planli(e, w), sirali = await kos('Baştan kur', c, e);
    const r = await degerlendirmeYap({ calisma: { ...c, plan: { ...(c['plan'] as object), ops: sirali.ops } }, kayit: kayit(e), kaynak: KAYNAK, bugun: '2026-10-19', istek: { tur: 'plan-iyilestir' } }, AN);
    assert.ok(r && !('hata' in r), JSON.stringify(r));
    const s = degerlendirmeSonucu.parse(r.sonuc);
    if (s.tur !== 'plan-iyilestir') return assert.fail(s.tur);
    assert.equal(s.plan, null, 'sırayı bozmadan daha iyisi yok');
  });

  test('T18: bekleme uyarısı yalnız arkada hazır iş varken ve çalışma saatiyle çıkar', async () => {
    // Torna F'i 08-11 bekler (O1 4 saat sığmaz). İlgisiz makinede sıradaki G hemen başlar: bekleme yok.
    const e = { O1: '10:240', G: '30:60', F: '20:180 10:60' };
    for (const yol of YOLLAR) {
      const l = siraUyarilari(await kos(yol, planli(e, { sira: ['F', 'G'] }), e));
      assert.equal(l.length, 1, JSON.stringify(l));
      assert.match(l[0]!, /F\.20 işini 3 sa boş bekliyor; öncülü F\.10 /);
    }
    // Arkada iş yoksa makine sıra yüzünden beklemiyordur.
    const tek = { F };
    for (const yol of YOLLAR) assert.deepEqual(siraUyarilari(await kos(yol, planli(tek, { sira: ['F'] }), tek)), [], yol);
    // Boşluk vardiya dışındaysa bekleme sayılmaz: F tornaya vardiya sonunda (20:00) hazır, tornada O1 20:00'ye dek çalışır.
    const gece = { O1: '10:720', O2: '10:300', F: '20:720 10:60' };
    for (const yol of YOLLAR) {
      const s = await kos(yol, planli(gece, { sira: ['F'] }), gece);
      assert.deepEqual(cizelge(s)[0], 'O1 8-20', yol);
      assert.equal(s.warn.filter((w) => w.t === 'sira' && w.txt.includes('boş bekliyor')).length, 0, JSON.stringify(s.warn));
    }
  });
});

// Motorun kendi girdisiyle: ürün ailesi, aparat, malzeme günü, iki makineli aday gibi atölye kaydından gelmeyen ya da dolaylı gelen hâller.
type Kayit = Record<string, unknown>;
interface Plan { ops: Record<string, Is & { su: number; Su: number }>; fail: string[]; failNeden: Record<string, { kod: string }> }
interface Ic { W0: Kayit; stHazirla: (st: unknown) => Kayit; schedule: (st: unknown, kip: string, taban: unknown, o?: Kayit) => Plan; evaluate: (p: Plan, st: Kayit, ref: null) => { warn: Uyari[] } }
function motor(): Ic {
  const b = vm.createContext({}); b['self'] = b;
  vm.runInContext(motorKodu(), b);
  return vm.runInContext('({ W0, stHazirla, schedule, evaluate })', b) as Ic;
}
const GUN = ['pzt', 'sal', 'car', 'per', 'cum', 'cmt', 'paz'];
const op = (k: string, m: string | string[], dk: number, ek: Kayit = {}, ayar = 0) => ({ k, ad: `OP ${k}`, tezgahlar: [m].flat().map((id) => ({ id, cevrim: dk, ayar })), ...ek });
function durum(m: Ic, urunler: Record<string, unknown[]>, sira: string[], ekD: Kayit = {}, ek: Kayit = {}, sip: Record<string, Kayit> = {}) {
  return m.stHazirla({
    D: {
      meta: { baslangic: '2026-01-05' }, ayarlar: {}, vardiyalar: [{ id: 'V1', bas: '08:00', bit: '20:00' }], calismaGunleri: Object.fromEntries(GUN.map((g, i) => [g, i < 5 ? ['V1'] : []])),
      tezgahlar: ['T', 'T2', 'FR'].map((id) => ({ id, grup: id, opOran: 0 })), personel: [{ id: 'P1', vardiya: 'V1', gruplar: ['T'], ayar: true }, { id: 'P2', vardiya: 'V1', gruplar: ['T'], ayar: true }],
      malzemeler: [], urunler: Object.entries(urunler).map(([id, rota]) => ({ id, rota })),
      siparisler: Object.keys(urunler).map((id, i) => ({ id, urun: id, adet: 1, termin: `2026-01-${String(12 + i)} 16:00`, ...sip[id] })), ...ekD,
    },
    now: 8, down: [], ekMesai: [], eksik: [], locks: {}, pref: {}, boost: {}, gercek: {}, sapma: {}, saGecik: {}, ogren: {}, siraKur: 1,
    sira: Object.fromEntries(sira.map((id, i) => [id, i])), ...ek, w: { ...m.W0, tampon: false, mat: 'sert', dondurma: 0 },
  });
}
const hat = (p: Plan, m = 'T') => Object.values(p.ops).filter((r) => r.m === m).sort((a, b) => a.S - b.S).map((r) => `${r.job} ${String(yuvarla(r.S))}-${String(yuvarla(r.C))}`);
// İki çözüm kipi: baştan dağıtım ve kayıtlı planı (sırasız dağıtımın planı) sırayla yeniden dizen kip.
function ikiKip(m: Ic, ...a: Parameters<typeof durum> extends [Ic, ...infer R] ? R : never): Plan[] {
  const [u, sira, ekD, ek, sip] = a;
  const taban = m.schedule(durum(m, u, [], ekD, ek, sip), 'dagit', null);
  return [m.schedule(durum(m, u, sira, ekD, ek, sip), 'dagit', null), m.schedule(durum(m, u, sira, ekD, ek, sip), 'sabit', taban, { liste: true })];
}
const FM = [op('10', 'FR', 240), op('20', 'T', 60, { bag: [['10', 'b']] })];

describe('4824: sığma yalnız süre değildir', () => {
  test('T6 (i): kendi hazırlığı eklenince sığmayan iş araya girmez', () => {
    for (const p of ikiKip(motor(), { O1: [op('10', 'T', 210, {}, 60)], F: FM }, ['F'])) assert.deepEqual(hat(p), ['F 12-13', 'O1 13-17.5']);
  });

  test('T6 (ii): ürün ailesi değişince öndekinin hazırlığı uzuyorsa araya girmez; aynı aileden iş girer', () => {
    // A ve F aynı aileden: F hazırlığını A'dan sonra kısa yapar. B başka aileden, araya girse F'in hazırlığı uzardı.
    const u = (aile: string) => ({
      A: [op('10', 'T', 60, { aile: 'X' }, 60)], B: [op('10', 'T', 30, { aile }, 10)],
      F: [op('10', 'FR', 240), op('20', 'T', 60, { aile: 'X', bag: [['10', 'b']] }, 60)],
    });
    for (const p of ikiKip(motor(), u('Y'), ['A', 'F'])) {
      assert.deepEqual(Object.values(p.ops).filter((r) => r.m === 'T').sort((a, b) => a.S - b.S).map((r) => r.job), ['A', 'F', 'B']);
      assert.ok(p.ops['F.20']!.su < 0.99, 'F kısa hazırlıkla');
    }
    for (const p of ikiKip(motor(), u('X'), ['A', 'F'])) assert.deepEqual(Object.values(p.ops).filter((r) => r.m === 'T').sort((a, b) => a.S - b.S).map((r) => r.job), ['A', 'B', 'F']);
  });

  test('T6 (iii): öndekinin aparatını tutan iş başka makinede de onu geciktirmez', () => {
    // F 12:00'de aparatla başlar; O1 aynı aparatla T2'de 5 saat sürer: 08-13 girse F'in aparatını tutardı.
    const u = { O1: [op('10', 'T2', 300, { aparat: 'AP' })], F: [op('10', 'FR', 240), op('20', 'T', 60, { bag: [['10', 'b']], aparat: 'AP' })] };
    for (const p of ikiKip(motor(), u, ['F'], { aparatlar: [{ id: 'AP', adet: 1 }] })) {
      assert.deepEqual(hat(p), ['F 12-13']);
      assert.ok(p.ops['O1.10']!.S >= 13 - 1e-6, JSON.stringify(hat(p, 'T2')));
    }
  });

  test('T6 (iv): ortak kişi: O1 başka makineye sığsa da öndekinin kişisini tutup onu geciktirmez', () => {
    const tz = ['T', 'T2', 'FR'].map((id) => ({ id, grup: id === 'FR' ? 'FR' : 'G', opOran: id === 'FR' ? 0 : 1 }));
    const u = { O1: [op('10', 'T2', 300)], F: FM };
    for (const p of ikiKip(motor(), u, ['F'], { tezgahlar: tz, personel: [{ id: 'P1', vardiya: 'V1', gruplar: ['G'], ayar: true }] })) {
      assert.deepEqual(hat(p), ['F 12-13']);
      assert.ok(p.ops['O1.10']!.S >= 13 - 1e-6, JSON.stringify(hat(p, 'T2')));
    }
  });

  test('T9, T19: malzeme günü bilinmeyen iş öne alınınca makine beklemez; gün belli olunca kurala döner', () => {
    const m = motor();
    const u = { O1: [op('10', 'T', 300)], O2: [op('10', 'T', 120)], F: [op('10', 'T', 60)] };
    const mal = (stok: number, sa: Kayit[]) => ({ malzemeler: [{ kod: 'H', stok, birim: 'kg', satinAlma: sa }] });
    const sip = { F: { malzeme: [{ kod: 'H', miktar: 1 }] } };
    const sira = ['F', 'O2', 'O1'];
    for (const p of ikiKip(m, u, sira, mal(0, []), {}, sip)) {
      assert.deepEqual(hat(p), ['O2 8-10', 'O1 10-15']);
      assert.deepEqual([[...p.fail], p.failNeden['F.10']!.kod], [['F.10'], 'zaman']);
    }
    for (const p of ikiKip(m, u, sira, mal(5, []), {}, sip)) assert.deepEqual(hat(p), ['F 8-9', 'O2 9-11', 'O1 11-16']);
  });

  test('T14: serbest bırakma nedeni kendi adıyla yazılır', () => {
    const m = motor();
    const u = { O1: [op('10', 'T', 60)], F: [op('10', 'T', 60)] };
    const st = durum(m, u, ['F'], {}, {}, { F: { serbest: '2026-01-05 12:00' } });
    const w = m.evaluate(m.schedule(st, 'dagit', null), st, null).warn.filter((x) => x.t === 'sira');
    assert.equal(w.length, 1, JSON.stringify(w));
    assert.match(w[0]!.txt, /^F: elle verilen sırada tutulamadı; emir .* öncesi başlayamıyor \(serbest bırakma ya da geri planlama\)$/);
  });

  test('T14: malzemesi geç gelen sıradaki iş nedenini malzeme tarihiyle yazar', () => {
    const m = motor(), u = { O1: [op('10', 'T', 60)], F: [op('10', 'T', 60)] };
    const st = durum(m, u, ['F'], { malzemeler: [{ kod: 'H', stok: 0, birim: 'kg' }], satinalma: [{ kod: 'H', miktar: 5, gelis: '2026-01-06 08:00' }] }, {}, { F: { malzeme: [{ kod: 'H', miktar: 1 }] } });
    const w = m.evaluate(m.schedule(st, 'dagit', null), st, null).warn.filter((x) => x.t === 'sira');
    assert.equal(w.length, 1, JSON.stringify(w));
    assert.match(w[0]!.txt, /^F: elle verilen sırada tutulamadı; malzemesi .* geliyor$/);
  });

  test('T17: kayıtlı planı yeniden dizen yolda sıradaki iş plandaki makinesinde kalır', () => {
    // F kayıtlı planda yavaş makine T2'de; T onu daha erken bitirirdi. Yeniden dizme makineyi değiştirmez, yalnız sırayı öne alır.
    const iki = [{ id: 'T', cevrim: 60, ayar: 0 }, { id: 'T2', cevrim: 480, ayar: 0 }];
    const m = motor(), u = { O1: [op('10', 'T2', 120)], O2: [op('10', 'T', 60)], F: [op('10', 'T', 60, { tezgahlar: iki })] };
    const taban = m.schedule(durum(m, u, []), 'dagit', null);
    Object.assign(taban.ops['F.10']!, { m: 'T2', S: 10, C: 18 });
    const p = m.schedule(durum(m, u, ['F']), 'sabit', taban, { liste: true });
    assert.deepEqual([hat(p, 'T2'), hat(p)], [['F 8-16', 'O1 16-18'], ['O2 8-9']]);
  });

  test('T17: öncülün öncülü de (iki emir geriden) sırayı alır', () => {
    const u = { O1: [op('10', 'T', 300)], PP: [op('10', 'T', 120)], P: [op('10', 'T2', 60)], F: [op('10', 'FR', 60)] };
    for (const p of ikiKip(motor(), u, ['F'], {}, { ekOncul: [['F.10', 'P.10'], ['P.10', 'PP.10']] })) {
      assert.deepEqual([hat(p), hat(p, 'T2'), hat(p, 'FR')], [['PP 8-10', 'O1 10-15'], ['P 10-11'], ['F 11-12']]);
    }
  });

  test('T17: iki makineli aday: kural makine başınadır', () => {
    // F iki tornadan birine gider, öteki makine hiç beklemez.
    for (const p of ikiKip(motor(), { O1: [op('10', ['T', 'T2'], 300)], O2: [op('10', ['T', 'T2'], 300)], F: [op('10', 'FR', 240), op('20', ['T', 'T2'], 60, { bag: [['10', 'b']] })] }, ['F'])) {
      assert.equal(p.ops['F.20']!.S, 12); assert.equal(p.fail.length, 0);
      assert.ok(Math.min(p.ops['O1.10']!.S, p.ops['O2.10']!.S) === 8, 'makinelerden biri hemen başlar');
    }
  });

  test('T17: öne alınan emrin sırasız başka emirdeki öncülü onun sırasını alır; başka işler o öncülü bekletmez', () => {
    const u = { O1: [op('10', 'T', 300)], P: [op('10', 'T', 120)], F: [op('10', 'FR', 60)] };
    for (const p of ikiKip(motor(), u, ['F'], {}, { ekOncul: [['F.10', 'P.10']] })) {
      assert.deepEqual(hat(p), ['P 8-10', 'O1 10-15']);
      assert.deepEqual(hat(p, 'FR'), ['F 10-11']);
    }
  });

  test('V1: sırasız işler, sıradaki işin arkasında kayıtlı plandaki sırasında kalır; bugünkü gibi boşluk doldurmaz', () => {
    // O4 tornaya 12:00'de hazır, kayıtlı planda O5'ten önce. A öne alınınca 09-12 boşluğu A'dan doğmaz: O5 öne geçmez.
    const m = motor(), u = { A: [op('10', 'T', 60)], O4: FM, O5: [op('10', 'T', 120)] };
    const taban = m.schedule(durum(m, u, []), 'dagit', null);
    taban.ops['O4.20']!.S = 20; taban.ops['O5.10']!.S = 30; taban.ops['O5.10']!.C = 32;
    assert.deepEqual(hat(m.schedule(durum(m, u, ['A']), 'sabit', taban, { liste: true })), ['A 8-9', 'O4 12-13', 'O5 13-15']);
  });
});

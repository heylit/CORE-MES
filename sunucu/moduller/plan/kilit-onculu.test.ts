import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { degerlendirmeYap } from './degerlendirme.ts';
import type { MotorDurumu, MotorPlani } from './plan-motoru.ts';
import { motorYukle } from './plan-motoru.ts';
import { planGirdisi } from './plan-girdisi.ts';

type Is = { id: string; m: string; S: number; Su: number; C: number; lot1: number; run: number; fas: 0 | 1; pin?: unknown; kilit?: unknown };
type Yer = { m: string; S: number };
const OPERATOR = 3, PLAN_SAYISI = 36, DILIM = 0.25;

// 2284: öncül ilk partisiyle yetişirken son parçası kilitli ardıldan sonraya kalabilen plan.
const AKISLI_TOHUM = [...Array.from({ length: 24 }, (_, i) => 2000 + i), 2284];

// Tohumlu uydurma plan: üç operatör, üç istasyonda ikişer tezgâh, tek vardiya. Aynı tohum aynı planı verir; saat okunmaz.
const rastgele = (tohum: number) => () => {
  tohum = (tohum + 0x6d2b79f5) | 0;
  let t = Math.imul(tohum ^ (tohum >>> 15), 1 | tohum);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
};
function atolyeKur(tohum: number, locks: Record<string, Yer>, akisli = false) {
  const r = rastgele(tohum), tam = (a: number, b: number) => a + Math.floor(r() * (b - a + 1));
  const IST = ['10', '20', '30'], KISI = Array.from({ length: OPERATOR }, (_, i) => String(i + 1));
  const makineler = IST.flatMap((ist) => ['0', '1'].map((n) => ({ id: ist + n, code: `T-${ist}${n}`, name: 'Ornek', stationId: ist })));
  const emirler = Array.from({ length: 23 }, () => ({ qty: tam(4, 20), gun: tam(1, 28), oncelik: tam(1, 3), adimlar: Array.from({ length: tam(2, 4) }, () => ({ ist: IST[tam(0, 2)]!, setup: 30 * tam(0, 3), cycle: 10 * tam(1, 3) })) }));
  const kaynak = {
    durum: {
      wcs: [{ id: '1', code: 'IM-1', name: 'Ornek', week: null, aktif: true }],
      stations: IST.map((id) => ({ id, code: id, name: id, wcId: '1', eff: 100, opPer: 1, count: 1, aktif: true })),
      machines: makineler.map((x) => ({ ...x, status: 'aktif', aktif: true })),
      people: KISI.map((id) => ({ id, name: `ORN ${id}`, code: `K${id}`, wcId: '1', stationId: null, skills: IST, machines: [], active: true })),
      cal: { shifts: [{ id: '3', name: 'Ornek', start: '08:00', end: '16:00', breaks: [] }], holidays: [] },
    },
    ek: { takvim: { hafta: { 1: Object.fromEntries(['1', '2', '3', '4', '5'].map((g) => [g, ['3']])) }, kisiVardiyasi: Object.fromEntries(KISI.map((id) => [id, '3'])) }, makineNotu: null, kisiGorevi: null },
  };
  const kayit = {
    version: 7, savedAt: 9, opdefs: [{ id: '13', name: 'Ornek' }], items: emirler.map((_, i) => ({ id: String(1000 + i), code: `MM-${String(i)}`, name: 'Ornek', type: 'mamul' })),
    machines: makineler.map((x) => ({ ...x, plan: { id: x.id, ad: x.id, grup: x.stationId, ucret: null, verim: 1, vardiyalar: ['3'], opOran: 1 } })),
    routes: Object.fromEntries(emirler.map((e, i) => [String(1000 + i), {
      base: null, steps: e.adimlar.map((a, n) => ({ id: `${String(i)}-o${String(n)}`, seq: 10 * (n + 1), opNo: 10 * (n + 1), opId: '13', stationId: a.ist, setup: a.setup, cycle: a.cycle, alts: [], altTimes: {}, ins: [], ...(akisli && n > 0 && (i + n) % 2 === 0 ? { dep: 'ortulu', depQty: 2 } : {}) })),
    }])),
    orders: emirler.map((e, i) => ({ id: `O${String(i)}`, no: `E-${String(i)}`, itemId: String(1000 + i), qty: e.qty, start: '2026-10-19', due: `2026-11-${String(e.gun).padStart(2, '0')}`, priority: e.oncelik, status: 'serbest' })),
  };
  const calisma = {
    surum: 2, D: { meta: { ad: 'Ornek', baslangic: '2026-10-19' }, vardiyalar: [], calismaGunleri: {}, tatiller: [], urunler: [], malzemeler: [], tezgahlar: [], personel: [], siparisler: [], ayarlar: {} },
    rrSavedAt: 5, dataVer: 1, down: [], ekMesai: [], locks, gercek: {}, w: { famK: 0.3, mat: 'sert', dondurma: 0, sure: 0.001 }, param: { tampon: false, tamponZ: 0, acilPay: 0 }, kapali: [], olaylar: [], plan: null, kisitSurum: 2,
  };
  return { calisma, kayit, kaynak, bugun: '2026-10-19' };
}
function durumKur(tohum: number, locks: Record<string, Yer>, akisli = false): MotorDurumu {
  const g = planGirdisi(atolyeKur(tohum, locks, akisli));
  assert.ok(g);
  return Object.assign(g.st, { now: 9 });
}

describe('elle kilitli adımın öncülü canlıya alınırken yerinde tutulur (5299)', () => {
  const m = motorYukle();
  const isler = (p: MotorPlani) => p.ops as unknown as Record<string, Is>;
  type Derleme = { byId: Record<string, { pr: [string, string][] }> };
  const derleme = new WeakMap<MotorDurumu, Derleme>();
  const onculleri = (st: MotorDurumu, id: string) => {
    const cx = derleme.get(st) ?? (m.compile(st) as unknown as Derleme);
    derleme.set(st, cx);
    return cx.byId[id]!.pr;
  };
  const yetismeyen = (st: MotorDurumu, p: MotorPlani, locks: Record<string, Yer>) =>
    Object.keys(locks).filter((id) => onculleri(st, id).some(([q, t]) => isler(p)[q] !== undefined && (t === 'o' ? isler(p)[q]!.lot1 : isler(p)[q]!.C) > isler(p)[id]!.S + 1 / 3600));
  const gorulen = (p: MotorPlani): Record<string, Yer> => Object.fromEntries(Object.values(isler(p)).map((r) => [r.id, { m: r.m, S: r.S }]));
  // Canlı motora yalnız sırayı verir (emirler.js): tabandaki başlangıç gerçek saat değil, şimdiden sonraki sıra değeridir.
  const kuyruk = (st: MotorDurumu, p: MotorPlani) => ({
    ops: Object.fromEntries(Object.values(isler(p)).sort((a, b) => a.S - b.S || a.id.localeCompare(b.id)).map((r, i) => { const S = Number(st['now']) + 1 + i * 1e-6; return [r.id, { ...r, S, C: S + 1e-7 }]; })),
  }) as unknown as MotorPlani;
  const canlida = (st: MotorDurumu, p: MotorPlani, yer: Record<string, Yer> = gorulen(p), secenek: Record<string, unknown> = {}) => m.takvimliCoz({ ...st, gorulen: yer }, 'sabit', kuyruk(st, p), secenek);
  // Planlamacının planı: ilk dizmede sonraki adımlardan `kilit` tanesi bulunduğu yere ya da bir gün sonrasına kilitlenir ve plan yeniden kurulur.
  const planlar = Array.from({ length: PLAN_SAYISI }, (_, i) => {
    const tohum = 2000 + i, bos = isler(m.schedule(durumKur(tohum, {}), 'dagit', null)), r = rastgele(tohum + 7);
    const adaylar = Object.keys(bos).filter((id) => !id.endsWith('.10')).map((id) => [r(), id] as const).sort((a, b) => a[0] - b[0]).slice(0, i % 2 === 0 ? 3 : 8);
    const locks = Object.fromEntries(adaylar.map(([x, id]) => [id, { m: bos[id]!.m, S: bos[id]!.S + (x * 1000 % 1 < 0.5 ? 0 : 24) }]));
    const st = durumKur(tohum, locks), p = m.schedule(st, 'dagit', null);
    return { tohum, st, locks, p, yalin: m.schedule(st, 'sabit', kuyruk(st, p)) };
  });
  const bozulan = planlar.filter((x) => yetismeyen(x.st, x.yalin, x.locks).length > yetismeyen(x.st, x.p, x.locks).length);

  // Kilidi aşan öncüller, kilit başına değil öncül başına: yetişen bir öncülün yerine başkasının kaçması da görünür.
  const asanlar = (st: MotorDurumu, p: MotorPlani, locks: Record<string, Yer>) =>
    Object.keys(locks).flatMap((id) => onculleri(st, id).filter(([q, t]) => isler(p)[q] !== undefined && (t === 'o' ? isler(p)[q]!.lot1 : isler(p)[q]!.C) > isler(p)[id]!.S + 1 / 3600).map(([q]) => `${id} ${q}`));
  const oneGecen = (once: Record<string, Is>, sonra: Record<string, Is>, locks: Record<string, Yer>) => {
    const l = Object.values(once).filter((x) => locks[x.id] === undefined).sort((a, b) => a.S - b.S || a.id.localeCompare(b.id));
    return l.filter((x, i) => l.slice(0, i).some((y) => y.m === x.m && sonra[y.id] !== undefined && sonra[x.id] !== undefined && sonra[y.id]!.S > sonra[x.id]!.S + 1e-6)).map((x) => x.id);
  };
  const oynayan = (a: Record<string, Is>, b: Record<string, Is>) => Object.keys(a).filter((id) => b[id]?.m !== a[id]!.m || Math.abs(b[id].S - a[id]!.S) > 1 / 60);

  test('görülen planda kilide yetişen öncül canlıda da yetişir; kilit yerinden oynamaz, yerleşmeyen iş artmaz', () => {
    assert.ok(bozulan.length >= 5, `yalın dizmenin bozduğu plan: ${String(bozulan.length)}`);
    for (const { tohum, st, locks, p, yalin } of planlar) {
      const canli = canlida(st, p), once = yetismeyen(st, p, locks);
      assert.deepEqual(yetismeyen(st, canli, locks).filter((id) => !once.includes(id)), [], `tohum ${String(tohum)}`);
      for (const id of Object.keys(locks)) assert.deepEqual([isler(canli)[id]!.m, isler(canli)[id]!.S], [isler(yalin)[id]!.m, isler(yalin)[id]!.S], `tohum ${String(tohum)}, ${id}`);
      assert.ok((canli.fail ?? []).length <= (yalin.fail ?? []).length);
      const bugun = asanlar(st, yalin, locks);
      assert.deepEqual(asanlar(st, canli, locks).filter((x) => !bugun.includes(x)), [], `tohum ${String(tohum)}: bugün yetişen öncül kaçırmaz`);
      assert.deepEqual(oneGecen(isler(p), isler(canli), locks), [], `tohum ${String(tohum)}: tezgâhın kuyruk sırası`);
    }
  });

  test('tutulan iş başka işin tezgâhına ya da operatörüne binmez ve kilitli görünmez', () => {
    for (const { tohum, st, locks, p } of bozulan) {
      const canli = Object.values(isler(canlida(st, p))), serbest = canli.filter((r) => locks[r.id] === undefined);
      assert.deepEqual(serbest.filter((r) => r.pin || r.kilit).map((r) => r.id), [], `tohum ${String(tohum)}: kilitli görünen`);
      for (const r of serbest) {
        const tezgahta = serbest.filter((x) => x.m === r.m && x.id !== r.id && x.S <= r.S + 1e-6 && x.C > r.S + 1e-6);
        assert.deepEqual(tezgahta.map((x) => x.id), [], `tohum ${String(tohum)}: ${r.id} tezgâhında`);
        // Operatör işlemede sayılır (hazırlık ayarcınındır), kullanım çeyrek saatlik dilimle tutulur. Kilitli iş kısıta rağmen yerinde kalır.
        const an = r.Su + DILIM / 2, isleyen = canli.filter((x) => x.Su <= an && x.C > an);
        if (isleyen.every((x) => locks[x.id] === undefined)) assert.ok(isleyen.length <= OPERATOR, `tohum ${String(tohum)}: ${r.id} başlarken ${String(isleyen.length)} iş`);
      }
    }
  });

  test('Kokpit\'in kurduğu planda canlıya alınınca hiçbir iş yerinden oynamaz', async () => {
    for (const { tohum, st, locks } of bozulan.slice(0, 8)) {
      const s = await degerlendirmeYap({ ...atolyeKur(tohum, locks), istek: { tur: 'plan-kur' } }, Date.parse('2026-10-19T09:00:00+03:00'));
      assert.ok(s !== null && 'sonuc' in s);
      const c = s.sonuc as { tur: string; plan: MotorPlani };
      assert.equal(c.tur, 'plan-kur');
      const kokpit = isler(c.plan), canli = isler(canlida(st, c.plan));
      assert.deepEqual(Object.keys(kokpit).filter((id) => canli[id]?.m !== kokpit[id]!.m || Math.abs(canli[id]!.S - kokpit[id]!.S) > 1 / 60), [], `tohum ${String(tohum)}`);
    }
  });

  const bakilmaz = new Proxy<Record<string, Yer>>({}, { get: () => assert.fail('görülen yere bakıldı') });

  test('akışlı öncül kilitli ardılından önce de biter: canlıda ne ilk partisi ne bitişi yeni kaçar', () => {
    let akisliKilit = 0, sorunsuz = 0;
    for (const tohum of AKISLI_TOHUM) {
      const bos = isler(m.schedule(durumKur(tohum, {}, true), 'dagit', null)), r = rastgele(tohum + 7);
      const adaylar = Object.keys(bos).filter((id) => !id.endsWith('.10')).map((id) => [r(), id] as const).sort((a, b) => a[0] - b[0]).slice(0, 8);
      const locks = Object.fromEntries(adaylar.map(([x, id]) => [id, { m: bos[id]!.m, S: bos[id]!.S + (x * 1000 % 1 < 0.5 ? 0 : 24) }]));
      const st = durumKur(tohum, locks, true), p = m.schedule(st, 'dagit', null);
      const kacan = (plan: MotorPlani) => Object.keys(locks).flatMap((id) => onculleri(st, id)
        .filter(([q, t]) => t === 'o' && isler(plan)[q] !== undefined && isler(plan)[id] !== undefined && (isler(plan)[q]!.lot1 > isler(plan)[id]!.S + 1 / 60 || isler(plan)[q]!.C > isler(plan)[id]!.C + 1 / 60)).map(([q]) => `${id} ${q}`));
      akisliKilit += Object.keys(locks).filter((id) => onculleri(st, id).some(([, t]) => t === 'o')).length;
      const yalin = m.schedule(st, 'sabit', kuyruk(st, p)), bugun = kacan(yalin);
      // Yalnız ilk partisi yetişen öncül gecikmiş sayılmaz: başka kaçan da yoksa plan ikinci kez dizilmez.
      if (bugun.length === 0 && asanlar(st, yalin, locks).length === 0) { sorunsuz++; assert.deepEqual(isler(canlida(st, p, bakilmaz)), isler(yalin)); }
      assert.deepEqual(kacan(canlida(st, p)).filter((x) => !bugun.includes(x)), [], `tohum ${String(tohum)}`);
    }
    assert.ok(akisliKilit >= 20 && sorunsuz >= 1, `akışlı kilit: ${String(akisliKilit)}, sorunsuz plan: ${String(sorunsuz)}`);
  });

  // Sabit işin hazırlığı ayrı tutulmaz, bütün süresinde operatör sayılır: öncülün görülen yeri bu yüzden dolu olabilir, o plan bugünkü gibi kalır.
  test('sunucunun yerini sabitlediği iş de kilit gibidir: öncülü canlıda da yetişir', () => {
    let bozuldu = 0, duzeldi = 0;
    for (const { tohum, st, locks, p } of planlar) {
      const sabitYer = Object.fromEntries(Object.keys(locks).map((id) => { const r = isler(p)[id]!; return [id, { m: r.m, S: r.S, C: r.C, lot1: r.lot1 }]; }));
      const sabitli = { ...st, locks: {}, sabitYer } as MotorDurumu, once = asanlar(st, p, locks);
      const bugun = asanlar(st, m.schedule(sabitli, 'sabit', kuyruk(st, p)), locks), canli = asanlar(st, canlida(sabitli, p), locks);
      assert.deepEqual(canli.filter((x) => !bugun.includes(x)), [], `tohum ${String(tohum)}: bugün yetişen öncül kaçırmaz`);
      if (bugun.some((x) => !once.includes(x))) { bozuldu++; if (canli.every((x) => once.includes(x))) duzeldi++; }
    }
    assert.ok(duzeldi >= 5, `bozulan ${String(bozuldu)}, düzelen ${String(duzeldi)}`);
  });

  // Operatör çeyrek saatlik dilimle sayılır; tam dilim başındaki saat yuvarlanınca değişmez, o yüzden yerinde bırakılır.
  test('görülen saat yarım dakika erken yazılmışsa da (dakika yuvarlaması) öncül öndeki işin bitişine konur, plan değişmez', () => {
    for (const { tohum, st, p } of bozulan) {
      const dakikali = Object.fromEntries(Object.entries(gorulen(p)).map(([id, y]) => [id, { m: y.m, S: Math.abs(y.S / DILIM - Math.round(y.S / DILIM)) < 1e-6 ? y.S : y.S - 0.5 / 60 }]));
      assert.deepEqual(oynayan(isler(canlida(st, p)), isler(canlida(st, p, dakikali))), [], `tohum ${String(tohum)}`);
    }
  });

  test('kilitsiz planda görülen yerlere hiç bakılmaz; sonuç yalın dizmeyle aynıdır', () => {
    for (const tohum of [2000, 2001, 2002]) {
      const st = durumKur(tohum, {}), p = m.schedule(st, 'dagit', null);
      assert.deepEqual(isler(canlida(st, p, bakilmaz)), isler(m.schedule(st, 'sabit', kuyruk(st, p))));
    }
  });

  test('öncül görülen yerinde de kilide yetişmiyorsa ya da görülen saati geçmişte kaldıysa sonuç yalın dizmedir', () => {
    for (const { tohum, st, p, yalin } of bozulan) {
      const gec = Object.fromEntries(Object.entries(gorulen(p)).map(([id, y]) => [id, { ...y, S: y.S + 24 * 28 }]));
      assert.deepEqual(isler(canlida(st, p, gec)), isler(yalin), `tohum ${String(tohum)}: geç`);
      const gecmis = Object.fromEntries(Object.entries(gorulen(p)).map(([id, y]) => [id, { ...y, S: 8.5 }]));
      assert.deepEqual(isler(canlida(st, p, gecmis)), isler(yalin), `tohum ${String(tohum)}: geçmişte`);
    }
  });

  test('hesap süresi dolduysa ya da öncülün görülen saati gelmediyse bugünkü sonuç kalır', () => {
    for (const { tohum, st, locks, p, yalin } of bozulan) {
      assert.deepEqual(isler(canlida(st, p, gorulen(p), { buyumeSonu: 0 })), isler(yalin), `tohum ${String(tohum)}: süre`);
      const oncul = new Set(asanlar(st, yalin, locks).map((x) => x.split(' ')[1]!)), eksik = Object.fromEntries(Object.entries(gorulen(p)).filter(([id]) => !oncul.has(id)));
      assert.deepEqual(isler(canlida(st, p, eksik)), isler(yalin), `tohum ${String(tohum)}: saat yok`);
    }
  });

  test('bir kilidi düzeltmek, bugün yetişen başka bir öncülü kaçırıyorsa alınmaz', () => {
    for (const { tohum, st, locks, p, yalin } of planlar) {
      // Bugün yetişen öncüllerin görülen saati yok: itilirlerse yerlerine geri konamazlar.
      const bugun = asanlar(st, yalin, locks), yetisen = new Set(Object.keys(locks).flatMap((id) => onculleri(st, id).map(([q]) => q).filter((q) => !bugun.includes(`${id} ${q}`))));
      const canli = canlida(st, p, Object.fromEntries(Object.entries(gorulen(p)).filter(([id]) => !yetisen.has(id))));
      assert.deepEqual(asanlar(st, canli, locks).filter((x) => !bugun.includes(x)), [], `tohum ${String(tohum)}`);
    }
  });

  test('plan görüldükten sonra adetler değiştiyse bitiş bugünkü süreyle hesaplanır; iş öncülünden önce başlamaz', () => {
    let tutulan = 0;
    for (const { tohum, locks, p } of bozulan) {
      const r = rastgele(tohum + 11), st = durumKur(tohum, locks), D = st['D'] as Record<string, unknown> & { siparisler: { id: string; adet: number }[] };
      const adet = new Map(D.siparisler.map((x) => [String(x.id), x.adet]));
      D['opAdet'] = Object.fromEntries(Object.keys(isler(p)).filter(() => r() < 0.3).map((id) => [id, Math.max(1, Math.round(adet.get(id.split('.')[0]!)! * (r() < 0.5 ? 0.5 : 1.3)))]));
      const yalin = isler(m.schedule(st, 'sabit', kuyruk(st, p))), canli = isler(canlida(st, p));
      if (oynayan(yalin, canli).length > 0) tutulan += 1;
      for (const x of Object.values(canli)) {
        assert.ok(Math.abs(x.run - yalin[x.id]!.run) < 1e-9 && x.C >= x.S + x.run - 1e-6, `tohum ${String(tohum)}: ${x.id} süresi`);
        if (locks[x.id] !== undefined) continue;
        for (const [q, t] of onculleri(st, x.id)) assert.ok((t === 'o' ? canli[q]!.lot1 : canli[q]!.C) <= x.S + 1e-6, `tohum ${String(tohum)}: ${x.id}, öncülü ${q}`);
      }
      const bugun = oneGecen(isler(p), yalin, locks);
      assert.deepEqual(oneGecen(isler(p), canli, locks).filter((x) => !bugun.includes(x)), [], `tohum ${String(tohum)}: tezgâhın kuyruk sırası`);
    }
    assert.ok(tutulan >= 3, `yeri tutulan iş olan plan: ${String(tutulan)}`);
  });

  const tarihi = (gun: number) => new Date(Date.UTC(2026, 9, 19 + gun)).toISOString().slice(0, 10);

  test('plan görüldükten sonra malzemesi ya da bekleme bildirimi sonraya kalan öncül ondan önce başlamaz', () => {
    const planlilar = bozulan.flatMap(({ tohum, st, locks, p, yalin }) => asanlar(st, yalin, locks).filter((x) => !asanlar(st, p, locks).includes(x)).map((x) => ({ tohum, st, p, oncul: isler(p)[x.split(' ')[1]!]! })).filter((x) => locks[x.oncul.id] === undefined));
    assert.ok(planlilar.length >= 5, String(planlilar.length));
    for (const { tohum, st, p, oncul } of planlilar) {
      const beklenen = { ...st, adimBekle: { [oncul.id]: { kadar: oncul.S + 4 } } } as MotorDurumu;
      assert.ok(isler(canlida(beklenen, p))[oncul.id]!.S >= oncul.S + 4 - 1e-6, `tohum ${String(tohum)}: ${oncul.id}, bekleme`);
      const [emir, adim] = oncul.id.split('.') as [string, string], gelis = Math.floor(oncul.S / 24) + 1, D = st['D'] as { siparisler: { id: string }[] };
      const malzemeli = { ...st, D: { ...D, malzemeler: [{ kod: 'ORN-M', ad: 'Ornek', stok: 0 }], satinalma: [{ kod: 'ORN-M', miktar: 1e6, gelis: tarihi(gelis) }],
        siparisler: D.siparisler.map((x) => (String(x.id) === emir ? { ...x, malzeme: [{ kod: 'ORN-M', miktar: 1, adim }] } : x)) } } as MotorDurumu;
      assert.ok(isler(canlida(malzemeli, p))[oncul.id]!.S >= gelis * 24, `tohum ${String(tohum)}: ${oncul.id}, malzeme`);
    }
  });

  test('iki öncüllü kilitte yetişen öncül tutulur, yetişmeyen onu engellemez', () => {
    let denenen = 0;
    for (const { tohum, st, locks, p, yalin } of bozulan) {
      const [kilit, oncul] = asanlar(st, yalin, locks).find((x) => !asanlar(st, p, locks).includes(x))!.split(' ') as [string, string];
      const gec = Object.values(isler(p)).filter((x) => x.id.endsWith('.10') && locks[x.id] === undefined && x.S > isler(p)[kilit]!.C).sort((a, b) => b.S - a.S)[0];
      if (gec === undefined) continue;
      const cift = { ...st, ekOncul: [[kilit, gec.id]] } as MotorDurumu;
      if (!asanlar(cift, m.schedule(cift, 'sabit', kuyruk(cift, p)), locks).includes(`${kilit} ${oncul}`)) continue;
      denenen += 1;
      const kalan = asanlar(cift, canlida(cift, p), locks);
      assert.ok(kalan.includes(`${kilit} ${gec.id}`) && !kalan.includes(`${kilit} ${oncul}`), `tohum ${String(tohum)}: ${kalan.join(', ')}`);
    }
    assert.ok(denenen >= 3, String(denenen));
  });

  // Görülen yer artık tutmuyor: öncül yine de oraya konsaydı kilide yetişirdi, ama başka işin ya da kapalı tezgâhın üstüne binerdi.
  const tekOnculler = bozulan.flatMap(({ tohum, st, locks, p, yalin }) => {
    const once = yetismeyen(st, p, locks), id = yetismeyen(st, yalin, locks).find((x) => !once.includes(x))!;
    const q = onculleri(st, id).map(([x]) => x).find((x) => locks[x] === undefined && x.endsWith('.10') && isler(p)[x]!.C > isler(p)[x]!.Su + DILIM);
    return q === undefined ? [] : [{ tohum, st, locks, p, oncul: isler(p)[q]! }];
  });
  const kilitle = (st: MotorDurumu, locks: Record<string, Yer>, ek: Record<string, Yer>) => ({ ...st, locks: { ...locks, ...ek } }) as MotorDurumu;
  const ilkIsler = (p: MotorPlani, locks: Record<string, Yer>, id: string) => Object.values(isler(p)).filter((r) => r.id !== id && r.id.endsWith('.10') && locks[r.id] === undefined && r.C > r.Su + DILIM).sort((a, b) => a.id.localeCompare(b.id));

  test('görülen yerine sonradan başka iş kilitlenmişse öncül onun üstüne konmaz', () => {
    assert.ok(tekOnculler.length >= 4, String(tekOnculler.length));
    for (const { tohum, st, locks, p, oncul } of tekOnculler) {
      const baska = ilkIsler(p, locks, oncul.id).find((r) => r.m === oncul.m)!;
      const sonuc = isler(canlida(kilitle(st, locks, { [baska.id]: { m: oncul.m, S: oncul.S } }), p)), [a, b] = [sonuc[oncul.id]!, sonuc[baska.id]!];
      assert.equal(b.S, oncul.S);
      assert.ok(a.m !== b.m || a.C <= b.S + 1e-6 || a.S >= b.C - 1e-6, `tohum ${String(tohum)}: ${a.id} ${String(a.S)}-${String(a.C)}, kilitli ${String(b.S)}-${String(b.C)}`);
    }
  });

  test('görülen saatte operatörler kilitli işlerdeyse öncül o saate konmaz', () => {
    for (const { tohum, st, locks, p, oncul } of tekOnculler) {
      const ek: Record<string, Yer> = {}, dolu = new Set([oncul.m]);
      for (const r of ilkIsler(p, locks, oncul.id)) if (!dolu.has(r.m) && dolu.size <= OPERATOR) { dolu.add(r.m); ek[r.id] = { m: r.m, S: oncul.S }; }
      const sonuc = Object.values(isler(canlida(kilitle(st, locks, ek), p))), a = sonuc.find((r) => r.id === oncul.id)!;
      for (let an = a.Su + DILIM / 2; an < a.C; an += DILIM) assert.ok(sonuc.filter((x) => x.Su <= an && x.C > an).length <= OPERATOR, `tohum ${String(tohum)}: ${a.id} ${String(a.S)}, an ${String(an)}`);
    }
  });

  test('görülen saatte tezgâhı kapanmış ya da saati geçmiş öncül o anda başlamaz', () => {
    for (const { tohum, st, p, oncul } of tekOnculler) {
      const kapali = { ...st, down: [{ id: 'ornek', m: oncul.m, from: oncul.S, to: oncul.Su + DILIM, neden: 'ariza' }] } as unknown as MotorDurumu;
      const r = isler(canlida(kapali, p))[oncul.id]!;
      assert.ok(r.m !== oncul.m || r.S >= oncul.Su + DILIM - 1e-6 || r.S < oncul.S - 1e-6, `tohum ${String(tohum)}: kapalı tezgâhta ${String(r.S)}`);
      const simdi = oncul.S + DILIM;
      assert.ok(isler(canlida({ ...st, now: simdi }, p))[oncul.id]!.S >= simdi - 1e-6, `tohum ${String(tohum)}: geçmişte`);
    }
  });
});

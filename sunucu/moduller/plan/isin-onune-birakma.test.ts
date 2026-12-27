import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { isTasi } from './atolye-komutlari-kurallar.ts';
import { degerlendirmeYap } from './degerlendirme.ts';
import { planGirdisi } from './plan-girdisi.ts';
import { atolyeKur, rastgele, type Yer } from './rastgele-atolye-ortak.test.ts';
import { tasimaHesabi } from './tasima.ts';

// 5324 a: Kokpit'in yolu; iş başka emrin işinin önüne bırakılır, komut yazılır, bekleyen emirler uygulanır. Veriler uydurmadır.
type Is = { id: string; job: string; m: string; S: number; C: number; fas: 0 | 1 };
type Plan = { ops: Record<string, Is>; fail: string[]; ozet: { late: number } };
type Bekleyen = { isler: string[]; geri: unknown[]; kayan?: Record<string, Yer> };
type Calisma = Record<string, unknown> & { locks: Record<string, Yer>; bekleyen: Bekleyen[] };
const AN = Date.parse('2026-10-19T09:00:00+03:00'), SIMDI = 9, DK = 1 / 60;
const KISI = { kim: 'ORN Planlamacı', sayfa: 'Kokpit', t: AN };
type Atolye = ReturnType<typeof atolyeKur>;

async function hesapla(a: Atolye, istek: { tur: 'plan-kur' } | { tur: 'plan-uygula'; isler: string[] }, an = AN): Promise<Plan> {
  const r = await degerlendirmeYap({ ...a, istek }, an);
  assert.ok(r && !('hata' in r), JSON.stringify(r));
  return (r.sonuc as unknown as { plan: Plan }).plan;
}
async function kur(tohum: number, akisli = false, kapali: string[] = []): Promise<{ a: Atolye; c: Calisma; ops: Record<string, Is> }> {
  const a0 = atolyeKur(tohum, {}, akisli), a = { ...a0, calisma: { ...a0.calisma, kapali } } as Atolye, plan = await hesapla(a, { tur: 'plan-kur' }), g = planGirdisi(a);
  assert.ok(g);
  return { a, c: { ...g.S, plan: { ...plan, dataVer: g.S['dataVer'] } } as unknown as Calisma, ops: plan.ops };
}
function tasi(c: Calisma, x: Is, y: Is, t = AN): Calisma {
  const r = isTasi(c, { isId: x.id, tezgah: y.m, baslangic: y.S }, { ...KISI, t }, tasimaHesabi);
  assert.ok('deger' in r, JSON.stringify(r));
  return r.deger as Calisma;
}
const uygula = (a: Atolye, c: Calisma, isler = [...new Set(c.bekleyen.flatMap((b) => b.isler))], an = AN): Promise<Plan> =>
  hesapla({ ...a, calisma: c as unknown as Atolye['calisma'] }, { tur: 'plan-uygula', isler }, an);
// Aynı tezgâhta sırası değişen iş çiftleri.
const tersDonen = (once: Is[], sonra: Record<string, Is>): string[] =>
  once.flatMap((u) => once.filter((v) => u.m === v.m && u.S < v.S && sonra[u.id]!.S > sonra[v.id]!.S).map((v) => `${u.id}/${v.id}`));

describe('işi başka emrin işinin önüne bırakma (5324 a)', () => {
  test('yeri alınan iş taşınanın arkasında ya da boşalan yerdedir, öteki emirlerin sırası bozulmaz, yalnız taşınan emir kilitlenir', async () => {
    let deneme = 0, atlayacak = 0;
    for (let tohum = 5000; tohum < 5012; tohum += 1) {
      const { a, c, ops } = await kur(tohum), r = rastgele(tohum + 3);
      const l = Object.values(ops).filter((o) => !o.fas).sort((p, q) => p.S - q.S);
      for (let n = 0; n < 4;) {
        const x = l[Math.floor(r() * l.length)]!, tezgah = l.filter((y) => y.m === x.m && y.job !== x.job && y.S >= SIMDI);
        const y = tezgah[Math.floor(r() * tezgah.length)];
        if (y === undefined || Math.abs(tezgah.indexOf(y) - tezgah.filter((q) => q.S < x.S).length) > 3) continue;
        n += 1;
        const t = tasimaHesabi(c, SIMDI, { isId: x.id, tezgah: y.m, baslangic: y.S });
        assert.ok(t.gecerli, t.ileti ?? '');
        const kayan = t.isler.filter((i) => i.tur === 'kayan').map((i) => i.isId);
        if (!kayan.includes(y.id)) continue;
        const ad = `${String(tohum)} ${x.id} > ${y.id}`, yeni = tasi(c, x, y), p = await uygula(a, yeni);
        deneme += 1;
        assert.deepEqual(Object.keys(yeni.locks).filter((id) => ops[id]!.job !== x.job), [], `${ad}: başka emrin işi kilitlenmez`);
        assert.deepEqual([p.ops[x.id]!.m, p.ops[x.id]!.S], [y.m, t.isler.find((i) => i.isId === x.id)!.S], `${ad}: taşınan iş önizlemedeki yerinde`);
        const oteki = l.filter((o) => o.job !== x.job);
        assert.deepEqual(tersDonen(oteki, p.ops), [], `${ad}: sıra`);
        // Taşınanın eski yeri boşalınca yeri alınan iş oraya sığabilir; o zaman eski saatinden geç değildir.
        const yer = p.ops[y.id]!;
        assert.ok(yer.S >= p.ops[x.id]!.C - DK || yer.S <= y.S + DK, `${ad}: yeri alınan iş taşınandan sonra ya da boşalan yerde`);
        assert.deepEqual(p.fail, []);
        if (kayan.length > 1) atlayacak += 1;
      }
    }
    assert.ok(deneme >= 30 && atlayacak >= 10, `${String(deneme)} taşıma, ${String(atlayacak)} zincir`);
  });

  // Akışlı bağda (ortulu) motor ardılı öncülün bitişinden kendi son partisi kadar sonra bitirir; kayan yer bunu sağlamazsa iş yerinde tutulmaz ve sona düşer.
  test('akışlı bağlı adımlarda da kayan iş önizlemedeki yerinden geç kalmaz, sıra bozulmaz', async () => {
    let deneme = 0;
    const gec: string[] = [], ters: string[] = [];
    for (let tohum = 5000; tohum < 5012; tohum += 1) {
      const { a, c, ops } = await kur(tohum, true, ['personel']), r = rastgele(tohum + 11);
      const l = Object.values(ops).filter((o) => !o.fas).sort((p, q) => p.S - q.S);
      for (let n = 0, m = 0; n < 4 && m < 60; m += 1) {
        const x = l[Math.floor(r() * l.length)]!, tezgah = l.filter((y) => y.m === x.m && y.job !== x.job && y.S >= SIMDI);
        const y = tezgah[Math.floor(r() * tezgah.length)];
        if (y === undefined || Math.abs(tezgah.indexOf(y) - tezgah.filter((q) => q.S < x.S).length) > 3) continue;
        const t = tasimaHesabi(c, SIMDI, { isId: x.id, tezgah: y.m, baslangic: y.S });
        if (!t.gecerli || !t.isler.some((i) => i.tur === 'kayan')) continue;
        n += 1; deneme += 1;
        const p = await uygula(a, tasi(c, x, y)), ad = `${String(tohum)} ${x.id} > ${y.id}`;
        for (const i of t.isler) if (p.ops[i.isId]!.S > i.S + DK) gec.push(`${ad}: ${i.isId} ${(p.ops[i.isId]!.S - i.S).toFixed(1)} saat`);
        ters.push(...tersDonen(l.filter((o) => o.job !== x.job), p.ops).filter((k) => { const v = k.split('/')[1]!; return p.ops[v]!.S > ops[v]!.S - DK; }).map((k) => `${ad}: ${k}`));
      }
    }
    assert.ok(deneme >= 30, String(deneme));
    assert.deepEqual([gec, ters], [[], []]);
  });

  test('taşınan emrin yerinde duran öteki adımı da sona düşmez', async () => {
    const { a, c, ops } = await kur(5002), p = await uygula(a, tasi(c, ops['O19.10']!, ops['O17.30']!));
    const oteki = Object.values(ops).filter((o) => o.id !== 'O19.10');
    assert.deepEqual(tersDonen(oteki, p.ops), []);
  });

  test('bütün planı güncelle de kayan işlerin yeni sırasını alır', async () => {
    const { a, c, ops } = await kur(5001), yeni = tasi(c, ops['O18.20']!, ops['O13.30']!), p = await uygula(a, yeni, ['*']);
    assert.ok(Object.keys(yeni.bekleyen[0]!.kayan!).length > 0);
    assert.deepEqual(tersDonen(Object.values(ops).filter((o) => o.job !== 'O18'), p.ops), []);
    assert.ok(p.ops['O13.30']!.S >= p.ops['O18.20']!.C - DK);
  });

  // Saat 13: daha önce başlaması gereken, bitişi gelmemiş adım başlamamıştır (geride). Kişi emri istemedikçe geride adımı yeniden dizilmez (3335-2b).
  test('kayan emrin geride kalan adımı yerinde kalır; emir ayrıca istenince yeniden dizilir', async () => {
    const OGLEN = AN + 4 * 3_600_000, SAAT = 13;
    let deneme = 0;
    for (let tohum = 5000; tohum < 5012 && deneme < 3; tohum += 1) {
      const { a, c, ops } = await kur(tohum), l = Object.values(ops).filter((o) => !o.fas).sort((p, q) => p.S - q.S);
      const aday = l.filter((g) => g.S < SAAT && g.C > SAAT).flatMap((g) => l.filter((y) => y.job === g.job && y.S > 24)
        .flatMap((y) => l.filter((x) => x.m === y.m && x.S > y.S && !l.some((o) => o.job === x.job && o.S < SAAT)).map((x) => ({ g, x, y }))))
        .find(({ x, y }) => { const t = tasimaHesabi(c, SAAT, { isId: x.id, tezgah: y.m, baslangic: y.S }); return t.gecerli && t.isler.some((i) => i.isId === y.id && i.tur === 'kayan'); });
      if (aday === undefined) continue;
      deneme += 1;
      const { g, x, y } = aday, yeni = tasi(c, x, y, OGLEN), ad = `${String(tohum)} ${x.id} > ${y.id}, geride ${g.id}`;
      for (const isler of [undefined, ['*']]) assert.equal((await uygula(a, yeni, isler, OGLEN)).ops[g.id]!.S, g.S, ad);
      const istenen = { ...yeni, bekleyen: [...yeni.bekleyen, { ...yeni.bekleyen[0]!, isler: [y.job], geri: [], kayan: undefined }] } as unknown as Calisma;
      assert.ok((await uygula(a, istenen, undefined, OGLEN)).ops[g.id]!.S >= SAAT, `${ad}: ayrıca istendi`);
    }
    assert.ok(deneme > 0);
  });

  test('operatör kısıtı kapalıyken hiçbir iş önizlemede görünen yerden geç kalmaz: vardiya sonuna sığmayan hazırlık önizlemede de sonraki vardiyadadır', async () => {
    for (const [tohum, x, y] of [[5000, 'O18.10', 'O19.20'], [5003, 'O9.30', 'O8.30'], [5019, 'O16.20', 'O9.10']] as const) {
      const k = atolyeKur(tohum, {}), a = { ...k, calisma: { ...k.calisma, kapali: ['personel'] } } as unknown as Atolye;
      const plan = await hesapla(a, { tur: 'plan-kur' }), ops = plan.ops, c = { ...planGirdisi(a)!.S, plan } as unknown as Calisma;
      const yeni = tasi({ ...c, plan: { ...plan, dataVer: c['dataVer'] } } as unknown as Calisma, ops[x]!, ops[y]!), kayan = yeni.bekleyen[0]!.kayan!, p = await uygula(a, yeni);
      const gec = Object.values(ops).filter((o) => !o.fas && p.ops[o.id]!.S > (kayan[o.id] ?? yeni.locks[o.id] ?? o).S + DK).map((o) => o.id);
      assert.deepEqual(gec, [], `${String(tohum)} ${x} > ${y}`);
    }
  });

  test('denge bölgesindeki işler de sırasıyla kayar: geçici kilitleri yeni yerlerindedir', async () => {
    let deneme = 0;
    for (let tohum = 5000; tohum < 5006; tohum += 1) {
      const { a, c, ops } = await kur(tohum), w = { ...a.calisma.w, dondurma: 400 }, l = Object.values(ops).filter((o) => !o.fas).sort((p, q) => p.S - q.S);
      const cift = l.flatMap((y) => l.filter((x) => x.m === y.m && x.job !== y.job && x.S > y.C && y.S > 24).slice(1, 2).map((x) => ({ x, y })));
      for (const { x, y } of cift.filter((_, n) => n % 9 === 0)) {
        const yeni = { ...tasi(c, x, y), w }, kayan = yeni.bekleyen[0]!.kayan ?? {};
        if (Object.keys(kayan).length < 2) continue;
        deneme += 1;
        const p = await uygula({ ...a, calisma: { ...a.calisma, w } }, yeni);
        // Kayan işten boşalan yere arkadaki kısa iş öne gelerek girebilir (5318 a); geri kalan sıra korunur.
        const ters = tersDonen(l.filter((o) => o.job !== x.job), p.ops).filter((k) => { const v = k.split('/')[1]!; return p.ops[v]!.S > ops[v]!.S - DK; });
        assert.deepEqual(ters, [], `${String(tohum)} ${x.id} > ${y.id}`);
      }
    }
    assert.ok(deneme >= 5, String(deneme));
  });
});

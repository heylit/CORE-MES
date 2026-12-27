import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { degerlendirmeYap } from './degerlendirme.ts';
import { planGirdisi } from './plan-girdisi.ts';
import { atolyeKur, type Yer } from './rastgele-atolye-ortak.test.ts';

// 5332: tek emrin değişikliği uygulanırken istenmeyen emrin süresi geçmiş, başlamamış işi. Veriler uydurmadır.
type Is = { id: string; job: string; m: string; S: number; C: number; fas: 0 | 1; done?: 0 | 1 };
type Plan = { ops: Record<string, Is>; fail: string[] };
const AN = Date.parse('2026-10-19T09:00:00+03:00'), DK = 1 / 60;

async function hesapla(a: ReturnType<typeof atolyeKur>, istek: { tur: 'plan-kur' } | { tur: 'plan-uygula'; isler: string[] }, saat: number): Promise<Plan> {
  const r = await degerlendirmeYap({ ...a, istek }, AN + (saat - 9) * 3_600_000);
  assert.ok(r && !('hata' in r), JSON.stringify(r));
  return (r.sonuc as unknown as { plan: Plan }).plan;
}
// 9'da kurulan plan; `saat`te süresi geçmiş işler ve değişikliği uygulanan (geçmiş işi olmayan, uzaktaki) emir.
async function kur(tohum: number, saat: number, kapali: string[], locks: Record<string, Yer> = {}, sure = 0.001, k = atolyeKur(tohum, {})) {
  const a = { ...k, calisma: { ...k.calisma, kapali, w: { ...k.calisma.w, sure } } } as unknown as typeof k;
  const plan = await hesapla(a, { tur: 'plan-kur' }, 9), S = planGirdisi(a)!.S, ops = Object.values(plan.ops).filter((o) => !o.fas);
  const gecmis = ops.filter((o) => o.C <= saat), istenen = ops.filter((o) => o.S > 60).map((o) => o.job).find((j) => !gecmis.some((o) => o.job === j))!;
  const bekleyen = [{ id: '1-1', ne: 'ORN', ayrinti: '', kim: 'ORN', t: AN, isler: [istenen], geri: [] }];
  const uygula = (isler: string[]) => hesapla({ ...a, calisma: { ...S, locks, dataVer: 2, plan: { ...plan, dataVer: 1 }, bekleyen } as unknown as typeof a.calisma }, { tur: 'plan-uygula', isler }, saat);
  return { ops, gecmis, istenen, uygula };
}

describe('tek emre uygulamada başka emrin süresi geçmiş işi (5332)', () => {
  for (const [ad, kapali] of [['operatör sayılırken', []], ['operatör sayılmazken', ['personel']]] as const) {
    test(`iş tezgâhındaki sırasında kalır, arkadakilerin gerisine düşmez; ${ad}`, async () => {
      let deneme = 0;
      for (const saat of [13, 33]) for (const tohum of [5000, 5001, 5003, 5004]) {
        const { ops, gecmis, istenen, uygula } = await kur(tohum, saat, [...kapali]), p = await uygula([istenen]);
        deneme += gecmis.length;
        // Saati geçmiş ama bitişi gelmemiş iş sürüyor sayılır ve yerinde kalır (3335-2b; önceki adımı da başlamamışsa kalamaz); geçmiş iş onun arkasından gelir.
        const suren = ops.filter((o) => o.job !== istenen && o.S < saat && o.C > saat && !gecmis.some((g) => g.job === o.job));
        for (const o of suren) assert.ok(Math.abs(p.ops[o.id]!.S - o.S) < DK, `${String(tohum)} ${o.id} yerinde`);
        const onde = gecmis.flatMap((g) => ops.filter((o) => o.m === g.m && o.job !== istenen && o.S > g.S && !suren.includes(o) && p.ops[o.id]!.S < p.ops[g.id]!.S - DK).map((o) => `${String(tohum)}/${String(saat)} ${o.id} > ${g.id}`));
        assert.deepEqual(onde, []);
        const ters = ops.flatMap((u) => ops.filter((v) => u.m === v.m && u.S < v.S && u.job !== istenen && v.job !== istenen && !suren.includes(v) && p.ops[u.id]!.S > p.ops[v.id]!.S + DK).map((v) => `${u.id}/${v.id}`));
        assert.deepEqual(ters, [], `${String(tohum)}/${String(saat)} sıra`);
        assert.deepEqual(p.fail, []);
      }
      assert.ok(deneme >= 15, String(deneme));
    });
  }

  test('elle kilitli iş yerinde kalır; geçmiş iş onun önündeki boşluğa sığmazsa arkasına geçer', async () => {
    const { ops, gecmis } = await kur(5000, 33, ['personel']);
    const g = gecmis.find((x) => ops.some((o) => o.m === x.m && o.S > 40))!, k = ops.find((o) => o.m === g.m && o.S > 40)!;
    const { uygula, istenen } = await kur(5000, 33, ['personel'], { [k.id]: { m: k.m, S: k.S } }), p = await uygula([istenen]);
    assert.ok(Math.abs(p.ops[k.id]!.S - k.S) < DK);
    assert.ok(p.ops[g.id]!.C <= k.S + DK || p.ops[g.id]!.S >= p.ops[k.id]!.C - DK);
  });

  // Kilitli adım yerinden oynamaz: öncülü arkadan itilirse kilitli adım öncülü bitmeden başlar. Süresi geçmiş işi olan emir bunun dışındadır (kendi öncülü zaten geç).
  test('elle kilitli adımın öncülü itilmez: kilitli adım öncülünden önce başlamaz', async () => {
    let deneme = 0;
    const erken: string[] = [];
    for (const kapali of [[], ['personel']]) for (const tohum of [5000, 5001, 5003]) {
      const { ops, gecmis, istenen } = await kur(tohum, 33, kapali), yer = new Map(ops.map((o) => [o.id, o]));
      const onculu = (o: Is) => yer.get(`${o.job}.${String(Number(o.id.split('.')[1]) - 10)}`);
      const l = ops.filter((o) => o.job !== istenen && !gecmis.some((g) => g.job === o.job) && (onculu(o)?.S ?? 0) > 33).slice(0, 6);
      const { uygula } = await kur(tohum, 33, kapali, Object.fromEntries(l.map((o) => [o.id, { m: o.m, S: o.S }]))), p = await uygula([istenen]);
      deneme += l.length;
      for (const o of l) if (p.ops[o.id]!.S < p.ops[onculu(o)!.id]!.C - DK) erken.push(`${String(tohum)} ${o.id}`);
    }
    assert.ok(deneme >= 20, String(deneme));
    assert.deepEqual(erken, []);
  });

  // Fason adımın kilidi olmaz; kayma arkasındaki adıma da geçmezse o adım yerinde kilitli kalır, sonra tek başına açılıp tezgâhın arkasına düşer.
  test('kayma fason adımdan sonraki adıma da geçer: o adım tezgâhında arkasındakilerin gerisine düşmez', async () => {
    let deneme = 0;
    const geride: string[] = [];
    for (const kapali of [[], ['personel']]) for (const tohum of [5001, 5003, 5007, 5008]) {
      const k = atolyeKur(tohum, {});
      for (const [i, r] of Object.values(k.kayit.routes).entries()) if (i % 2 === 0 && r.steps.length > 2) Object.assign(r.steps[1]!, { stationId: null, fason: true, fasonId: null, terminGun: 1, setup: 0, cycle: 0 });
      const { ops, istenen, uygula } = await kur(tohum, 13, kapali, {}, 0.001, k), p = await uygula([istenen]), yer = new Set(ops.map((o) => o.id));
      const l = ops.filter((o) => o.job !== istenen && o.S > 13), ard = l.filter((o) => o.id.endsWith('.30') && !yer.has(`${o.job}.20`));
      deneme += ard.length;
      geride.push(...ard.filter((u) => l.some((v) => v.m === u.m && v.S > u.S && p.ops[v.id]!.S < p.ops[u.id]!.S - DK)).map((u) => `${String(tohum)} ${u.id}`));
    }
    assert.ok(deneme >= 40, String(deneme));
    assert.deepEqual(geride, []);
  });

  test('arama süresi varken de istenmeyen işlerin sırası değişmez: ilk dizmeden sonra yerlerinde tutulurlar', async () => {
    for (const tohum of [5001, 5003]) {
      const { ops, istenen, uygula } = await kur(tohum, 33, ['personel'], {}, 0.4), p = await uygula([istenen]), l = ops.filter((o) => o.job !== istenen && o.S > 33);
      const ters = l.flatMap((u) => l.filter((v) => u.m === v.m && u.S < v.S && p.ops[u.id]!.S > p.ops[v.id]!.S + DK).map((v) => `${u.id}/${v.id}`));
      assert.deepEqual(ters, [], String(tohum));
    }
  });
});

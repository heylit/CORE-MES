import assert from 'node:assert/strict';
import { describe, mock, test } from 'node:test';
import { tesisGunu } from '#paylasilan/tesis-zamani.ts';
import { GUN_MS, kokpitCanliOrtami } from './kokpit-canli-ortak.test.ts';

// yon: 'geri' planında bir başka emrin yönü geriye çevrilmiş ama değişikliği henüz uygulanmamıştır.
const DENEMELER = [[8, 'ileri'], [8, 'geri'], [37, 'ileri']] as const;

// Ayrı dosyada durur ki öteki eşitlik testleriyle yan yana koşsun. Veriler uydurmadır.
describe('plan (gerçek PostgreSQL): Kokpit ile canlı aynı planı gösterir', () => {
  const { c, tamam, yeniAdim, isEmirleriAc, temizle, planla, bekle, calismaOku, calismaKaydet, vardiyaNo, ist, operatorler, kisitlariAc, canliAyni } = kokpitCanliOrtami();
  let hafta = 0;

  // Üç operatörle dokuz emirlik rastgele atölye; planı kurulmuş çalışmasıyla döner. Aynı tohum aynı seçimleri verir.
  const atolyeKur = async (tohum: number) => {
    let pazartesi = Date.parse(`${tesisGunu(Date.now())}T09:00:00+03:00`) + GUN_MS;
    while (new Date(pazartesi).getUTCDay() !== 1) pazartesi += GUN_MS;
    mock.timers.setTime(pazartesi + 7 * GUN_MS * hafta++);
    let x = tohum;
    const r = () => { x = (x * 48_271) % 2_147_483_647; return x / 2_147_483_647; };
    r(); r();
    const sec = <T>(l: readonly T[]): T => l[Math.floor(r() * l.length)]!;
    await temizle();
    await operatorler([0, 1, 2].map(() => ({ vardiya: vardiyaNo.gunduz, istasyonlar: ['C', 'D', 'E'] })));
    for (let e = 0; e < 9; e += 1) {
      await isEmirleriAc(Array.from({ length: sec([2, 3]) }, (_, k) => yeniAdim({ ad: `ORN işlem ${String(k + 1)}`, kaynak: ist(sec(['C', 'D', 'E'])), ayarSuresiDk: sec([0, 30, 60]), birimSureDk: sec([6, 12, 20]), ...(k > 0 ? { bilesenler: [] } : {}) })),
        sec([6, 12, 20]), tesisGunu(Date.now() + sec([4, 9, 15]) * GUN_MS), { oncelik: sec([1, 2, 3]) });
    }
    await kisitlariAc();
    await planla();
    const { calisma, surum } = await calismaOku();
    return { calisma, surum, sec };
  };
  const planiYaz = async (plan: NonNullable<Awaited<ReturnType<typeof calismaOku>>['calisma']['plan']>): Promise<number> => {
    const son = await calismaOku(), dataVer = son.calisma.dataVer + 1;
    return calismaKaydet({ ...son.calisma, dataVer, plan: { ...plan, dataVer, kaynak: 'sifir' } }, son.surum);
  };

  // Planlamacının yolu: plan kurulur, bir adım bir gün ileri kilitlenir, değişiklik yalnız o emre uygulanır ve plan canlıya alınır.
  for (const [tohum, yon] of DENEMELER) {
    test(`5318: değişiklik yalnız bir emre uygulanınca öteki emirler de canlıdaki saatindedir (tohum ${String(tohum)}, ${yon})`, async () => {
      const { calisma, surum, sec } = await atolyeKur(tohum);
      const once = calisma.plan!.ops, adaylar = Object.keys(once).filter((id) => !id.endsWith('.10')).sort();
      const kilitli = sec(adaylar), emir = String(once[kilitli]!.job), diger = Object.values(once).map((y) => String(y.job)).find((j) => j !== emir)!;
      const s1 = await calismaKaydet({ ...calisma, w: { ...(calisma['w'] as object), sure: 0.001, dondurma: 0, ...(yon === 'geri' ? { yonEmir: { [diger]: 'geri' } } : {}) }, locks: { [kilitli]: { m: String(once[kilitli]!.m), S: once[kilitli]!.S + 24 } } }, surum);
      const { is } = await tamam<{ is: string }>(c.planlama, 'POST', '/plan/planlama-degerlendirmesi', { surum: s1, istek: { tur: 'plan-uygula', isler: [emir] } });
      const plan = ((await bekle(c.planlama, is)).sonuc as unknown as { plan: NonNullable<typeof calisma.plan> }).plan;
      const s2 = await planiYaz(plan);
      const oynayan = Object.keys(once).filter((id) => String(once[id]!.job) !== emir && Math.abs(plan.ops[id]!.S - once[id]!.S) > 1 / 60);
      assert.ok(oynayan.length > 0, 'uygulanmayan emirlerden saati kayan var');
      await canliAyni(s2, `tohum ${String(tohum)}`);
    });
  }

  // Sürükleyip bırakma: iş, aynı tezgâhta önündeki ikinci başka emrin (ilk gününki değil: o çalışıyor sayılabilir) işinin yerine bırakılır; bekleyen emirler uygulanır ve plan canlıya alınır.
  test('5324: önüne iş bırakılınca kayan öteki emirler sıralarını korur, kilitlenmez ve canlıdaki saatindedir', async () => {
    const { calisma, surum } = await atolyeKur(8), once = calisma.plan!.ops;
    const l = Object.entries(once).map(([id, y]) => ({ id, job: String(y.job), m: String(y.m), S: y.S })).sort((a, b) => a.S - b.S);
    const [x, y] = l.flatMap((a) => { const on = l.filter((b) => b.m === a.m && b.job !== a.job && b.S < a.S && b.S > l[0]!.S + 12).at(-2); return on ? [[a, on] as const] : []; })[0]!;
    const s0 = await calismaKaydet({ ...calisma, locks: {}, w: { ...(calisma['w'] as object), sure: 0.001, dondurma: 0 } }, surum);
    const tasima = await tamam<{ calismaSurumu: number }>(c.planlama, 'POST', '/plan/planlama-calismasi/is-tasi', { calismaSurumu: s0, isId: x.id, tezgah: x.m, baslangic: y.S });
    const bekleyen = (await calismaOku()).calisma['bekleyen'] as { isler: string[]; kayan?: Record<string, unknown> }[];
    assert.ok(Object.hasOwn(bekleyen[0]!.kayan ?? {}, y.id), 'yeri alınan iş kaydı');
    const { is } = await tamam<{ is: string }>(c.planlama, 'POST', '/plan/planlama-degerlendirmesi', { surum: tasima.calismaSurumu, istek: { tur: 'plan-uygula', isler: bekleyen.flatMap((b) => b.isler) } });
    const plan = ((await bekle(c.planlama, is)).sonuc as unknown as { plan: NonNullable<typeof calisma.plan> }).plan;
    const oteki = l.filter((a) => a.job !== x.job), ters = oteki.flatMap((a) => oteki.filter((b) => a.m === b.m && a.S < b.S && plan.ops[a.id]!.S > plan.ops[b.id]!.S).map((b) => `${a.id}/${b.id}`));
    assert.deepEqual(ters, []);
    assert.deepEqual(Object.keys((await calismaOku()).calisma['locks'] as object).filter((id) => String(once[id]!.job) !== x.job), []);
    await canliAyni(await planiYaz(plan), 'sürükleme');
  });
});

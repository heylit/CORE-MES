import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bolunenLotOrtami } from './bolunen-lot-ortak.test.ts';
import { DUZ, ONCULLU } from './gec-karar-ortak.test.ts';

// Bölme lotu, yeri ve ayrılanı kilitler; aynı anda gelen iş bekler. Hangisi önce biterse bitsin ikisi de kilitlenmeden sonuçlanır, pay bir kez
// ayrılır, yoldaki teslim alınabilir. İşler, stok satırları tutulurken başlar: satır bırakılınca hepsi aynı kilidi bekliyordur.
export function bolunenYarisOrtami(sema: string) {
  const t = bolunenLotOrtami(sema);
  type X = Awaited<ReturnType<typeof t.isAc>>;
  const ayniAnda = async (...isler: (() => Promise<unknown>)[]): Promise<PromiseSettledResult<unknown>[]> => {
    const bekleyen = async (): Promise<number> => (await t.s().tek<{ n: number }>("SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'"))!.n;
    let sozler: Promise<PromiseSettledResult<unknown>[]> = Promise.resolve([]);
    await t.o().sahip.tx(async (db) => {
      await db.sorgu('SELECT 1 FROM stok_bakiye FOR UPDATE');
      sozler = Promise.allSettled(isler.map((f) => f()));
      for (let i = 0; i < 60 && await bekleyen() < isler.length; i += 1) await new Promise((r) => { setTimeout(r, 50); });
    });
    const c = await sozler;
    for (const r of c) if (r.status === 'rejected') assert.doesNotMatch(String((r.reason as Error).message), /deadlock|40P01|duplicate|SUNUCU_HATASI|"durum":500|500 !== 200/i);
    return c;
  };
  const partiler = async (x: X): Promise<number[]> => (await t.s().sorgu<{ id: number }>('SELECT id FROM uretim_emri WHERE ust_emir_id = $1 ORDER BY id', [x.id])).map((r, i) => t.adla(r.id, `p${String(i + 1)}`));
  const ikisiBiter = async (x: X): Promise<void> => {
    const [p1, p2] = await partiler(x) as [number, number];
    await t.olay(x, 'p1', () => t.kalaniSay(p1, 5));
    await t.olay(x, 'p2', () => t.kalaniSay(p2, 4));
    assert.deepEqual(await t.tablo(x), { 'p1 ürün': 5, 'p2 ürün': 4 });
  };
  const uc = (ad: string, f: (r: typeof DUZ) => Promise<void>): void => { test(ad, async () => { for (const r of [DUZ, ONCULLU, DUZ]) await f(r); }); };
  return { ...t, ayniAnda, partiler, ikisiBiter, uc };
}

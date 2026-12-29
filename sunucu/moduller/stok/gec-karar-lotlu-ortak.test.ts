import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DALLI, DUZ, gecKararOrtami, ONCULLU } from './gec-karar-ortak.test.ts';

// Öncüllü rota ayrı dosyada koşar; böylece her dosya süre sınırının içinde kalır.
export function lotluGecKararDenemeleri(sema: string, kume: 'duz-dalli' | 'onculu'): void {
  const t = gecKararOrtami(sema, true);
  const lotlari = async (emir: number): Promise<number> => (await t.o().sahip.tek<{ n: number }>('SELECT count(*)::int AS n FROM stok_refakat_partisi WHERE uretim_emri_id = $1 AND lot_no IS NOT NULL', [emir]))!.n;

  for (const r of [kume === 'onculu' ? ONCULLU : DUZ]) {
    for (const op of [10, 30]) for (const k of ['kabul', 'sartli_kabul'] as const) test(`${r.ad} rota, OP ${String(op)} hatalısı, iş bitince ${k}: parça kararın kalitesiyle ürün olur`, async () => {
      const x = await t.isAc(r, op === 10 ? 'terminal' : 'ret');
      for (const p of [10, 20].filter((q) => q < op)) await t.say(x.id, p, 9);
      const [a] = await t.hataliylaBitir(x.id, 7, 2);
      await t.kalaniSay(x.id, 7);
      await t.karar(a!, k);
      await t.urun(x, { serbest: 7 });
      await t.kalaniSay(a!.kol, 2);
      await t.bitti(x, k === 'kabul' ? { serbest: 9 } : { serbest: 7, sartli: 2 });
    });

    test(`${r.ad} rota: ara operasyonda geç kabul, parti sayılıp ana işe katılır`, async () => {
      const x = await t.isAc(r, 'ret');
      const [a] = await t.hataliylaBitir(x.id, 7, 2);
      await t.say(x.id, 20, 7);
      await t.karar(a!, 'kabul');
      await t.kalaniSay(a!.kol, 2);
      await t.kalaniSay(x.id, 9);
      await t.bitti(x, { serbest: 9 });
    });

    test(`${r.ad} rota: iki ayrı geç kayıt iki ayrı lot alır; partide hurda ve sayım düzeltmesi kendi lotundadır`, async () => {
      const x = await t.isAc(r, 'terminal');
      const [a, b] = await t.hataliylaBitir(x.id, 4, 2, 3);
      await t.kalaniSay(x.id, 4);
      await t.karar(a!, 'sartli_kabul');
      await t.karar(b!, 'kabul');
      assert.deepEqual([await lotlari(a!.kol), await lotlari(b!.kol)], [1, 1]);
      await t.kalaniSay(a!.kol, 2);
      await t.urun(x, { serbest: 4, sartli: 2 });
      await t.basla(b!.kol);
      await t.sayimYaz(b!.kol, 2);
      await t.sayimYaz(b!.kol, -1);
      await t.sayimYaz(b!.kol, 1, 'hurda');
      await t.bitir(b!.kol);
      t.uyarilar.splice(0);
      await t.kalaniSay(b!.kol, 2);
      await t.bitti(x, { serbest: 6, sartli: 2 });
    });

    for (const k of ['kabul', 'sartli_kabul'] as const) test(`${r.ad} rota: iş partilere dağıtılmış, malzeme partiye verilmiş, partide geç ${k}`, async () => {
      t.kanalSec('ret');
      const x = await t.malzemesizAc(r);
      const [p, oteki] = await t.dagit(x.id, [5, 4]);
      await t.lotluVer(p!, x.ham, '25');
      await t.lotluVer(oteki!, x.ham, '20');
      const [a] = await t.hataliylaBitir(p!, 4, 1);
      await t.kalaniSay(p!, 4);
      await t.kalaniSay(oteki!, 4);
      await t.karar(a!, k);
      await t.urun(x, { serbest: 8 });
      await t.kalaniSay(a!.kol, 1);
      await t.bitti(x, k === 'kabul' ? { serbest: 9 } : { serbest: 8, sartli: 1 });
    });
  }

  if (kume === 'onculu') return;
  test('bir parti sayılırken öteki partinin kararı: ikisi de geçer', async () => {
    const x = await t.isAc(DUZ, 'ret');
    const [a, b] = await t.hataliylaBitir(x.id, 4, 2, 3);
    await t.kalaniSay(x.id, 4);
    await t.karar(a!, 'kabul');
    await t.basla(a!.kol);
    await Promise.all([t.karar(b!, 'sartli_kabul'), t.sayimYaz(a!.kol, 1)]);
    await t.bitir(a!.kol);
    await t.kalaniSay(a!.kol, 2);
    await t.kalaniSay(b!.kol, 3);
    await t.bitti(x, { serbest: 6, sartli: 3 });
  });

  for (const k of ['kabul', 'sartli_kabul'] as const) test(`dallı rota, dalın son operasyonunun hatalısı, öteki dal bitince ${k}`, async () => {
    const x = await t.isAc(DALLI, 'ret');
    await t.say(x.id, 10, 9);
    const [a] = await t.hataliylaBitir(x.id, 7, 2);
    await t.say(x.id, 25, 9);
    await t.karar(a!, k);
    await t.kalaniSay(a!.kol, 2);
    await t.kalaniSay(x.id, 9);
    const l = await t.o().sahip.sorgu<{ k: string; m: number }>('SELECT b.kalite_durumu AS k, sum(b.miktar)::float8 AS m FROM stok_bakiye b JOIN uretim_emri e ON e.malzeme_no = b.malzeme_id WHERE e.id = $1 GROUP BY 1', [x.id]);
    assert.equal(l.reduce((n, s) => n + s.m, 0), 9);
    assert.equal(l.some((s) => s.k === 'sartli'), k === 'sartli_kabul');
    await t.denkMi(x);
    await t.denkMi(x, 0, x.ikinci);
  });

  test('son operasyonun hatalısı iş bitince şartlı kabul: ürün karar anında bir kez girer', async () => {
    const x = await t.isAc(DUZ, 'ret');
    for (const p of [10, 20, 30]) await t.say(x.id, p, 9);
    const [a] = await t.hataliylaBitir(x.id, 7, 2);
    await t.urun(x, { serbest: 7 });
    await t.karar(a!, 'sartli_kabul');
    await t.bitti(x, { serbest: 7, sartli: 2 });
  });
}

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { gecKararOrtami } from './gec-karar-ortak.test.ts';
import type { Is, Rota } from './malzemesiz-ilk-adim-ortak.test.ts';

// 5601: ilk operasyonda parçaların hepsi hatalı ayrılıp yeniden işlenir, iş partilere dağıtılır. Partinin sonraki operasyonu önceki parçayı bir kez
// düşer. Veriler uydurmadır.
const ROTALAR: Record<'duz' | 'onculu' | 'dalli', Rota> = {
  duz: { ad: 'düz', malzemesiz: [], adimlar: [{ op: 10, ham: '5' }, { op: 50 }, { op: 90 }] },
  onculu: { ad: 'öncüllü', malzemesiz: [], adimlar: [{ op: 10, ham: '5', oncul: [] }, { op: 50, oncul: [10] }, { op: 90, oncul: [50] }] },
  dalli: { ad: 'dallı', malzemesiz: [], adimlar: [{ op: 10, dal: 'A', ham: '5', oncul: [] }, { op: 50, dal: 'A', oncul: [10] }, { op: 70, dal: 'B', ikinci: '2', oncul: [] }, { op: 90, oncul: [50, 70] }] },
};
const genis = (r: Rota): Rota => ({ ...r, adimlar: r.adimlar.map((a) => ({ ...a, op: a.op * 10, ...(a.oncul === undefined ? {} : { oncul: a.oncul.map((o) => o * 10) }) })) });
type Hazirlik = 'rework, dağıtma, sayım' | 'rework, sayım, dağıtma' | 'iki kez rework, dağıtma' | 'kabul, dağıtma' | 'dağıtma';
export const dagitmaDizileri = (lotlu: boolean, bolum: 'sira' | 'ic', rota: keyof typeof ROTALAR): Promise<void> => describe(`5601 yeniden işlenen iş dağıtılınca parça bir kez düşer, lot akışı ${lotlu ? 'açık' : 'kapalı'} (gerçek PostgreSQL)`, { timeout: 280_000 }, () => {
  const t = gecKararOrtami(`stok_rework_dagit_${bolum}_${lotlu ? 'lotlu' : 'lotsuz'}_${rota}`, lotlu);
  // Hâl başına miktar; ham madde 'ham'.
  const haller = async (x: Is): Promise<Record<string, number>> => Object.fromEntries((await t.durum(x) as { kart: string; hal: string | null; m: number }[])
    .filter((s) => s.kart === 'ham').map((s) => [s.hal ?? 'ham', s.m]));
  const hepsiniAyir = async (id: number, op?: number): Promise<void> => {
    if (op !== undefined) await t.say(id, op, 9);
    const h = await t.hataliylaKolsuz(id, 9);
    assert.equal(h.kolAcildi, false);
    await t.karar(h, 'rework');
  };
  const hazirla = async (x: Is, h: Hazirlik, op?: number): Promise<number[]> => {
    if (h === 'kabul, dağıtma') await t.karar(await t.hataliylaKolsuz(x.id, 9), 'kabul');
    else if (h !== 'dağıtma') {
      await hepsiniAyir(x.id, op);
      if (h !== 'rework, dağıtma, sayım') await t.say(x.id, undefined, 9);
      if (h === 'iki kez rework, dağıtma') await hepsiniAyir(x.id);
    }
    return t.dagit(x.id, [4, 5]);
  };
  if (bolum === 'sira') {
    const r = ROTALAR[rota];
    for (const h of ['rework, dağıtma, sayım', 'rework, sayım, dağıtma', 'iki kez rework, dağıtma', 'kabul, dağıtma', 'dağıtma'] as const) {
      test(`${r.ad}: ilk operasyonda ${h}; iki parti biter, malzeme artmaz`, async () => {
        const x = await t.isAc(r, 'ret');
        const [a, b] = await hazirla(x, h) as [number, number];
        // Dörtlük parti OP 10'u bitirene kadar sayar, sonra OP 50'de bir parça.
        while ((await haller(x))['10'] === undefined) await t.say(a, undefined, 4);
        const once = await haller(x);
        await t.basla(a);
        assert.deepEqual(await haller(x), { ...once, 10: once['10']! - 5, 50: 5 });
        await t.sayimYaz(a, 3);
        await t.bitir(a);
        assert.deepEqual(await haller(x), { ...(h === 'kabul, dağıtma' ? { 10: 25 } : { ham: 25 }), 50: 20 });
        await t.kalaniSay(a, 4);
        await t.kalaniSay(b, 5);
        await t.bitti(x, { serbest: 9 });
      });
    }
    if (rota !== 'dalli') for (const h of ['rework, dağıtma, sayım', 'rework, sayım, dağıtma'] as const) test(`${r.ad}: ikinci operasyonda ${h}; iki parti biter, malzeme artmaz`, async () => {
      const x = await t.isAc(r, 'ret');
      const [a, b] = await hazirla(x, h, 10) as [number, number];
      await t.kalaniSay(a, 4);
      assert.deepEqual(await haller(x), { 10: 25 });
      await t.kalaniSay(b, 5);
      await t.bitti(x, { serbest: 9 });
    });
  } else {
    // Bölme ve yeniden işleme iç içe. Operasyon numaraları seyrektir, araya giren adımlara yer kalır.
    const r = genis(ROTALAR[rota]);
    const reworkluDagit = async (x: Is): Promise<[number, number]> => { await hepsiniAyir(x.id); await t.say(x.id, undefined, 9); return await t.dagit(x.id, [4, 5]) as [number, number]; };
    const partiyiAyir = async (id: number, karar: 'rework' | 'hurda'): Promise<void> => { await t.karar(await t.hataliylaKolsuz(id, 5), karar); };
    test(`${r.ad}: dağıtılan partinin hepsi yeniden hatalı, yine işlenir`, async () => {
      const x = await t.isAc(r, 'ret');
      const [a, b] = await reworkluDagit(x);
      await partiyiAyir(b, 'rework');
      await t.kalaniSay(b, 5); await t.kalaniSay(a, 4);
      await t.bitti(x, { serbest: 9 });
    });
    test(`${r.ad}: dağıtılan parti yeniden dağıtılır`, async () => {
      const x = await t.isAc(r, 'ret');
      const [a, b] = await reworkluDagit(x);
      const [c, d] = await t.dagit(b, [2, 3]) as [number, number];
      await t.kalaniSay(c, 2); await t.kalaniSay(a, 4); await t.kalaniSay(d, 3);
      await t.bitti(x, { serbest: 9 });
    });
    test(`${r.ad}: önce dağıtılır, partinin hepsi yeniden işlenir, parti yeniden dağıtılır`, async () => {
      const x = await t.isAc(r, 'ret');
      const [a, b] = await t.dagit(x.id, [4, 5]) as [number, number];
      await partiyiAyir(b, 'rework');
      await t.say(b, undefined, 5);
      const [c, d] = await t.dagit(b, [2, 3]) as [number, number];
      await t.kalaniSay(c, 2); await t.kalaniSay(d, 3); await t.kalaniSay(a, 4);
      await t.bitti(x, { serbest: 9 });
    });
    for (const k of ['rework', 'hurda'] as const) test(`${r.ad}: dağıtılan partiden iki parça yine hatalı ayrılır, ${k}`, async () => {
      const x = await t.isAc(r, 'ret');
      const [a, b] = await reworkluDagit(x);
      await t.basla(b); await t.sayimYaz(b, 2);
      // Lot akışı açıkken hatalı parça lotu seçilerek ayrılır; burada A dalının hammaddesininki.
      const lot = lotlu ? { refakatPartisiId: (await t.o().sahip.tek<{ r: number }>('SELECT refakat_partisi_id::int AS r FROM stok_parti WHERE uretim_emri_id = $1 AND malzeme_id = $2 ORDER BY id DESC LIMIT 1', [b, x.ham]))!.r } : {};
      const c = await t.istek<{ kayitId: number; hedefEmir: { id: number } }>('operator', 'POST', `/uretim-emirleri/${String(b)}/hatali`, { hurdaNedeniKodu: 'EP-H', adet: 2, ...lot });
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      await t.bitir(b);
      const h = { kayit: c.govde.kayitId, kol: c.govde.hedefEmir.id, kolAcildi: true };
      await t.karar(h, k);
      if (k === 'rework') await t.kalaniSay(h.kol, 2);
      await t.kalaniSay(b, k === 'rework' ? 5 : 3); await t.kalaniSay(a, 4);
      await t.bitti(x, { serbest: k === 'rework' ? 9 : 7 });
    });
    test(`${r.ad}: dağıtılan partinin hepsi ikinci operasyonda hurda olur`, async () => {
      const x = await t.isAc(r, 'ret');
      const [a, b] = await reworkluDagit(x);
      await t.say(b, undefined, 5);
      await partiyiAyir(b, 'hurda');
      await t.kalaniSay(a, 4);
      await t.bitti(x, { serbest: 4 });
    });
  }
});

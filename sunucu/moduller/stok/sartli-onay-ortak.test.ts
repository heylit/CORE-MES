import assert from 'node:assert/strict';
import { test } from 'node:test';
import { emirBaslat, emirDuraklat, emirSayim, kararliSayimiSonuclandir } from '../uretim-emirleri/disari.ts';
import { DUZ, gecKararOrtami, ONCULLU } from './gec-karar-ortak.test.ts';
import type { Is, Rota } from './malzemesiz-ilk-adim-ortak.test.ts';
import { MALZEMESIZ, MALZEMESIZ_ONCULLU } from './sartli-urun-ortak.test.ts';

// 5538: ilk parça onayı yalnız kendi operasyonunundur; önceki operasyonda verilen şartlı kabulü kaldırmaz. Adımlar: +n ilk parça isteyen sayım, n istemeyen,
// -n Düzelt, b-n bekleyenden Düzelt, O onay, R ret, > sonraki operasyona geç (öncekinin kararı verilmeden), O< bir önceki, O<< iki önceki operasyonun onayı.
// Ölçü her adımda: şartlı ile bekleyen ve reddedilen, şartlı kabul edilenden az değildir; şartlı ondan çok değildir. Veriler uydurmadır.
const DIZILER: [string, number, string[]][] = [
  ['onay', 2, ['+1', 'O', '8']], ['ret', 2, ['+1', 'R', '8']], ['onaydan sonra azaltma', 2, ['+1', 'O', '-1', '9']], ['onaydan önce azaltma', 2, ['+1', 'b-1', '+1', 'O', '8']],
  ['ilk sayım 3 adet', 2, ['+3', 'O', '6']], ['ilk sayım 3 adet, biri azalır', 2, ['+3', 'b-1', 'O', '7']], ['ilk sayım 3 adet, onaydan sonra hepsi azalır', 2, ['+3', 'O', '-3', '9']],
  ['hepsi şartlı', 9, ['+1', 'O', '8']], ['hepsi şartlı, hepsi ilk sayımda', 9, ['+9', 'O']], ['bekleyenin üstüne sayım', 2, ['+1', '8', 'O']],
];
const ILERLEYENLER: [string, number, string[]][] = [
  ['parça ilerledikten sonra onay', 2, ['+1', '8', '>', '9', 'O<']], ['parça ürün olduktan sonra onay', 2, ['+3', '6', '>', '9', '>', '9', 'O<<']],
  ['parça ilerledikten sonra ret', 2, ['+1', '8', '>', '9', 'R<']], ['iki operasyonda ilk parça', 2, ['+1', 'O', '8', '>', '+1', 'O', '8']],
];
// OP 30'un onayı parça ürün olduktan sonra gelir, OP 40'ın sayımı azalır: dönen de yeniden sayılan da şartını korur.
const AZALANLAR: [string, number, string[]][] = [
  ['ürün olduktan sonra onay, hepsi azalır', 2, ['+9', '>', '9', 'O<', '-9', '9']], ['ürün olduktan sonra onay, iki kademede azalır', 2, ['+9', '>', '9', 'O<', '-4', '-5', '9']],
  ['bir bölümü ürün olduktan sonra onay, bir bölümü azalır', 5, ['+9', '>', '8', 'O<', '-3', '4']], ['bir bölümü ürün olduktan sonra onay, hepsi azalır', 5, ['+9', '>', '8', 'O<', '-8', '9']],
  ['ilk parça ürün olduktan sonra onay, hepsi azalır', 3, ['+1', '8', '>', '9', 'O<', '-9', '9']],
  ['iki karar bekler, ürün onaylardan önce azalır', 3, ['+1', '8', '>', '+3', 'b-1', 'O<', 'O', '7']], ['iki karar bekler, ürün önceki onaydan sonra azalır', 3, ['+1', '8', '>', '+3', 'O<', 'b-1', 'O', '7']],
  ['iki karar bekler, hepsi bekleyenden azalır', 3, ['+9', '>', '+8', 'b-4', 'O<', 'O', '5']], ['iki karar bekler, önceki onaydan sonra bekleyenden azalır', 3, ['+9', '>', '+8', 'O<', 'b-4', 'O', '5']],
];
// OP 20 ve OP 40 birlikte karar bekler, operasyonlar iç içe sayılır, OP 40 bekleyenden azalır. Şartlı, yazılmamışsa 5. [operasyon, +n / n / b-n / O]
const IC_ICE: [string, [number, string][], number?, { sartli: number; red: number }?][] = [
  ['azalan son sayımdan çok', [[20, '+6'], [20, '3'], [30, '7'], [40, '+4'], [30, '1'], [40, '2'], [40, 'b-2'], [30, '1'], [20, 'O'], [40, 'O']]],
  ['ilk sayımın bir bölümü azalır', [[20, '+6'], [20, '3'], [30, '9'], [40, '+4'], [40, 'b-2'], [20, 'O'], [40, 'O']]],
  ['önceki kararı bekleyen parça da sayılmışken azalır', [[20, '+6'], [20, '3'], [30, '9'], [40, '+4'], [40, '2'], [40, 'b-2'], [20, 'O'], [40, 'O']]],
  ['hepsi bekler, bir bölümü azalır', [[20, '+9'], [30, '9'], [40, '+6'], [40, 'b-2'], [20, 'O'], [40, 'O']]],
  ['önceki kararı bekleyen parça da sayılmışken 3 şartlı', [[20, '+6'], [20, '3'], [30, '9'], [40, '+4'], [40, '2'], [40, 'b-2'], [20, 'O'], [40, 'O']], 3],
  ['önceki kararı bekleyen parça da sayılmışken bekleyenin hepsi azalır', [[20, '+6'], [20, '3'], [30, '9'], [40, '+4'], [40, '2'], [40, 'b-4'], [20, 'O'], [40, 'O']]],
];
// 5558, 5582: bekleyenden parça parça azaltılan sayım. Kararı kalmayan parça bekler kalmaz, şartlısı şartlı döner; azaltıp yeniden sayınca da.
const AZALTMALAR: typeof IC_ICE = [
  ['birer birer hepsi azalır, 1 şartlı', [[20, '+9'], [20, 'b-6'], [20, 'b-1'], [20, 'b-1'], [20, 'b-1']], 1],
  ['birer birer hepsi azalır, 3 şartlı', [[20, '+9'], [20, 'b-6'], [20, 'b-1'], [20, 'b-1'], [20, 'b-1']], 3],
  ['bir bölümü ilerlemişken azalır', [[20, '+9'], [30, '6'], [20, 'b-1'], [20, 'O']], 3],
  ['azaltılıp yeniden sayılır', [[20, '+7'], [20, 'b-4'], [20, 'b-3'], [20, '+1'], [20, 'b-1'], [20, '+2'], [20, '+6'], [20, 'O']], 3],
  ['iki operasyonda azaltılıp yeniden sayılır', [[20, '+9'], [30, '+4'], [30, 'b-3'], [20, 'b-1'], [20, 'b-3'], [20, 'b-4'], [20, '+5'], [20, 'b-4'], [20, 'O'], [30, 'O']], 3],
  ['üç operasyonun kararı beklerken azalır', [[20, '+7'], [30, '+5'], [20, 'b-1'], [30, 'b-4'], [30, '+4'], [20, 'b-1'], [20, 'O'], [20, '3'], [30, '+3'], [40, '+5'], [30, 'O'], [40, 'O']]],
  ['son operasyonda ürün birer birer azalır', [[20, '9'], [30, '9'], [40, '+9'], [40, 'b-6'], [40, 'b-1'], [40, 'b-1'], [40, 'b-1']], 3],
  ['önceki operasyon onaylandıktan sonra birer birer azalır', [[20, '+9'], [30, '+9'], [20, 'O'], [30, 'b-6'], [30, 'b-1'], [30, 'b-1'], [30, 'b-1']], 3],
  ['önceki operasyon reddedildikten sonra azalır', [[20, '+9'], [30, '+9'], [20, 'R'], [30, 'b-6'], [30, 'b-3']], 3, { sartli: 0, red: 9 }],
  ['bir bölümü azaldıktan sonra kalanı reddedilir', [[20, '+9'], [20, 'b-3'], [20, 'R']], 3, { sartli: 3, red: 6 }],
];
// İş şartlı kabulden sonra 4 ve 5 parçalık iki partiye bölünür: [parti, adım], hepsi OP 20'de. Azaltma öteki partinin bekleyenine dokunmaz.
const BOLUNEN_AZALTMALAR: [string, [number, string][]][] = [
  ['tek parti birer birer azalır, sonra sayılır', [[0, '+4'], [0, 'b-1'], [0, 'b-1'], [0, 'b-1'], [0, 'b-1'], [0, '4'], [1, '5']]],
  ['iki parti birlikte beklerken karışık azalır', [[0, '+4'], [1, '+5'], [1, 'b-3'], [0, 'b-2'], [1, 'b-1'], [1, 'b-1'], [0, 'O'], [0, '2'], [1, '5']]],
];
export function sartliOnayDenemeleri(sema: string, lotlu: boolean, bolum: 'yerinde, düz' | 'yerinde, öncüllü' | 'malzemesiz' | 'ilerleyen' | 'iç içe' | 'azaltma' | 'bölünen azaltma'): void {
  const t = gecKararOrtami(sema, lotlu);
  const izlenen = (r: Rota): boolean => r === DUZ || r === ONCULLU;
  const adimi = async (x: Is, op: number): Promise<number> => (await t.o().sahip.tek<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = $2', [x.id, op]))!.id;
  const oku = async (x: Is): Promise<Record<string, number>> => {
    const l = await t.durum(x) as { kart: string; kalite: string; m: number }[], sonuc: Record<string, number> = { serbest: 0, sartli: 0, karar_bekliyor: 0, red: 0 };
    assert.deepEqual(l.filter((s) => s.m < 0), []);
    for (const s of l) sonuc[s.kalite]! += s.kart === 'ürün' ? s.m : s.m / 5;
    return sonuc;
  };
  const okuBolunen = async (x: Is): Promise<Record<string, number>> => {
    const l = await t.o().sahip.sorgu<{ k: string; m: number }>('SELECT kalite_durumu AS k, sum(miktar)::float8 / 5 AS m FROM stok_bakiye WHERE malzeme_id = $1 AND statu_id IS NOT NULL GROUP BY 1', [x.ham]);
    return { serbest: 0, sartli: 0, karar_bekliyor: 0, red: 0, ...Object.fromEntries(l.map((s) => [s.k, s.m])) };
  };
  // S parça, operasyondan bir önce şartlı kabul edilir; 9 parça operasyona gelir.
  const gelsin = async (r: Rota, S: number, yer: number): Promise<Is> => {
    const x = await (izlenen(r) ? t.isAc(r, lotlu ? 'terminal' : 'ret') : t.malzemesizAc(r));
    for (const op of [10, 20, 30].filter((o) => o < yer - 10)) await t.say(x.id, op, 9);
    const [h] = S === 9 ? [await t.hataliylaKolsuz(x.id, 8)] : await t.hataliylaBitir(x.id, 9 - S, S);
    if (S === 9) await t.karar(await t.hatali(x.id, 1), 'sartli_kabul');
    await t.karar(h!, 'sartli_kabul');
    return x;
  };
  const yurut = async (x: Is, S: number, yer: number, dizi: readonly string[]): Promise<void> => {
    let op = yer, onceki = S;
    const ac = async (): Promise<void> => { await t.makineVer(x.id); const ie = await adimi(x, op); await t.tx((db) => emirBaslat(db, t.kim('operator'), x.id, undefined, undefined, ie)); };
    await ac();
    for (const [i, a] of dizi.entries()) {
      const ie = await adimi(x, op);
      if (/^[OR]/.test(a)) {
        const oncesi = a.startsWith('R') && izlenen(x.rota) ? await oku(x) : null, isEmriId = await adimi(x, op - 10 * (a.length - 1));
        await t.tx((db) => kararliSayimiSonuclandir(db, t.yonetici(), x.id, a.startsWith('O') ? 'onay' : 'ret', isEmriId));
        // Reddedilenin kaçının şartlı olduğunu, bekleyenden önce görünen şartlı söyler. Parçası stokta görünmeyen işte sağlam önce sayılır, reddedilen odur.
        if (oncesi !== null) onceki = oncesi['sartli']!;
      } else if (a === '>') { op += 10; await ac(); }
      else {
        await t.tx((db) => emirSayim(db, t.kim('operator'), x.id, { tur: 'saglam', adet: Number(a.replace('b', '')) } as never,
          { isEmriId: ie, ...(a.startsWith('b') ? { kararBekliyor: true } : {}), ilkParca: a.startsWith('+') ? 'gerekli' : 'gerekmez' }));
      }
      const s = await oku(x), ne = `${String(i + 1)}. adım (${a}) ${JSON.stringify(s)}`;
      if (izlenen(x.rota)) assert.ok(s['sartli']! <= onceki && s['sartli']! + s['karar_bekliyor']! >= onceki, ne);
      else assert.ok(s['sartli']! <= onceki, ne);
    }
    const son = await oku(x);
    assert.equal(son['karar_bekliyor'], 0);
    assert.equal(son['sartli'], onceki, JSON.stringify(son));
    assert.equal(son['serbest']! + son['sartli']! + son['red']!, 9);
  };
  if (bolum === 'ilerleyen') {
    for (const r of [DUZ, ONCULLU]) for (const [yer, l] of [[20, ILERLEYENLER], [30, AZALANLAR]] as const) for (const [ad, S, dizi] of l) test(`${r.ad} rota: ${ad}`, async () => { await yurut(await gelsin(r, S, yer), S, yer, dizi); });
    return;
  }
  if (bolum === 'iç içe' || bolum === 'azaltma') {
    for (const r of [DUZ, ONCULLU]) for (const [ad, adimlar, S = 5, son = { sartli: S, red: 0 }] of bolum === 'azaltma' ? AZALTMALAR : IC_ICE) test(`${r.ad} rota, ${bolum === 'azaltma' ? 'bekleyenden azaltma' : 'iki karar iç içe'}: ${ad}`, async () => {
      const x = await gelsin(r, S, 20), acilan = new Set<number>();
      for (const [op, a] of adimlar) {
        const isEmriId = await adimi(x, op);
        if (!acilan.has(op)) { acilan.add(op); await t.makineVer(x.id); await t.tx((db) => emirBaslat(db, t.kim('operator'), x.id, undefined, undefined, isEmriId)); }
        if (/^[OR]$/.test(a)) await t.tx((db) => kararliSayimiSonuclandir(db, t.yonetici(), x.id, a === 'O' ? 'onay' : 'ret', isEmriId));
        else await t.tx((db) => emirSayim(db, t.kim('operator'), x.id, { tur: 'saglam', adet: Number(a.replace('b', '')) } as never,
          { isEmriId, ...(a.startsWith('b') ? { kararBekliyor: true } : {}), ilkParca: a.startsWith('+') ? 'gerekli' : 'gerekmez' }));
        const s = await oku(x);
        assert.ok(s['sartli']! <= S && s['sartli']! + s['karar_bekliyor']! + s['red']! >= S, `OP ${String(op)} ${a} ${JSON.stringify(s)}`);
      }
      assert.deepEqual(await oku(x), { serbest: 9 - son.sartli - son.red, ...son, karar_bekliyor: 0 });
    });
    return;
  }
  if (bolum === 'bölünen azaltma') {
    for (const r of [DUZ, ONCULLU]) for (const S of [2, 5]) for (const [ad, adimlar] of BOLUNEN_AZALTMALAR) test(`${r.ad} rota, bölünen iş, ${String(S)} şartlı: ${ad}`, async () => {
      const x = await gelsin(r, S, 20), bekleyen = [0, 0];
      const { surum } = (await t.o().sahip.tek<{ surum: number }>('SELECT surum FROM uretim_emri WHERE id = $1', [x.id]))!;
      const c = await t.istek<{ altEmirIdleri: number[] }>('yonetici', 'POST', `/adimli-emirler/${String(x.id)}/partilere-dagit`, { surum, partiler: [{ adet: 4 }, { adet: 5 }] });
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      const partiler = await Promise.all(c.govde.altEmirIdleri.map(async (id) => ({ id, isEmriId: await adimi({ ...x, id }, 20), acik: false })));
      for (const [i, a] of adimlar) {
        const { id, isEmriId, acik } = partiler[i]!, oteki = partiler[1 - i]!;
        if (!acik) {
          if (oteki.acik) await t.tx((db) => emirDuraklat(db, t.kim('operator'), oteki.id, undefined, oteki.isEmriId));
          partiler[i]!.acik = true;
          await t.makineVer(id);
          await t.tx((db) => emirBaslat(db, t.kim('operator'), id, undefined, undefined, isEmriId));
        }
        if (a === 'O') await t.tx((db) => kararliSayimiSonuclandir(db, t.yonetici(), id, 'onay', isEmriId));
        else await t.tx((db) => emirSayim(db, t.kim('operator'), id, { tur: 'saglam', adet: Number(a.replace('b', '')) } as never,
          { isEmriId, ...(a.startsWith('b') ? { kararBekliyor: true } : {}), ilkParca: a.startsWith('+') ? 'gerekli' : 'gerekmez' }));
        bekleyen[i] = a === 'O' ? 0 : /^(b|\+)/.test(a) ? bekleyen[i]! + Number(a.replace('b', '')) : bekleyen[i]!;
        const s = await okuBolunen(x), ne = `${String(i + 1)}. parti ${a} ${JSON.stringify(s)}`;
        assert.equal(s['karar_bekliyor'], bekleyen[0]! + bekleyen[1]!, ne);
        assert.ok(s['sartli']! <= S && s['sartli']! + s['karar_bekliyor']! >= S, ne);
      }
      assert.deepEqual(await okuBolunen(x), { serbest: 9 - S, sartli: S, karar_bekliyor: 0, red: 0 });
    });
    return;
  }
  for (const r of bolum === 'yerinde, düz' ? [DUZ] : bolum === 'yerinde, öncüllü' ? [ONCULLU] : [MALZEMESIZ, MALZEMESIZ_ONCULLU]) {
    for (const yer of izlenen(r) ? [20, 40] : [40]) for (const [ad, S, dizi] of DIZILER) test(`${r.ad} rota, OP ${String(yer)}: ${ad}`, async () => { await yurut(await gelsin(r, S, yer), S, yer, dizi); });
  }
  if (bolum !== 'malzemesiz') return;
  test('rastgele: onay, ret ve azaltma karışık; şart yitmez, çoğalmaz', async () => {
    let z = lotlu ? 5538 : 8355;
    const zar = (n: number): number => { z = (Math.imul(z, 1664525) + 1013904223) >>> 0; return Math.floor((z / 2 ** 32) * n); };
    for (let k = 0; k < 8; k += 1) {
      const r = [DUZ, ONCULLU][k % 2]!, S = 1 + zar(4), yer = [20, 40][zar(2)]!, dizi: string[] = [];
      let sayilan = 0, bekleyen = 0;
      for (let i = 0; i < 6; i += 1) {
        const kalan = 9 - sayilan - bekleyen, sec = zar(4);
        if (bekleyen > 0 && sec === 0) { const n = 1 + zar(bekleyen); dizi.push(`b-${String(n)}`); bekleyen -= n; }
        else if (bekleyen > 0 && sec === 1) { dizi.push('O'); sayilan += bekleyen; bekleyen = 0; }
        else if (sayilan > 0 && bekleyen === 0 && sec === 2) { const n = 1 + zar(sayilan); dizi.push(`-${String(n)}`); sayilan -= n; }
        else if (kalan > 0) { const n = 1 + zar(kalan), ilk = sayilan + bekleyen === 0; dizi.push(`${ilk ? '+' : ''}${String(n)}`); if (ilk) bekleyen = n; else sayilan += n; }
      }
      if (bekleyen > 0) dizi.push('O');
      if (9 - sayilan - bekleyen > 0) dizi.push(String(9 - sayilan - bekleyen));
      try { await yurut(await gelsin(r, S, yer), S, yer, dizi); } catch (h) { throw new Error(`${r.ad}, OP ${String(yer)}, ${String(S)} şartlı, ${dizi.join(' ')}: ${(h as Error).message}`); }
    }
  });
}

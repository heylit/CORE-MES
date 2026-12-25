import assert from 'node:assert/strict';
import { before, test } from 'node:test';
import type { DalAdimi, Dizi } from './elle-payi-ortak.test.ts';
import { hataliElleOrtami } from './hatali-parca-elle-ortak.test.ts';

// 5153: bütün parçalar sayıldıktan sonra girilen hurda sayılmış parçadan düşer (4865). Sağlam sonradan azaltılınca stok, önce sağlamı azaltıp
// sonra hurdayı girmekle aynı olur. Karşılaştırma aynı veritabanında, aynı kurulumlu ayrı işlerle yapılır.
export type Girdi = readonly [adet: number, tur?: 'hurda', parti?: 1];
const h = 'hurda' as const;
export const GRUPLAR: Record<string, { dogru: readonly Girdi[]; oteki: Record<string, readonly Girdi[]> }> = {
  'bir parça': { dogru: [[-1], [1, h]], oteki: {
    'önce hurda': [[1, h], [-1]], 'düzeltme yinelenir': [[1, h], [-1], [1], [-1]], 'hurdanın biri geri alınır': [[1, h], [1, h], [-1, h], [-1]] } },
  'iki parça': { dogru: [[-2], [2, h]], oteki: {
    'birden': [[2, h], [-2]], 'birer birer': [[2, h], [-1], [-1]], 'hurdanın yarısı gelenden': [[-1], [2, h], [-1]] } },
  'hurda da geri alınır': { dogru: [], oteki: {
    'önce hurda, sonra sağlam düzelir': [[1, h], [-1], [-1, h], [1]], 'önce sağlam, sonra hurda düzelir': [[1, h], [-1], [1], [-1, h]], 'azaltmadan geri alınır': [[1, h], [-1, h]] } },
};
const dalli: DalAdimi[] = [
  { op: 5, dal: 'B', oncul: [], ikinci: '2' }, { op: 10, dal: 'A', oncul: [], ham: '6', carpan: 3 }, { op: 12, dal: 'A', oncul: [10], carpan: 3 }, { op: 30, oncul: [5, 12] }];
export interface Durum { rota: 'düz' | 'dallı' | 'partili'; op: number; elle: number; gruplar: readonly string[] }

export function hurdaAzaltmaOrtami(ad: string) {
  const t = hataliElleOrtami(ad);
  const { kanalSec, o, kur, dagit, verildi, uyarilar, sayimYaz, basla, bitir, say } = t;
  before(() => { kanalSec('terminal'); });
  const hal = async (k: Dizi): Promise<string[]> => (await o().sahip.sorgu<{ k: boolean; op: string | null; m: number; ham: boolean }>(
    `SELECT b.malzeme_id = $1 AS ham, b.malzeme_id IN ($1, $2) AS k, split_part(s.kaynak_adim, '-o', 2) AS op, sum(b.miktar)::float8 AS m
       FROM stok_bakiye b LEFT JOIN recete_rota_statu s ON s.id = b.statu_id WHERE b.konum_id = $3 AND b.miktar <> 0
      GROUP BY 1, 2, 3, sign(b.miktar) ORDER BY 1 DESC, 2 DESC, 3 NULLS FIRST, 4`, [k.ham, k.ikinci, k.konum])).map((x) => `${x.ham ? 'ham' : x.k ? 'ikinci' : 'ürün'}${x.op === null ? '' : ` OP ${x.op}`}: ${x.m}`);
  // Hedef adıma kadar her adım tam sayılır; dizi hedef adımda, payını saymış ilk işte koşar. sonra: iş biter, kalan adımlar sayılır.
  const kos = async (d: Durum, dizi: readonly Girdi[]): Promise<{ hemen: string[]; sonra: string[] }> => {
    const duz = d.rota === 'düz', oplar = duz ? [10, 20, 30] : [12, 30];
    const k = await (duz ? kur() : kur({ adimlar: dalli, adet: 3, stok: '18' }));
    if (d.elle > 0) await verildi(k, String(d.elle));
    if (!duz) { await say(k.id, 3, 0, 5); await say(k.id, 9, 0, 10); }
    const isler = d.rota === 'partili' ? await dagit(k.id, [2, 1]) : [k.id];
    const pay = (op: number, i: number): number => (duz ? 9 : (d.rota === 'partili' ? [2, 1][i]! : 3) * (op === 12 ? 3 : 1));
    const net = dizi.reduce((n, [adet, tur]) => (tur === undefined ? n + adet : n), 0);
    let hemen: string[] = [];
    for (const op of oplar) {
      for (const [i, id] of isler.entries()) {
        // Ara adımda eksilen her üç parça bir mamulü düşürür; dallı işte sonraki adım kalan tam mamul kadar sayılır.
        const eksik = op > d.op && i === 0 ? (duz ? -net : Math.ceil(-net / 3)) : 0;
        const n = pay(op, i) - eksik;
        await basla(id, op);
        if (n > 1) await sayimYaz(id, n - 1);
      }
      if (op === d.op) {
        uyarilar.splice(0);
        for (const [adet, tur, parti] of dizi) await sayimYaz(isler[parti ?? 0]!, adet, tur ?? 'saglam');
        hemen = await hal(k);
      }
      for (const id of isler) await bitir(id);
    }
    return { hemen, sonra: await hal(k) };
  };
  const dene = (durumlar: readonly Durum[]): void => {
    for (const d of durumlar) for (const grup of d.gruplar) test(`${d.rota} rota, OP ${d.op}${d.elle > 0 ? `, elle ${d.elle} kg` : ''}, ${grup}`, async () => {
      const g = GRUPLAR[grup]!;
      const dogru = await kos(d, g.dogru);
      for (const [sira, dizi] of Object.entries(g.oteki)) {
        const s = await kos(d, dizi);
        // Bir kısmı elle verilmişken hammaddenin hangi parçada düşüldüğü sıraya bağlıdır; iş bitince eşittir.
        if (d.elle === 0) assert.deepEqual(s.hemen, dogru.hemen, `${sira}: düzeltmeden hemen sonra`);
        assert.deepEqual(s.sonra, dogru.sonra, `${sira}: iş bitince`);
      }
    });
  };
  return { ...t, hal, kos, dene };
}

// 5830'un ortak kurulumu: alt işin 6 parçasının bir bölümü ilk parça kararını bekler; adımlar kısa yazılır. Veriler uydurmadır (ORN-).
// A: alt işin, U: üst işin kararı. G: parça kendi kalitesiyle üst istasyona işsiz gider. s: istasyona iş partisi olmayan sağlam gelir. u10+6 sayım,
// u10?6 ilk parça bekleyen sayım, h10+1 hurda, dk dakikalık iş. hal: ürün ya da işlenen parça serbest/şartlı/bekler/red; e: lotsuz eksi, d: işlenmemiş duran.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { before } from 'node:test';
import { sayimGovdesi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { emirSayim, operatorTerminaliyle } from '../uretim-emirleri/disari.ts';
import { type Cift, altParcaOrtami } from './alt-parca-ortak.test.ts';
import { partiKaliteDurumuYap } from './disari.ts';
import { donenlerinEksisiniKapat } from './servis/teslim.ts';

export function kararliAltParcaOrtami(onek: string) {
  const t = altParcaOrtami(onek);
  let hurdaNedeniId = 0;
  before(async () => { hurdaNedeniId = await t.ekle("INSERT INTO hurda_nedeni (kod, ad, sira) VALUES ('ORN-HN30', 'Örnek neden', 996) RETURNING id"); });
  const gonder = (c: Cift, kalite: string, miktar: number, uretimEmriId: number | null, hedef: object) => t.istek<{ teslim: { id: number; surum: number } }>('yonetici', 'POST', '/stok/teslimler/gonder', {
    malzemeId: c.alt.urun, miktar: String(miktar), statuId: null, kaliteDurumu: kalite, partiId: c.alt.parti, kaynak: { konumId: c.alt.konum }, hedef, uretimEmriId, kartOnayi: true, not: null, kaynakKimligi: randomUUID() });
  const teslimAl = async (r: Awaited<ReturnType<typeof gonder>>, miktar: number): Promise<void> => {
    assert.equal(r.durum, 200, JSON.stringify(r.govde));
    await t.olur(t.istek('yonetici', 'POST', `/stok/teslimler/${String(r.govde.teslim.id)}/teslim-al`, { surum: r.govde.teslim.surum, alinan: String(miktar) }));
  };
  const kur = async (lotlu: boolean, saglam: number, g: Parameters<typeof t.kur>[1] = {}): Promise<Cift> => {
    const c = await t.kur(lotlu, { uretilen: 1, adet: 12, ...g });
    if (saglam === 0) for (const op of [20, 10]) await t.adimaSay(c.alt.is, op, -1);
    await t.adimaSay(c.alt.is, 10, 6 - saglam, true);
    await t.adimaSay(c.alt.is, 20, 6 - saglam);
    for (const op of [10, 20, 30].slice(0, g.opler ?? 3)) await t.adimaBasla(c.ust.is, op);
    return c;
  };
  const duran = (c: Cift): Promise<{ kalite: string; miktar: number }[]> => t.sql(
    "SELECT kalite_durumu AS kalite, miktar::float AS miktar FROM stok_bakiye WHERE parti_id = $1 AND malzeme_id = $2 AND statu_id IS NULL AND konum_id = $3 AND miktar > 0", [c.alt.parti, c.alt.urun, c.alt.konum]);
  const hal = async (c: Cift): Promise<string> => {
    const l = await t.sql<{ kalite: string; isl: number; eksi: number; ham: number }>(
      `SELECT kalite_durumu AS kalite, COALESCE(sum(miktar) FILTER (WHERE malzeme_id = $2 OR statu_id IS NOT NULL), 0)::float AS isl, COALESCE(-sum(miktar) FILTER (WHERE miktar < 0), 0)::float AS eksi,
              COALESCE(sum(miktar) FILTER (WHERE malzeme_id = $1 AND statu_id IS NULL AND miktar > 0), 0)::float AS ham FROM stok_bakiye WHERE malzeme_id IN ($1, $2) GROUP BY 1`, [c.alt.urun, c.ust.mamul]);
    const isl = (q: string): number => l.find((x) => x.kalite === q)?.isl ?? 0, topla = (f: (x: (typeof l)[number]) => number): number => l.reduce((n, x) => n + f(x), 0);
    return `${String(isl('serbest'))}/${String(isl('sartli'))}/${String(isl('karar_bekliyor'))}/${String(isl('red'))} e${String(topla((x) => x.eksi))} d${String(topla((x) => x.ham))}`;
  };
  const adim = async (c: Cift, o: string): Promise<void> => {
    if (o === 'G') { for (const d of await duran(c)) await teslimAl(await gonder(c, d.kalite, d.miktar, null, { istasyonId: c.ust.yer.id }), d.miktar); return; }
    if (o === 'dk') { await t.tx((db) => donenlerinEksisiniKapat(db)); return; }
    if (o === 'Asartli') {
      const kisi = (await t.kisi('yonetici')).id;
      await t.tx((db) => partiKaliteDurumuYap(db, kisi, { partiId: c.alt.parti, hedef: 'sartli', aciklama: 'ORN karar', satirlar: [{ konumId: c.alt.konum, statuId: null, kaliteDurumu: 'karar_bekliyor', miktar: '6' }] }));
      return;
    }
    if (o[0] === 'A' || o[0] === 'U') { await t.kararVer(o[0] === 'A' ? c.alt.is : c.ust.is, 10, o.slice(1) as 'onay' | 'ret'); return; }
    const [, ne, op, isaret, sayi] = /^([shu])(\d*)([+?-])(\d+)$/.exec(o)!, adet = Number(sayi) * (isaret === '-' ? -1 : 1);
    if (ne === 's') await t.olur(t.istek('yonetici', 'POST', '/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId: c.alt.urun, miktar: sayi, konumId: c.ust.yer.konum }] }));
    else if (ne === 'u') await t.adimaSay(c.ust.is, Number(op), adet, isaret === '?');
    else {
      const operator = await t.kisi('operator'), isEmriId = await t.isEmriNo(c.ust.is.id, Number(op));
      await t.tx((db) => operatorTerminaliyle(db, () => emirSayim(db, operator, c.ust.is.id, sayimGovdesi.parse({ tur: 'hurda', adet, hurdaNedeniId }), { ilkParca: 'gerekmez', isEmriId })));
    }
  };
  return { ...t, temelKur: t.kur, adim, duran, gonder, hal, kur, teslimAl };
}

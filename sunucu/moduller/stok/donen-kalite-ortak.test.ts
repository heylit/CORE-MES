import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { KaliteDurumu } from '#paylasilan/sozlesme/stok.ts';
import { sayimGovdesi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { emirSayim, kararliSayimiSonuclandir } from '../uretim-emirleri/disari.ts';
import { donenParcaOrtami } from './donen-parca-ortak.test.ts';
import { type EtkilenenSecim, type EtkilenenSoru, ilkSatirlar } from './etkilenen-cevap-ortak.test.ts';
import type { Emir } from './sartli-fason-ortak.test.ts';

// Kalite kararını almış fason dönüşünün son adımda karar beklerken sayılması, azaltılması ve karara bağlanması (5420, 5422). Veriler uydurmadır (ORN-).
export type Yer = 'istasyon' | 'kabul' | 'oda';
// Konum türü (son adımın statüsündeyse *) ve kalite: adet.
export type Hal = Record<string, number>;
export type Islem = readonly [adet: number, bekler?: 'B'] | 'onay' | 'ret';
export type DonenAdetler = Partial<Record<'serbest' | 'sartli' | 'red', number>>;
export function donenKaliteOrtami(sema: string) {
  const ortam = donenParcaOrtami(sema);
  const { o, istek, kisi, olur, denge, oda, gonder, kabul, tekFason, sonIstasyon, ekle } = ortam;

  const hal = async (e: Emir): Promise<Hal> => Object.fromEntries((await o().vt.sorgu<{ x: string; m: string }>(
    `WITH RECURSIVE aile(id) AS (SELECT $2::int UNION SELECT u.id FROM uretim_emri u JOIN aile ON u.ust_emir_id = aile.id)
     SELECT k.tur || CASE WHEN b.statu_id IS NULL THEN '' ELSE '*' END || ' ' || b.kalite_durumu AS x, sum(b.miktar)::text AS m
       FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id JOIN stok_parti p ON p.id = b.parti_id
      WHERE b.malzeme_id = $1 AND p.uretim_emri_id IN (SELECT id FROM aile) GROUP BY 1 HAVING sum(b.miktar) <> 0`, [e.malzeme, e.id])).map((r) => [r.x, Number(r.m)]));
  const say = async (e: Pick<Emir, 'id'>, adet: number, kararBekliyor = false): Promise<void> => {
    const op = await kisi('operator');
    await o().vt.tx((db) => emirSayim(db, op, e.id, sayimGovdesi.parse({ tur: 'saglam', adet }), { ilkParca: 'gerekmez', kararBekliyor }));
  };
  const karar = async (e: Pick<Emir, 'id'>, k: 'onay' | 'ret'): Promise<void> => { const y = await kisi('yonetici'); await o().vt.tx((db) => kararliSayimiSonuclandir(db, y.id, e.id, k)); };
  const isle = async (e: Emir, i: Islem): Promise<Hal> => {
    if (typeof i === 'string') await karar(e, i);
    else await say(e, i[0], i[1] === 'B');
    await denge();
    return hal(e);
  };
  const teslim = async (e: Emir, kaliteDurumu: KaliteDurumu, hedef: { konumId: number } | { istasyonId: number }, adet: number): Promise<void> => {
    const kaynak = await ekle("SELECT b.konum_id AS id FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id WHERE b.malzeme_id = $1 AND b.parti_id = $2 AND k.tur = 'kabul' AND b.miktar > 0 AND b.kalite_durumu = $3", [e.malzeme, e.parti, kaliteDurumu]);
    const g = await istek<{ teslim: { id: number; surum: number } }>('yonetici', 'POST', '/stok/teslimler/gonder', {
      malzemeId: e.malzeme, miktar: String(adet), statuId: null, partiId: e.parti, kaliteDurumu, kaynak: { konumId: kaynak }, hedef, uretimEmriId: e.id, kartOnayi: true, not: null, kaynakKimligi: randomUUID(),
    });
    assert.equal(g.durum, 200, JSON.stringify(g.govde));
    await olur(istek('alan', 'POST', `/stok/teslimler/${String(g.govde.teslim.id)}/teslim-al`, { surum: g.govde.teslim.surum, alinan: String(adet) }));
  };
  // Dönüş kalite kararını almış, parça istenen yerde. Başka işlerin parçası ayrılana karışmasın diye her iş kendi lotunda okunur.
  const donmus = async (adetler: DonenAdetler, yer: Yer): Promise<Emir> => {
    const e = await tekFason('karantina');
    await gonder(e.id, e.op20, 10);
    await olur(kabul(e, e.op20, 10));
    await olur(istek('kalite', 'POST', `/kalite-merkezi/giris/fason/${String(e.op20)}/karar`, adetler));
    if (yer !== 'kabul') {
      const hedef = yer === 'oda' ? { konumId: await oda() } : { istasyonId: (await sonIstasyon(e)).istasyon };
      for (const kalite of ['sartli', 'serbest'] as const) if ((adetler[kalite] ?? 0) > 0) await teslim(e, kalite, hedef, adetler[kalite]!);
    }
    return e;
  };
  // Kapanan uygunsuzluk parçayı kırmızıdan önceki hâline döndürür (5383); ilk parça kararı bekleyen yeniden bekler.
  const ncrler = new Map<string, { govde: Record<string, unknown>; surum: number }>();
  const ncrAc = async (e: Emir, g: { miktar?: number; isli?: boolean } = {}): Promise<string> => {
    const no = `ORN-${randomUUID().slice(0, 8)}`;
    const { lot, emir } = (await o().vt.tek<{ lot: string; emir: string }>('SELECT p.lot_no AS lot, e.emir_no AS emir FROM stok_parti p, uretim_emri e WHERE p.id = $1 AND e.id = $2', [e.parti, e.id]))!;
    const govde = { no, durum: 'Açık', lot, emir: g.isli === false ? '' : emir, ...(g.miktar === undefined ? {} : { miktar: g.miktar }) };
    const yaz = (etkilenenParcalar?: EtkilenenSecim) => istek<{ surum: number; ayrinti?: { etkilenenParcalar?: EtkilenenSoru } }>('yonetici', 'POST', `/kalite-merkezi/kayitlar/ncr/${no}/yaz`, { govde, surum: null, ...(etkilenenParcalar === undefined ? {} : { etkilenenParcalar }) });
    let c = await yaz();
    const soru = c.govde.ayrinti?.etkilenenParcalar;
    if (soru !== undefined) c = await yaz(ilkSatirlar(soru));
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    ncrler.set(no, { govde, surum: c.govde.surum });
    return no;
  };
  const ncrKapat = async (no: string): Promise<void> => {
    const { partiler } = (await istek<{ partiler: { partiId: number; redMiktar: string }[] }>('yonetici', 'GET', `/kalite-merkezi/ncr/${no}/karantina-partileri`)).govde;
    const { govde, surum: s } = ncrler.get(no)!;
    await olur(istek('yonetici', 'POST', `/kalite-merkezi/kayitlar/ncr/${no}/onayla`, {
      govde: { ...govde, durum: 'Kapalı', mrb: 'Tamir (müşteri onaylı)', mrbGerekce: 'ORN' }, surum: s, serbestMiktarlar: partiler.map((p) => ({ partiId: p.partiId, miktar: p.redMiktar })),
    }));
  };
  const sira = async (e: Emir, adimlar: readonly (readonly [Islem, Hal])[]): Promise<void> => {
    for (const [i, beklenen] of adimlar) assert.deepEqual(await isle(e, i), beklenen, JSON.stringify(i));
  };
  return { ...ortam, hal, say, karar, isle, teslim, donmus, ncrAc, ncrKapat, sira };
}

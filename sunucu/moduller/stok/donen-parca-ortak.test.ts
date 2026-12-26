import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { sayimGovdesi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { emirBaslat, emirBitir, emirSayim } from '../uretim-emirleri/disari.ts';
import { sartliFasonOrtami, type Cevap, type Emir } from './sartli-fason-ortak.test.ts';

// Girdisiz rotada fasona giden, dönen, bölünen ve son adımda sayılan işin ortak kurulumu (5231, 5235). Veriler uydurmadır (ORN-).
export type Kol = Emir & { adet: number };
export type Model = 'rota' | 'karantina';
export function donenParcaOrtami(sema: string) {
  const ortam = sartliFasonOrtami(sema);
  const { o, ekle, istek, kisi, uretilen, firma, olur, hizmetSiparisi } = ortam;
  const surum = async (id: number): Promise<number> => (await o().sahip.tek<{ surum: number }>('SELECT surum FROM uretim_emri WHERE id = $1', [id]))!.surum;
  const gonder = async (id: number, isEmriId: number, adet: number, tasinamayan = 0): Promise<number> => {
    const c = await istek<{ tasinamayan: number | null; hareketId: number }>('yonetici', 'POST', `/adimli-emirler/${String(id)}/is-emirleri/${String(isEmriId)}/fason-gidis`, { adet });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.equal(c.govde.tasinamayan ?? 0, tasinamayan);
    return c.govde.hareketId;
  };
  const kabul = async (e: Emir, isEmriId: number, adet: number, ek: object = {}): Promise<Cevap> => istek('yonetici', 'POST', '/stok/mal-kabul', {
    tur: 'satin_alma', satirlar: [{ malzemeId: e.malzeme, miktar: String(adet), siparisSatirId: await hizmetSiparisi(), fasonIsi: { isEmriId, ...ek } }],
  });
  const don = async (e: Emir, isEmriId: number, adet: number, model: 'rota' | 'karantina' = 'rota'): Promise<void> => {
    await olur(kabul(e, isEmriId, adet));
    if (model === 'karantina') await olur(istek('kalite', 'POST', `/kalite-merkezi/giris/fason/${String(isEmriId)}/karar`, { serbest: adet }));
  };
  const git = async (e: Emir, isEmriId: number, adet: number, model: 'rota' | 'karantina' = 'rota'): Promise<void> => { await gonder(e.id, isEmriId, adet); await don(e, isEmriId, adet, model); };
  // GKK'sız adım elle tamamlanır; karantinada kalite kararı tamamlar. Biten adım bölünen kollara geçmez.
  const bitir = async (e: Emir, isEmriId: number, model: 'rota' | 'karantina' = 'rota'): Promise<void> => {
    if (model === 'rota') await olur(istek('yonetici', 'POST', `/adimli-emirler/${String(e.id)}/is-emirleri/${String(isEmriId)}/fason-tamamla`, {}));
  };
  // Kabuldeki parça işin adıyla rafa ya da istasyona gönderilir, teslim alınır.
  const teslimEt = async (e: Emir, hedef: { konumId: number } | { istasyonId: number }, adet: number): Promise<void> => {
    const y = (await o().sahip.tek<{ id: number; statu: number | null }>("SELECT konum_id AS id, statu_id AS statu FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id WHERE b.malzeme_id = $1 AND b.parti_id = $2 AND k.tur = 'kabul' AND b.miktar > 0", [e.malzeme, e.parti]))!;
    const g = await istek<{ teslim: { id: number; surum: number } }>('yonetici', 'POST', '/stok/teslimler/gonder', {
      malzemeId: e.malzeme, miktar: String(adet * e.birim), statuId: y.statu, partiId: e.parti, kaliteDurumu: 'serbest', kaynak: { konumId: y.id }, hedef, uretimEmriId: e.id, kartOnayi: true, not: null, kaynakKimligi: randomUUID(),
    });
    assert.equal(g.durum, 200, JSON.stringify(g.govde));
    await olur(istek('alan', 'POST', `/stok/teslimler/${String(g.govde.teslim.id)}/teslim-al`, { surum: g.govde.teslim.surum, alinan: String(adet * e.birim) }));
  };
  const rafa = (e: Emir, konumId: number, adet: number): Promise<void> => teslimEt(e, { konumId }, adet);
  // Bir fasonlu iş: OP 10 istasyon, OP 20 fason, OP 30 (son) istasyon.
  const tekFason = async (model: Model, ara = false): Promise<Emir> => uretilen({ rota: 'girdisiz', model, firma: await firma(), ...(ara ? { araAdim: true as const } : {}) }, 10, 0);
  const parti = async (e: Emir, id: number, adet: number): Promise<Kol> => ({ ...e, id, op20: (await o().sahip.tek<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = 20', [id]))?.id ?? 0, adet });
  const bolunmus = async (e: Emir, adetler: number[]): Promise<Kol[]> => {
    const c = await istek<{ altEmirIdleri: number[] }>('yonetici', 'POST', `/adimli-emirler/${String(e.id)}/partilere-dagit`, { surum: await surum(e.id), partiler: adetler.map((adet) => ({ adet })) });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return Promise.all(c.govde.altEmirIdleri.map((id, i) => parti(e, id, adetler[i]!)));
  };
  const donmus = async (k: Emir, adet: number, model: Model): Promise<void> => { await git(k, k.op20, adet, model); await bitir(k, k.op20, model); };
  const sonIstasyon = async (k: Emir, op = 30): Promise<{ konum: number; istasyon: number }> => (await o().sahip.tek<{ konum: number; istasyon: number }>(
    `SELECT k.id AS konum, m.istasyon_id AS istasyon FROM uretim_emirleri_is_emri i JOIN makine m ON m.id = i.makine_id JOIN stok_konum k ON k.istasyon_id = m.istasyon_id WHERE i.uretim_emri_id = $1 AND i.op_no = $2`, [k.id, op]))!;
  const istasyona = async (k: Emir, adet: number, op = 30): Promise<void> => teslimEt(k, { istasyonId: (await sonIstasyon(k, op)).istasyon }, adet);
  // Partiler aynı anda çalışsın diye son adım aynı istasyonun kendi tezgahına alınır.
  const ayriTezgah = async (k: Emir): Promise<void> => {
    const { istasyon } = await sonIstasyon(k);
    const makine = await ekle('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $1, $2) RETURNING id', [`SDA${String(k.id)}`, istasyon]);
    await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET makine_id = $2 WHERE uretim_emri_id = $1 AND op_no = 30', [k.id, makine]);
  };
  const baslat = async (k: Emir): Promise<void> => { const op = await kisi('operator'); await o().vt.tx((db) => emirBaslat(db, op, k.id)); };
  const say = async (k: Emir, adet: number, tur: 'saglam' | 'hurda' = 'saglam'): Promise<string | null> => { const op = await kisi('operator'); const govde = sayimGovdesi.parse({ tur, adet, ...(tur === 'hurda' ? { hurdaNedeniId: await ekle("SELECT id FROM hurda_nedeni WHERE kod = 'ORN-HN'") } : {}) }); return (await o().vt.tx((db) => emirSayim(db, op, k.id, govde, { ilkParca: 'gerekmez' }))).uyari ?? null; };
  const kapat = async (k: Emir): Promise<void> => { const op = await kisi('operator'); await o().vt.tx((db) => emirBitir(db, op, k.id, undefined)); };
  const sayKapat = async (k: Emir, adet: number): Promise<void> => { await baslat(k); await say(k, adet); await kapat(k); };
  // Ailenin ürününün stoktaki toplamı, konum başına.
  const stokta = async (e: Emir): Promise<Record<string, number>> => Object.fromEntries((await o().vt.sorgu<{ tur: string; m: string }>(
    `SELECT k.tur, sum(b.miktar)::text AS m FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id JOIN stok_parti p ON p.id = b.parti_id JOIN uretim_emri e ON e.id = p.uretim_emri_id
      WHERE b.malzeme_id = $1 AND (e.id = $2 OR e.ust_emir_id = $2 OR e.ust_emir_id IN (SELECT id FROM uretim_emri WHERE ust_emir_id = $2)) GROUP BY 1 HAVING sum(b.miktar) <> 0`, [e.malzeme, e.id])).map((x) => [x.tur, Number(x.m)]));

  const toplam = async (e: Emir): Promise<number> => Object.values(await stokta(e)).reduce((t, x) => t + x, 0);
  const kabulKonumu = (): Promise<number> => ekle("SELECT id FROM stok_konum WHERE kod = 'KABUL'");
  // Teslimi yola çıkarır; dönen işlev teslim alır.
  const yolla = async (e: Emir, konumId: number, hedef: { konumId: number } | { istasyonId: number }, adet: number): Promise<() => Promise<void>> => {
    const g = await istek<{ teslim: { id: number; surum: number } }>('yonetici', 'POST', '/stok/teslimler/gonder', {
      malzemeId: e.malzeme, miktar: String(adet), statuId: null, partiId: e.parti, kaliteDurumu: 'serbest', kaynak: { konumId }, hedef, uretimEmriId: e.id, kartOnayi: true, not: null, kaynakKimligi: randomUUID(),
    });
    assert.equal(g.durum, 200, JSON.stringify(g.govde));
    return () => olur(istek('alan', 'POST', `/stok/teslimler/${String(g.govde.teslim.id)}/teslim-al`, { surum: g.govde.teslim.surum, alinan: String(adet) }));
  };
  return { ...ortam, surum, gonder, kabul, don, git, bitir, teslimEt, rafa, tekFason, parti, bolunmus, donmus, sonIstasyon, istasyona, ayriTezgah, baslat, say, kapat, sayKapat, stokta, toplam, kabulKonumu, yolla };
}

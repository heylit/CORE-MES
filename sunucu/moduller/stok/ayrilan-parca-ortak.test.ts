// 4883 ve 4982'nin ortak kurulumu: sayının istasyondan ayrılmış parçanın altına indirilmesi (ayrilan-parca, onceki-istasyondan-alinan).
import assert from 'node:assert/strict';
import { sayimGovdesi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { emirSayim, operatorTerminaliyle } from '../uretim-emirleri/disari.ts';
import { kararEksisiOrtami, type Emir, type Yer } from './karar-eksisi-ortak.test.ts';

// describe içinde bir kez çağrılır.
export function ayrilanParcaOrtami(onek: string) {
  const t = kararEksisiOrtami(onek);
  const { yer, basla, denge, emirAc, gonder, hareketleri, istek, kisi, o, say, statu, tx } = t;
  const dus = async (id: number, adet: number): Promise<void> => {
    const op = await kisi('operator');
    await tx((db) => operatorTerminaliyle(db, () => emirSayim(db, op, id, sayimGovdesi.parse({ tur: 'saglam', adet: -adet }), { ilkParca: 'gerekmez' })));
  };
  // İstasyondaki [hammadde, OP 10 işlenmiş] ve OP 10'un her yerdeki toplamı.
  const eldeki = async (e: Emir, konum = e.ist.konum) => {
    const s = await o().vt.tek<{ h: number; i: number; t: number }>(
      `SELECT COALESCE(sum(miktar) FILTER (WHERE konum_id = $2 AND statu_id IS NULL), 0)::float AS h, COALESCE(sum(miktar) FILTER (WHERE konum_id = $2 AND statu_id = $3), 0)::float AS i,
              COALESCE(sum(miktar) FILTER (WHERE statu_id = $3), 0)::float AS t FROM stok_bakiye WHERE malzeme_id = $1`, [yer.hm, konum, statu.get(10)]);
    return [s!.h, s!.i, s!.t];
  };
  const sayimi = async (id: number, op: number): Promise<number> => (await o().vt.tek<{ n: number }>(
    `SELECT COALESCE(sum(k.adet), 0)::int AS n FROM uretim_sayimi k JOIN uretim_emirleri_is_emri i ON i.id = k.is_emri_id WHERE i.uretim_emri_id = $1 AND i.op_no = $2 AND k.tur = 'saglam'`, [id, op]))!.n;
  // Ret bütündür: stok, ayrılan, hareket, sayım, çalışma ve olay kaydı aynı kalır.
  const redde = async (id: number, adet: number, ileti: RegExp): Promise<void> => {
    const oku = async () => [await denge(), (await hareketleri([id])).length, await o().vt.tek(
      `SELECT (SELECT count(*) FROM uretim_sayimi WHERE emir_id = $1)::int AS sayim, (SELECT row_to_json(e)::text FROM uretim_emri e WHERE e.id = $1) AS emir,
              (SELECT string_agg(row_to_json(i)::text, ',' ORDER BY i.id) FROM uretim_emirleri_is_emri i WHERE i.uretim_emri_id = $1) AS adimlar,
              (SELECT count(*) FROM denetim_kaydi)::int AS denetim, (SELECT count(*) FROM bildirim_kaydi)::int AS bildirim`, [id])];
    const once = await oku();
    await assert.rejects(dus(id, adet), (x: Error) => { assert.match(x.message, ileti); return true; });
    assert.deepEqual(await oku(), once);
  };
  const sayili = async (adet: number, g: { ist?: Yer; birim?: string; parti?: number } = {}): Promise<Emir> => { const e = await emirAc(10, g); await basla(e.id); await say(e.id, adet); return e; };
  const hal20 = async (konum: number): Promise<number> => (await o().vt.tek<{ m: number }>(
    'SELECT COALESCE(sum(miktar), 0)::float AS m FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2 AND statu_id = $3', [yer.hm, konum, statu.get(20)]))!.m;
  // Ofis düzeltmesi: bitmiş adımın sayımı `adet` kadar azaltılır.
  const ofis = async (id: number, op: number, adet: number) => {
    const k = (await o().vt.tek<{ id: number; adet: number }>(`SELECT k.id, k.adet FROM uretim_sayimi k JOIN uretim_emirleri_is_emri i ON i.id = k.is_emri_id
      WHERE i.uretim_emri_id = $1 AND i.op_no = $2 AND k.adet > 0 ORDER BY k.id LIMIT 1`, [id, op]))!;
    return istek<{ mesaj?: string }>('yonetici', 'POST', `/adimli-emirler/${String(id)}/elle-duzeltme`, { sayimId: k.id, adet: k.adet - adet, hurdaNedeniId: null, neden: 'ORN düzeltme' });
  };
  const urunGonder = (e: Emir, miktar: number) => gonder({ ...e, ist: yer.freze }, miktar, { statuId: statu.get(20)!, hedef: { istasyonId: yer.depo.id } });
  return { ...t, dus, eldeki, hal20, ofis, redde, sayili, sayimi, urunGonder };
}

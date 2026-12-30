// 5459 dilim 2B testlerinin (musteri-partisi*) ortak kurulumu: hem bizim hem müşterinin malı olabilen kart, iki müşteri ve işleri. Veriler
// uydurmadır (ORN-).
import type { Emir } from './karar-eksisi-ortak.test.ts';
import { baskaIsOrtami, type Istek } from './baska-is-hammaddesi-ortak.test.ts';
import type { MalKabulCevabi } from '#paylasilan/sozlesme/stok.ts';
import { kullanilabilirStatu } from './servis/rezerve.ts';

export function musteriPartisiOrtami(onek: string) {
  const ortam = baskaIsOrtami(onek);
  const { isler, istek, kisiler, o, olur, tx, yer } = ortam;
  let sira = 0;
  const firma = async (tur = 'musteri'): Promise<number> => (await o().sahip.tek<{ id: number }>(
    'INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id) VALUES ($1, $3, $2) RETURNING id', [`ORN Müşteri ${String(sira += 1)}`, kisiler.get('yonetici'), tur]))!.id;
  const musterisi = async (e: Emir, firmaId: number | null): Promise<void> => {
    const p = (await o().sahip.tek<{ id: number }>('INSERT INTO projeler_proje (kod, ad, firma_id, olusturan_id) VALUES ($1, $1, $2, $3) RETURNING id', [`ORN.MP${String(sira += 1)}`, firmaId, kisiler.get('yonetici')]))!.id;
    await o().sahip.sorgu('UPDATE uretim_emri SET proje_id = $2, siparis_satiri_id = NULL WHERE id = $1', [e.id, p]);
  };
  const kart = (firmaId: number | null, tedarik: string[]) => o().sahip.sorgu(
    `UPDATE malzeme_katalog_karti SET sahip_firma_id = $2, kayit = jsonb_set(kayit, '{g}', COALESCE(kayit -> 'g', '{}'::jsonb) || jsonb_build_object('tedarik', $3::jsonb)) WHERE no = $1`, [yer.hm, firmaId, JSON.stringify(tedarik)]);
  const kabul = (miktar: number, sahipFirmaId?: number | null, ek: object = {}) => istek<MalKabulCevabi>('yonetici', 'POST', '/stok/mal-kabul', {
    tur: 'diger', satirlar: [{ malzemeId: yer.hm, miktar: String(miktar), konumId: yer.depo.konum, ...ek }], ...(sahipFirmaId === undefined ? {} : { sahipFirmaId }) });
  const sonParti = async (): Promise<number> => (await o().sahip.tek<{ id: number }>('SELECT max(id)::int AS id FROM stok_parti WHERE malzeme_id = $1', [yer.hm]))!.id;
  const lot = async (miktar: number, sahip: number | null): Promise<number> => { await olur(kabul(miktar, sahip)); return sonParti(); };
  const sahibi = async (parti: number): Promise<number | null> => (await o().sahip.tek<{ f: number }>('SELECT sahip_firma_id AS f FROM stok_parti_sahibi WHERE parti_id = $1', [parti]))?.f ?? null;
  const ayir = (e: Emir, m: number) => o().sahip.sorgu('INSERT INTO stok_rezerve (malzeme_id, uretim_emri_id, miktar) VALUES ($1, $2, $3)', [yer.hm, e.id, m]);
  const hak = async (e: Emir): Promise<number> => Number(await tx((db) => kullanilabilirStatu(db, yer.hm, null, e.id, 1_000_000n))) / 1000;
  // Depoda 40 bizim, 60 A'nın; işler A'nın, A'nın, B'nin ve müşterisiz. Kartta iki yol birlikte seçilidir.
  const kur = async (): Promise<{ a: number; b: number; a1: Emir; a2: Emir; bi: Emir; stokIsi: Emir; bizim: number; anin: number }> => {
    await kart(null, []);
    const [a1, a2, bi, stokIsi] = await isler([40, 40, 40, 40]) as [Emir, Emir, Emir, Emir];
    const [a, b] = [await firma(), await firma()];
    for (const [e, f] of [[a1, a], [a2, a], [bi, b]] as const) await musterisi(e, f);
    await kart(a, ['Satın alma', 'Müşteri malzemesi']);
    await o().sahip.sorgu('DELETE FROM stok_rezerve WHERE malzeme_id = $1', [yer.hm]);
    // Önceki kurulumdan kalan çıkar: elde yalnız bu iki parti kalır.
    for (const x of await o().sahip.sorgu<{ konumId: number; partiId: number | null; miktar: string }>(`SELECT konum_id AS "konumId", parti_id::int AS "partiId", miktar::text AS miktar FROM stok_bakiye WHERE malzeme_id = $1 AND miktar > 0`, [yer.hm])) {
      await olur(istek('yonetici', 'POST', '/stok/cikis', { malzemeId: yer.hm, ...x, cikisNedeni: 'diger', aciklama: 'ORN boşalt' }));
    }
    return { a, b, a1, a2, bi, stokIsi, bizim: await lot(40, null), anin: await lot(60, a) };
  };
  const depodan = (is: Emir, parti: number, miktar: number): Istek => ({ kaynak: yer.depo, hedef: is.ist, parti, miktar: String(miktar), is });

  // ayir hammadde ayırır; hatalı parça ayıran ortak işlev hataliAyir adını alır.
  return { ...ortam, hataliAyir: ortam.ayir, firma, musterisi, kart, kabul, sonParti, lot, sahibi, ayir, hak, kur, depodan };
}

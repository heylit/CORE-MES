// Lotsuz parçası yoldayken sayılan işin testlerinin (yoldaki-lotsuz*) ortak kurulumu; her dosya kendi veritabanını açar. Veriler uydurmadır.
import type { KaliteDurumu } from '#paylasilan/sozlesme/stok.ts';
import { kararEksisiOrtami, type Emir, type Teslim } from './karar-eksisi-ortak.test.ts';
import { hareketYaz } from './sorgular.ts';
import { bakiyeDegistir, hareket } from './servis/ortak.ts';

export const lotsuz = { partiId: null } as const;
export type Lot = { partiId?: null };
export function yoldakiLotsuzOrtami(onek: string) {
  const k = kararEksisiOrtami(onek);
  const { yer, alindi, emirAc, gonder, istek, kisiler, o, op10, statu } = k;
  // Konumdaki satırlar: [operasyon hâli, miktar]; hammadde görünmez.
  const satirlar = async (konum: number): Promise<[number, number][]> => (await o().sahip.sorgu<{ s: number; m: number }>(
    'SELECT CASE WHEN statu_id = $3 THEN 10 WHEN statu_id = $4 THEN 20 ELSE 30 END AS s, sum(miktar)::float8 AS m FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2 AND statu_id IS NOT NULL AND miktar <> 0 GROUP BY 1 ORDER BY 1',
    [yer.hm, konum, statu.get(10), statu.get(20)])).map((x) => [x.s, x.m]);
  const sonuc = async (hedef = yer.depo.konum) => ({ freze: await satirlar(yer.freze.konum), hedef: await satirlar(hedef) });
  const al = (t: Teslim, miktar: number | string, ek: { fazlaOnayi?: boolean } = {}) => istek<{ mesaj?: string }>('alan', 'POST', `/stok/teslimler/${String(t.id)}/teslim-al`, { surum: t.surum, alinan: String(miktar), ...ek });
  // OP 10'u bitmiş iş; parçası frezededir. Hammaddesi istasyona alınmadan sayılan parça lotsuzdur.
  const kur = async (adet: number, lot: Lot = lotsuz, g: Parameters<typeof emirAc>[1] = {}): Promise<Emir> => {
    const e = await emirAc(adet, { ...(lot.partiId === null ? { hamYeri: yer.depo } : {}), ...g });
    await op10(e, adet);
    await alindi(await gonder(e, adet, lot), adet);
    return e;
  };
  const yola = (e: Emir, miktar: number, lot: Lot = lotsuz, hedef = yer.depo.konum) => gonder(e, miktar, { ...lot, kaynak: { istasyonId: yer.freze.id }, hedef: { konumId: hedef } });
  // OP 10 hâlindeki lotsuz parça frezeden sayım dışı bir çıkışla eksilir.
  const elleCikar = (adet: number, uretimEmriId: number | null = null, cikisNedeni: 'diger' | 'fire' = 'diger') => o().vt.tx(async (db) => {
    const satir = { malzemeId: yer.hm, konumId: yer.freze.konum, partiId: null, statuId: statu.get(10)!, kaliteDurumu: 'serbest' as KaliteDurumu };
    await hareketYaz(db, hareket({
      tur: 'cikis', cikisNedeni, aciklama: 'ORN', malzemeId: yer.hm, partiId: null, partiSecimi: null, miktar: String(adet), kisiId: kisiler.get('yonetici')!, uretimEmriId,
      kaynakKonumId: satir.konumId, kaynakStatuId: satir.statuId, kaynakKaliteDurumu: 'serbest',
    }));
    await bakiyeDegistir(db, { ...satir, fark: BigInt(adet) * -1000n });
  });
  return { ...k, al, elleCikar, kur, satirlar, sonuc, yola };
}

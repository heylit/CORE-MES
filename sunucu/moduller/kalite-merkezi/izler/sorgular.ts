import type { Db } from '#cekirdek/db.ts';
import type { Dilim } from '#cekirdek/liste.ts';
import { zamanMetni } from '#cekirdek/zaman.ts';

export interface IzSuzgeci {
  yonetici: boolean;
  kisi: number | null;
  koleksiyon: string | null;
  kimlik: string | null;
  baslangic: string | null;
  bitis: string | null;
  // Sadeleşmiş ve kaçırılmış LIKE deseni (paylasilan/kayit-aramasi.ts).
  desen: string | null;
}
export interface IzSatiriHam { id: string; zaman: string; govde: Record<string, unknown>; kayitVar: boolean }

// Kullanıcı kaydının izi yalnız yöneticinindir. Eski satırın `degisen`i dizi değilse arama ona bakmaz, satır yine listelenir.
const GORUNEN = "i.koleksiyon = 'iz' AND i.govde IS NOT NULL AND ($1::boolean OR i.govde->>'col' IS DISTINCT FROM 'kullanici')";
// Gün sınırı veritabanı oturumunun saat dilimindedir; bitiş günü dahildir. Arama alan adında ve değerdedir, JSON anahtarında değil.
const SUZGEC = `FROM kalite_merkezi_belge i
  WHERE ${GORUNEN}
    AND ($2::int IS NULL OR i.degistiren_id = $2)
    AND ($3::text IS NULL OR i.govde->>'col' = $3)
    AND ($4::text IS NULL OR i.govde->>'id' = $4)
    AND ($5::date IS NULL OR i.degisti >= $5::date)
    AND ($6::date IS NULL OR i.degisti < $6::date + 1)
    AND ($7::text IS NULL
      OR public.arama_sade(concat_ws(' ', i.govde->>'no', i.govde->>'islem', i.govde->>'kim', i.govde->>'gerekce')) LIKE $7
      OR EXISTS (SELECT 1 FROM jsonb_path_query(i.govde, '$.degisen[*]') d
                  WHERE public.arama_sade(concat_ws(' ', d->>'alan', d->>'eski', d->>'yeni')) LIKE $7))`;
const degerler = (s: IzSuzgeci): unknown[] => [s.yonetici, s.kisi, s.koleksiyon, s.kimlik, s.baslangic, s.bitis, s.desen];

export async function izSay(db: Db, s: IzSuzgeci): Promise<number> {
  return (await db.tek<{ toplam: number }>(`SELECT count(*)::int AS toplam ${SUZGEC}`, degerler(s)))?.toplam ?? 0;
}

export function izler(db: Db, s: IzSuzgeci, dilim: Dilim): Promise<IzSatiriHam[]> {
  return db.sorgu<IzSatiriHam>(
    `SELECT i.kimlik AS id, ${zamanMetni('i.degisti')} AS zaman, i.govde,
            EXISTS (SELECT 1 FROM kalite_merkezi_belge b
                     WHERE b.koleksiyon = i.govde->>'col' AND b.kimlik = i.govde->>'id' AND b.govde IS NOT NULL) AS "kayitVar"
       ${SUZGEC} ORDER BY i.surum DESC LIMIT $8 OFFSET $9`,
    [...degerler(s), dilim.sinir, dilim.atla],
  );
}

export const izKisileri = async (db: Db, yonetici: boolean): Promise<number[]> =>
  (await db.sorgu<{ id: number }>(`SELECT DISTINCT i.degistiren_id AS id FROM kalite_merkezi_belge i WHERE ${GORUNEN}`, [yonetici])).map((x) => x.id);
export const izKoleksiyonlari = async (db: Db, yonetici: boolean): Promise<string[]> =>
  (await db.sorgu<{ col: string }>(
    `SELECT DISTINCT i.govde->>'col' AS col FROM kalite_merkezi_belge i WHERE ${GORUNEN} AND i.govde->>'col' IS NOT NULL ORDER BY 1`, [yonetici])).map((x) => x.col);

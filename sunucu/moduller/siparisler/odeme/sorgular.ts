import type { Db } from '#cekirdek/db.ts';
import type { OdemeSecenegiTuru } from '#paylasilan/sozlesme/siparisler.ts';
import { zamanMetni } from '#cekirdek/zaman.ts';
import type { KayitIziHam } from '../../kisiler/disari.ts';

// 4341: ödeme seçenekleri tablosu; yalnız siparisler modülü yazar ve okur.

export interface OdemeSecenegiSatiri { id: number; tur: OdemeSecenegiTuru; ad: string; vadeli: boolean; aktif: boolean; sira: number; surum: number }

const SECIM = 'SELECT id, tur, ad, vadeli, aktif, sira, surum FROM siparisler_odeme_secenegi';

export function odemeSecenekleri(db: Db): Promise<OdemeSecenegiSatiri[]> {
  return db.sorgu<OdemeSecenegiSatiri>(`${SECIM} ORDER BY tur, sira, id`);
}

// Seçeneğin açanı ve son düzenleyeni (5047).
export function odemeSecenegiIzleri(db: Db): Promise<(KayitIziHam & { id: number })[]> {
  return db.sorgu(
    `SELECT id, olusturan_id AS "acanId", ${zamanMetni('olusturma')} AS acilis, guncelleyen_id AS "duzenleyenId", ${zamanMetni('guncelleme')} AS duzenleme FROM siparisler_odeme_secenegi`);
}

export function odemeSecenegiGetir(db: Db, id: number): Promise<OdemeSecenegiSatiri | null> {
  return db.tek<OdemeSecenegiSatiri>(`${SECIM} WHERE id = $1`, [id]);
}

// Yeni seçenek türünün sonuna eklenir.
export async function odemeSecenegiEkle(db: Db, a: { tur: OdemeSecenegiTuru; ad: string; vadeli: boolean }, kisiId: number): Promise<number> {
  const r = await db.tek<{ id: number }>(
    `INSERT INTO siparisler_odeme_secenegi (tur, ad, vadeli, sira, olusturan_id)
     VALUES ($1, $2, $3, (SELECT coalesce(max(sira), 0) + 1 FROM siparisler_odeme_secenegi WHERE tur = $1), $4) RETURNING id`,
    [a.tur, a.ad, a.vadeli, kisiId],
  );
  if (r === null) throw new Error('Ödeme seçeneği eklenemedi');
  return r.id;
}

export function odemeSecenegiGuncelle(
  db: Db, id: number, a: { ad: string; vadeli: boolean; aktif: boolean }, surum: number, kisiId: number,
): Promise<{ id: number } | null> {
  return db.tek<{ id: number }>(
    `UPDATE siparisler_odeme_secenegi
        SET ad = $2, vadeli = $3, aktif = $4, guncelleyen_id = $5, guncelleme = now(), surum = surum + 1
      WHERE id = $1 AND surum = $6 RETURNING id`,
    [id, a.ad, a.vadeli, a.aktif, kisiId, surum],
  );
}

export async function odemeSecenegiVarMi(db: Db, id: number): Promise<boolean> {
  return (await db.tek<{ id: number }>('SELECT id FROM siparisler_odeme_secenegi WHERE id = $1', [id])) !== null;
}

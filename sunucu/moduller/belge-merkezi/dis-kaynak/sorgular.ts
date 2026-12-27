import type { Db } from '#cekirdek/db.ts';
import { zamanMetni } from '#cekirdek/zaman.ts';
import type { KayitEtiketSatiri } from '#paylasilan/sozlesme/denetim.ts';
import type { DisKaynakBilgisi } from '#paylasilan/sozlesme/dis-kaynak.ts';
import type { DisKaynakTuru } from '#paylasilan/sozlesme/dis-kaynak-sabitleri.ts';

export interface KaynakSatiri {
  id: number; tur: DisKaynakTuru; numara: string | null; ad: string; yayimlayan: string | null; baglanti: string | null; yayin: string | null; bolumler: number[]; aralikAy: number | null;
  kaldirildi: string | null; kaldiranId: number | null; kaldirmaNedeni: string | null; olusturma: string; surum: number; sonKontrol: string | null; etkiBekliyor: boolean;
}

// Son değişiklikten sonra değerlendirme yazılmadıysa etki bekler; ayrı bir işaret tutulmaz, kontrol satırlarından okunur.
const KAYNAK = `
  SELECT k.id, k.tur, k.numara, k.ad, k.yayimlayan, k.baglanti, k.yayin, k.bolumler, k.aralik_ay AS "aralikAy", ${zamanMetni('k.kaldirildi')} AS kaldirildi, k.kaldiran_id AS "kaldiranId",
         k.kaldirma_nedeni AS "kaldirmaNedeni", ${zamanMetni('k.olusturma')} AS olusturma, k.surum, x.son::text AS "sonKontrol", coalesce(x.degisen > coalesce(x.etki, 0), false) AS "etkiBekliyor"
    FROM belge_merkezi_dis_kaynak k
    LEFT JOIN LATERAL (
      SELECT max(tarih) FILTER (WHERE sonuc <> 'etki') AS son, max(id) FILTER (WHERE sonuc = 'degismis') AS degisen, max(id) FILTER (WHERE sonuc = 'etki') AS etki
        FROM belge_merkezi_dis_kaynak_kontrolu WHERE kaynak_id = k.id) x ON true`;

export function kaynaklar(db: Db): Promise<KaynakSatiri[]> {
  return db.sorgu<KaynakSatiri>(`${KAYNAK} ORDER BY k.ad, k.id`);
}
export function kaynak(db: Db, id: number): Promise<KaynakSatiri | null> {
  return db.tek<KaynakSatiri>(`${KAYNAK} WHERE k.id = $1`, [id]);
}
// Kilit önce ayrı alınır: birleşik okuma, beklenen komutun yazdığı kontrolü de görsün.
export async function kaynakKilitle(db: Db, id: number): Promise<KaynakSatiri | null> {
  if ((await db.tek('SELECT 1 AS var FROM belge_merkezi_dis_kaynak WHERE id = $1 FOR UPDATE', [id])) === null) return null;
  return kaynak(db, id);
}
// Tür süzgeci sınırdan öncedir: görünmeyen kayıt, görünenin yerini almaz.
export function ara(db: Db, s: { turler: readonly DisKaynakTuru[]; sade: string; icinde: string; bas: string; sinir: number }): Promise<KaynakSatiri[]> {
  return db.sorgu<KaynakSatiri>(
    `${KAYNAK} WHERE k.kaldirildi IS NULL AND k.tur = ANY($5::text[]) AND (public.arama_sade(k.numara) LIKE $2 OR public.arama_sade(k.ad) LIKE $2)
      ORDER BY coalesce(public.arama_sade(k.numara) = $1, false) DESC, coalesce(public.arama_sade(k.numara) LIKE $3, false) DESC, k.ad, k.id LIMIT $4`,
    [s.sade, s.icinde, s.bas, s.sinir, s.turler],
  );
}

export async function ekle(db: Db, b: DisKaynakBilgisi, kisiId: number): Promise<number> {
  const r = await db.tek<{ id: number }>(
    `INSERT INTO belge_merkezi_dis_kaynak (tur, numara, ad, yayimlayan, baglanti, yayin, bolumler, aralik_ay, olusturan_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id`,
    [b.tur, b.numara, b.ad, b.yayimlayan, b.baglanti, b.yayin, b.bolumler, b.aralikAy, kisiId],
  );
  return (r as { id: number }).id;
}
export async function bilgiYaz(db: Db, id: number, b: DisKaynakBilgisi, kisiId: number): Promise<void> {
  await db.sorgu(
    `UPDATE belge_merkezi_dis_kaynak SET tur = $2, numara = $3, ad = $4, yayimlayan = $5, baglanti = $6, yayin = $7, bolumler = $8, aralik_ay = $9,
            guncelleyen_id = $10, guncelleme = now(), surum = surum + 1 WHERE id = $1`,
    [id, b.tur, b.numara, b.ad, b.yayimlayan, b.baglanti, b.yayin, b.bolumler, b.aralikAy, kisiId],
  );
}
export async function surumArtir(db: Db, id: number, kisiId: number): Promise<void> {
  await db.sorgu('UPDATE belge_merkezi_dis_kaynak SET surum = surum + 1, guncelleyen_id = $2, guncelleme = now() WHERE id = $1', [id, kisiId]);
}
export async function kaldir(db: Db, id: number, neden: string, kisiId: number): Promise<void> {
  await db.sorgu(
    `UPDATE belge_merkezi_dis_kaynak SET kaldirildi = now(), kaldiran_id = $2, kaldirma_nedeni = $3, guncelleyen_id = $2, guncelleme = now(), surum = surum + 1 WHERE id = $1`, [id, kisiId, neden],
  );
}

export interface KontrolSatiri { id: number; sonuc: 'ayni' | 'degismis' | 'etki'; tarih: string; aciklama: string | null; kisiId: number; zaman: string }
export function kontroller(db: Db, kaynakId: number): Promise<KontrolSatiri[]> {
  return db.sorgu<KontrolSatiri>(
    `SELECT id, sonuc, tarih::text AS tarih, aciklama, kisi_id AS "kisiId", ${zamanMetni('zaman')} AS zaman FROM belge_merkezi_dis_kaynak_kontrolu WHERE kaynak_id = $1 ORDER BY id DESC`, [kaynakId],
  );
}
export async function kontrolEkle(db: Db, kaynakId: number, k: { sonuc: KontrolSatiri['sonuc']; tarih: string; aciklama: string | null }, kisiId: number): Promise<void> {
  await db.sorgu('INSERT INTO belge_merkezi_dis_kaynak_kontrolu (kaynak_id, sonuc, tarih, aciklama, kisi_id) VALUES ($1, $2, $3, $4, $5)', [kaynakId, k.sonuc, k.tarih, k.aciklama, kisiId]);
}

// 4970: Denetim Kaydı'nda iç numara yerine kaydın numarası ya da adı.
export const kaynakEtiketleri = (db: Db, idler: readonly number[]): Promise<KayitEtiketSatiri[]> => db.sorgu<KayitEtiketSatiri>(
  'SELECT id, coalesce(numara, ad) AS ad, id AS ust FROM belge_merkezi_dis_kaynak WHERE id = ANY($1::int[])', [idler],
);
export const kontrolEtiketleri = (db: Db, idler: readonly number[]): Promise<KayitEtiketSatiri[]> => db.sorgu<KayitEtiketSatiri>(
  `SELECT x.id, coalesce(k.numara, k.ad) AS ad, k.id AS ust
     FROM belge_merkezi_dis_kaynak_kontrolu x JOIN belge_merkezi_dis_kaynak k ON k.id = x.kaynak_id WHERE x.id = ANY($1::int[])`, [idler],
);

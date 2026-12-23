import type { Db } from '#cekirdek/db.ts';
import { islemKilidiAl } from '#cekirdek/kilit.ts';
import { zamanMetni } from '#cekirdek/zaman.ts';
import type { Soru } from '#paylasilan/sozlesme/denetim-sorulari.ts';

// İç denetim soru listelerinin SQL'i. Yayındaki sürümün değişmezliği veritabanı tetikleyicisindedir (göç 4881 D2a).

export interface ListeKaydi { id: number; ad: string; departmanNo: number | null; aktif: boolean; surum: number }
export interface SurumKaydi { id: number; listeId: number; no: number; durum: 'taslak' | 'yayinda'; yayim: string | null; soruSayisi: number }
const LISTE = 'id, ad, departman_no AS "departmanNo", aktif, surum';

export const listeKayitlari = (db: Db): Promise<ListeKaydi[]> =>
  db.sorgu<ListeKaydi>(`SELECT ${LISTE} FROM denetim_hazirlik_soru_listesi ORDER BY aktif DESC, lower(ad), id`);
export const listeKaydi = (db: Db, id: number): Promise<ListeKaydi | null> =>
  db.tek<ListeKaydi>(`SELECT ${LISTE} FROM denetim_hazirlik_soru_listesi WHERE id = $1`, [id]);

export const guncelSurumler = (db: Db, listeIdler: readonly number[]): Promise<SurumKaydi[]> =>
  db.sorgu<SurumKaydi>(
    `SELECT v.id, v.liste_id AS "listeId", v.no, v.durum, ${zamanMetni('v.yayim')} AS yayim,
            (SELECT count(*)::int FROM denetim_hazirlik_soru s WHERE s.surum_id = v.id) AS "soruSayisi"
       FROM denetim_hazirlik_soru_surumu v
      WHERE v.durum IN ('taslak', 'yayinda') AND v.liste_id = ANY($1::int[])`,
    [listeIdler],
  );
export const sorular = (db: Db, surumId: number): Promise<Soru[]> =>
  db.sorgu<Soru>('SELECT metin, maddeler FROM denetim_hazirlik_soru WHERE surum_id = $1 ORDER BY sira', [surumId]);

// Liste sayısı sınırı ile ekleme arasına başka açma girmesin.
export const listeAcmaKilidi = (db: Db): Promise<void> => islemKilidiAl(db, 'denetim_hazirlik_soru_listesi');
export const listeSayisi = async (db: Db): Promise<number> =>
  (await db.tek<{ n: number }>('SELECT count(*)::int AS n FROM denetim_hazirlik_soru_listesi'))?.n ?? 0;
export async function listeEkle(db: Db, g: { ad: string; departmanNo: number | null; kisiId: number }): Promise<number> {
  const s = await db.tek<{ id: number }>(
    'INSERT INTO denetim_hazirlik_soru_listesi (ad, departman_no, olusturan_id) VALUES ($1, $2, $3) RETURNING id', [g.ad, g.departmanNo, g.kisiId],
  );
  if (s === null) throw new Error('Soru listesi yazılamadı.');
  return s.id;
}

export const listeGuncelle = (db: Db, id: number, surum: number, g: { ad: string; departmanNo: number | null; aktif: boolean }): Promise<{ id: number } | null> =>
  db.tek<{ id: number }>(
    'UPDATE denetim_hazirlik_soru_listesi SET ad = $3, departman_no = $4, aktif = $5, surum = surum + 1 WHERE id = $1 AND surum = $2 RETURNING id',
    [id, surum, g.ad, g.departmanNo, g.aktif],
  );
// Taslak ve yayım yazmaları ana satırın sürümünü ilerletir; satır kilidi aynı listeye gelen komutları sıraya sokar.
export const listeSurumunuIlerlet = (db: Db, id: number, surum: number): Promise<{ id: number } | null> =>
  db.tek<{ id: number }>('UPDATE denetim_hazirlik_soru_listesi SET surum = surum + 1 WHERE id = $1 AND surum = $2 RETURNING id', [id, surum]);

export async function taslakAc(db: Db, listeId: number): Promise<number> {
  const s = await db.tek<{ id: number }>(
    `INSERT INTO denetim_hazirlik_soru_surumu (liste_id, no)
     SELECT $1, coalesce(max(no), 0) + 1 FROM denetim_hazirlik_soru_surumu WHERE liste_id = $1 RETURNING id`, [listeId],
  );
  if (s === null) throw new Error('Soru taslağı açılamadı.');
  return s.id;
}
export async function taslagiYaz(db: Db, surumId: number, liste: readonly Soru[]): Promise<void> {
  await db.sorgu('DELETE FROM denetim_hazirlik_soru WHERE surum_id = $1', [surumId]);
  if (liste.length === 0) return;
  await db.sorgu(
    `INSERT INTO denetim_hazirlik_soru (surum_id, sira, metin, maddeler)
     SELECT $1, s.sira, s.oge ->> 'metin', s.oge -> 'maddeler' FROM jsonb_array_elements($2::jsonb) WITH ORDINALITY AS s (oge, sira)`,
    [surumId, JSON.stringify(liste)],
  );
}
// Önce yayındaki eskir: listede aynı anda iki yayında sürüm olamaz.
export async function taslagiYayimla(db: Db, listeId: number, taslakId: number, kisiId: number): Promise<void> {
  await db.sorgu("UPDATE denetim_hazirlik_soru_surumu SET durum = 'eski' WHERE liste_id = $1 AND durum = 'yayinda'", [listeId]);
  await db.sorgu("UPDATE denetim_hazirlik_soru_surumu SET durum = 'yayinda', yayim = now(), yayimlayan_id = $2 WHERE id = $1", [taslakId, kisiId]);
}

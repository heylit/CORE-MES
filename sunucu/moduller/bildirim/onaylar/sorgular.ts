import type { Db } from '#cekirdek/db.ts';
import { zamanMetni } from '#cekirdek/zaman.ts';

// 4455: kişinin onay görevleri bildirim modülünün kendi tablosundan. Arşivlenmiş ama açık görev bekleyendir (kişi zilden kaldırdı,
// karar verilmedi).
export interface OnayGorevSatiri {
  id: number;
  tur: string;
  baslik: string;
  metin: string | null;
  yol: string | null;
  geldi: string;
  kapandi: string | null;
  kendi: boolean;
}

const SECIM = `id, tur, baslik, metin, yol, ${zamanMetni('olusturuldu')} AS geldi, ${zamanMetni('yapildi')} AS kapandi, kendi_gonderdi AS kendi`;
const GECMIS_EN_COK = 500;

export function bekleyenGorevler(db: Db, kisiId: number, turler: readonly string[]): Promise<OnayGorevSatiri[]> {
  return db.sorgu<OnayGorevSatiri>(
    `SELECT ${SECIM} FROM bildirim_kaydi
      WHERE kisi_id = $1 AND sinif = 'gorev' AND yapildi IS NULL AND tur = ANY($2::text[])
      ORDER BY olusturuldu, id`,
    [kisiId, turler],
  );
}

// Gün verilmezse tümü; sınır veritabanının şimdisine göre.
export function kapananGorevler(db: Db, kisiId: number, turler: readonly string[], gun: number | null): Promise<OnayGorevSatiri[]> {
  return db.sorgu<OnayGorevSatiri>(
    `SELECT ${SECIM} FROM bildirim_kaydi
      WHERE kisi_id = $1 AND sinif = 'gorev' AND yapildi IS NOT NULL AND tur = ANY($2::text[])
        AND ($3::int IS NULL OR yapildi >= now() - make_interval(days => $3::int))
      ORDER BY yapildi DESC, id DESC LIMIT ${GECMIS_EN_COK}`,
    [kisiId, turler, gun],
  );
}

export function bekleyenTurSayilari(db: Db, kisiId: number, turler: readonly string[]): Promise<{ tur: string; kendi: boolean; sayi: number }[]> {
  return db.sorgu<{ tur: string; kendi: boolean; sayi: number }>(
    `SELECT tur, kendi_gonderdi AS kendi, count(*)::int AS sayi FROM bildirim_kaydi
      WHERE kisi_id = $1 AND sinif = 'gorev' AND yapildi IS NULL AND tur = ANY($2::text[]) GROUP BY tur, kendi_gonderdi`,
    [kisiId, turler],
  );
}

import type { Db } from '#cekirdek/db.ts';
import { zamanMetni } from '#cekirdek/zaman.ts';

// Belge e-postası (4425) tabloları yalnız bu dosyadan okunur ve yazılır. Şifreli parola yalnız `hesapSifresi`nde seçilir.

export interface HesapOzeti {
  kisiId: number;
  kaydedildi: string;
  sonDeneme: string | null;
  sonSonuc: 'gonderildi' | 'gonderilemedi' | null;
  sonHata: string | null;
}
const HESAP_SECIM = `kisi_id AS "kisiId", ${zamanMetni('kaydedildi')} AS kaydedildi, ${zamanMetni('son_deneme')} AS "sonDeneme",
  son_sonuc AS "sonSonuc", son_hata AS "sonHata"`;

export function hesap(db: Db, kisiId: number): Promise<HesapOzeti | null> {
  return db.tek<HesapOzeti>(`SELECT ${HESAP_SECIM} FROM bildirim_posta_hesabi WHERE kisi_id = $1`, [kisiId]);
}
export function hesaplar(db: Db): Promise<HesapOzeti[]> {
  return db.sorgu<HesapOzeti>(`SELECT ${HESAP_SECIM} FROM bildirim_posta_hesabi ORDER BY kisi_id`);
}

// Kişi başına son başarılı belge gönderimi.
export async function sonGonderimler(db: Db): Promise<Map<number, string>> {
  const r = await db.sorgu<{ kisiId: number; zaman: string }>(
    `SELECT kisi_id AS "kisiId", ${zamanMetni('max(sonuclandi)')} AS zaman FROM bildirim_belge_gonderimi WHERE durum = 'gonderildi' GROUP BY kisi_id`,
  );
  return new Map(r.map((x) => [x.kisiId, x.zaman]));
}

export interface SablonSatiri { tur: string; konu: string; metin: string; cc: string[]; surum: number }
export function sablonlar(db: Db): Promise<SablonSatiri[]> {
  return db.sorgu<SablonSatiri>('SELECT belge_turu AS tur, konu, metin, cc, surum FROM bildirim_belge_sablonu ORDER BY belge_turu');
}

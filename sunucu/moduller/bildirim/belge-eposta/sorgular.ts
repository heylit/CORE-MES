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

// Parola her kayıtta yeniden şifrelenir; önceki deneme sonucu yeni parolaya ait olmadığından silinir.
export async function hesapYaz(db: Db, kisiId: number, p: { sifreli: Buffer; iv: Buffer; etiket: Buffer }, kaydeden: number): Promise<void> {
  await db.sorgu(
    `INSERT INTO bildirim_posta_hesabi (kisi_id, sifreli, iv, etiket, kaydeden_kisi_id) VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (kisi_id) DO UPDATE SET sifreli = EXCLUDED.sifreli, iv = EXCLUDED.iv, etiket = EXCLUDED.etiket,
       kaydeden_kisi_id = EXCLUDED.kaydeden_kisi_id, kaydedildi = now(), son_deneme = NULL, son_sonuc = NULL, son_hata = NULL,
       surum = bildirim_posta_hesabi.surum + 1`,
    [kisiId, p.sifreli, p.iv, p.etiket, kaydeden],
  );
}

export async function hesapSil(db: Db, kisiId: number): Promise<boolean> {
  return (await db.sorgu('DELETE FROM bildirim_posta_hesabi WHERE kisi_id = $1 RETURNING kisi_id', [kisiId])).length > 0;
}

// Şifreli parola yalnız gönderim ve deneme için okunur; cevap şemalarına hiç girmez.
export function hesapSifresi(db: Db, kisiId: number): Promise<{ sifreli: Buffer; iv: Buffer; etiket: Buffer } | null> {
  return db.tek('SELECT sifreli, iv, etiket FROM bildirim_posta_hesabi WHERE kisi_id = $1', [kisiId]);
}

export async function denemeSonucuYaz(db: Db, kisiId: number, sonuc: 'gonderildi' | 'gonderilemedi', hata: string | null): Promise<void> {
  await db.sorgu('UPDATE bildirim_posta_hesabi SET son_deneme = now(), son_sonuc = $2, son_hata = left($3, 300) WHERE kisi_id = $1', [kisiId, sonuc, hata]);
}

// Listede olmayan (hesap açamayan) kişilerin hesapları silinir.
export async function hesaplariSilSahipDisi(db: Db, etkinler: readonly number[]): Promise<number[]> {
  const r = await db.sorgu<{ kisiId: number }>(
    'DELETE FROM bildirim_posta_hesabi WHERE NOT (kisi_id = ANY($1::int[])) RETURNING kisi_id AS "kisiId"', [etkinler],
  );
  return r.map((x) => x.kisiId);
}

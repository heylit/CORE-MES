import type { Db } from '#cekirdek/db.ts';
import { zamanMetni } from '#cekirdek/zaman.ts';

export interface VekaletSatiri {
  id: number; verenId: number; verenAdi: string; vekilId: number; vekilAdi: string; baslangic: string; bitis: string; aciklama: string;
  tanimlayanAdi: string; olusturma: string; iptalZamani: string | null; iptalEdenAdi: string | null; iptalNotu: string; surum: number;
}

// Kişi verilirse yalnız onun verdiği ya da aldığı vekaletler; null bütün vekaletler (yönetici). Yeni ve geçerli olan önce.
export function vekaletleriListele(db: Db, kisiId: number | null): Promise<VekaletSatiri[]> {
  return db.sorgu<VekaletSatiri>(
    `SELECT v.id, v.veren_kisi_id AS "verenId", ve.ad AS "verenAdi", v.vekil_kisi_id AS "vekilId", vk.ad AS "vekilAdi",
            to_char(v.baslangic, 'YYYY-MM-DD') AS baslangic, to_char(v.bitis, 'YYYY-MM-DD') AS bitis, v.aciklama,
            t.ad AS "tanimlayanAdi", ${zamanMetni('v.olusturma')} AS olusturma, ${zamanMetni('v.iptal_zamani')} AS "iptalZamani",
            ie.ad AS "iptalEdenAdi", v.iptal_notu AS "iptalNotu", v.surum
       FROM kisi_vekaleti v
       JOIN kisi ve ON ve.id = v.veren_kisi_id
       JOIN kisi vk ON vk.id = v.vekil_kisi_id
       JOIN kisi t ON t.id = v.tanimlayan_kisi_id
       LEFT JOIN kisi ie ON ie.id = v.iptal_eden_kisi_id
      WHERE $1::int IS NULL OR v.veren_kisi_id = $1 OR v.vekil_kisi_id = $1
      ORDER BY v.bitis DESC, v.id DESC
      LIMIT 500`,
    [kisiId],
  );
}

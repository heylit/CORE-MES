import type { Db } from '#cekirdek/db.ts';
import { zamanMetni } from '#cekirdek/zaman.ts';
import type { ImzaHucresi, ImzaIsi, ImzaRevizyonuOzeti } from '#paylasilan/sozlesme/imza-yetkileri.ts';

export function revizyonOzetleri(db: Db): Promise<ImzaRevizyonuOzeti[]> {
  return db.sorgu<ImzaRevizyonuOzeti>(
    `SELECT id, no, belge_no AS "belgeNo", belge_adi AS "belgeAdi", belge_sahibi AS "belgeSahibi", durum, kurul_karar_no AS "kurulKararNo",
            yururluk, degisiklik_notu AS "degisiklikNotu", ${zamanMetni('yayim_zamani')} AS "yayimZamani", surum
       FROM imza_yetkisi_revizyonu ORDER BY no DESC`,
  );
}

export async function bugunuOku(db: Db): Promise<string> {
  const s = await db.tek<{ bugun: string }>('SELECT current_date AS bugun');
  if (!s) throw new Error('veritabanı günü okunamadı');
  return s.bugun;
}

export async function kurallariOku(db: Db, revizyonId: number): Promise<string[]> {
  return (await db.tek<{ kurallar: string[] }>('SELECT kurallar FROM imza_yetkisi_revizyonu WHERE id = $1', [revizyonId]))?.kurallar ?? [];
}

export function isleriOku(db: Db, revizyonId: number): Promise<Omit<ImzaIsi, 'hucreler'>[]> {
  return db.sorgu(
    `SELECT id, bolum, ad, aciklama, gorus, arama_sozcukleri AS "aramaSozcukleri", olcu, tur, cift_imza_esigi AS "ciftImzaEsigi"
       FROM imza_yetkisi_isi WHERE revizyon_id = $1 ORDER BY sira, id`,
    [revizyonId],
  );
}

export function hucreleriOku(db: Db, revizyonId: number): Promise<(ImzaHucresi & { isId: number })[]> {
  return db.sorgu(
    `SELECT h.is_id AS "isId", h.rol, h.eylem, h.ust_sinir AS "ustSinir", h.vekil, h.vekil_siniri AS "vekilSiniri", h.metin,
            h.alt_metin AS "altMetin", h.birlikte
       FROM imza_yetkisi_hucresi h JOIN imza_yetkisi_isi i ON i.id = h.is_id WHERE i.revizyon_id = $1 ORDER BY h.id`,
    [revizyonId],
  );
}

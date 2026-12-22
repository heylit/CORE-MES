import type { Db } from '#cekirdek/db.ts';
import { zamanMetni } from '#cekirdek/zaman.ts';
import type { ImzaBelgesiGovdesi, ImzaHucresi, ImzaIsi, ImzaIsiYazimi, ImzaRevizyonuOzeti, ImzaTaslakCevabi } from '#paylasilan/sozlesme/imza-yetkileri.ts';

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

// Sonradan eklenen iş kendi bölümünün sonunda durur; bölümler ilk işlerinin sırasıyla gelir.
export function isleriOku(db: Db, revizyonId: number): Promise<Omit<ImzaIsi, 'hucreler'>[]> {
  return db.sorgu(
    `SELECT id, bolum, ad, aciklama, gorus, arama_sozcukleri AS "aramaSozcukleri", olcu, tur, cift_imza_esigi AS "ciftImzaEsigi", onceki_is_id AS "oncekiIsId"
       FROM imza_yetkisi_isi WHERE revizyon_id = $1 ORDER BY min(sira) OVER (PARTITION BY bolum), bolum, sira, id`,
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

/* ---------------- taslak ---------------- */

export function taslakAc(db: Db, kisiId: number, kaynakId: number | null): Promise<ImzaTaslakCevabi | null> {
  return db.tek<ImzaTaslakCevabi>(
    `INSERT INTO imza_yetkisi_revizyonu (no, belge_no, belge_adi, belge_sahibi, kurallar, olusturan_kisi_id)
     SELECT coalesce((SELECT max(no) + 1 FROM imza_yetkisi_revizyonu), 0), k.belge_no, k.belge_adi, k.belge_sahibi, coalesce(k.kurallar, '{}'), $1
       FROM (SELECT 1) AS bir LEFT JOIN imza_yetkisi_revizyonu k ON k.id = $2
     RETURNING id AS "taslakId", surum`,
    [kisiId, kaynakId],
  );
}

export async function isleriKopyala(db: Db, kaynakId: number, taslakId: number): Promise<void> {
  await db.sorgu(
    `INSERT INTO imza_yetkisi_isi (revizyon_id, sira, bolum, ad, aciklama, gorus, arama_sozcukleri, olcu, tur, cift_imza_esigi, onceki_is_id)
     SELECT $2, sira, bolum, ad, aciklama, gorus, arama_sozcukleri, olcu, tur, cift_imza_esigi, id FROM imza_yetkisi_isi WHERE revizyon_id = $1`,
    [kaynakId, taslakId],
  );
  await db.sorgu(
    `INSERT INTO imza_yetkisi_hucresi (is_id, rol, eylem, ust_sinir, vekil, vekil_siniri, metin, alt_metin, birlikte)
     SELECT y.id, h.rol, h.eylem, h.ust_sinir, h.vekil, h.vekil_siniri, h.metin, h.alt_metin, h.birlikte
       FROM imza_yetkisi_isi y JOIN imza_yetkisi_hucresi h ON h.is_id = y.onceki_is_id WHERE y.revizyon_id = $1`,
    [taslakId],
  );
}

// Taslağa yazan her komut önce bu satırı alır: eşzamanlı ikinci komut bekler ve sürümü tutmadığı için reddedilir.
export function taslakSurumunuArtir(db: Db, taslakId: number, surum: number): Promise<ImzaTaslakCevabi | null> {
  return db.tek<ImzaTaslakCevabi>(
    `UPDATE imza_yetkisi_revizyonu SET surum = surum + 1 WHERE id = $1 AND surum = $2 AND durum = 'taslak' RETURNING id AS "taslakId", surum`,
    [taslakId, surum],
  );
}

export async function taslakVarMi(db: Db, taslakId: number): Promise<boolean> {
  return (await db.tek(`SELECT 1 FROM imza_yetkisi_revizyonu WHERE id = $1 AND durum = 'taslak'`, [taslakId])) !== null;
}

// Yayındaki karşılık yalnız son yayından ve taslakta bir kez alınır; tutmayan kimlik yeni iş sayılır.
export async function isEkle(db: Db, taslakId: number, is: ImzaIsiYazimi, oncekiIsId: number | null): Promise<number> {
  const satir = await db.tek<{ id: number }>(
    `INSERT INTO imza_yetkisi_isi (revizyon_id, sira, bolum, ad, aciklama, gorus, arama_sozcukleri, olcu, tur, cift_imza_esigi, onceki_is_id)
     VALUES ($1, (SELECT coalesce(max(sira) + 1, 0) FROM imza_yetkisi_isi WHERE revizyon_id = $1), $2, $3, $4, $5, $6, $7, $8, $9,
             (SELECT k.id FROM imza_yetkisi_isi k JOIN imza_yetkisi_revizyonu r ON r.id = k.revizyon_id
               WHERE k.id = $10 AND r.no = (SELECT max(no) FROM imza_yetkisi_revizyonu WHERE durum = 'yayinda')
                 AND NOT EXISTS (SELECT 1 FROM imza_yetkisi_isi x WHERE x.revizyon_id = $1 AND x.onceki_is_id = k.id))) RETURNING id`,
    [taslakId, is.bolum, is.ad, is.aciklama, is.gorus, is.aramaSozcukleri, is.olcu, is.tur, is.ciftImzaEsigi, oncekiIsId],
  );
  if (!satir) throw new Error('imza yetkisi işi eklenemedi');
  return satir.id;
}

export async function isGuncelle(db: Db, taslakId: number, id: number, is: ImzaIsiYazimi): Promise<boolean> {
  return (await db.tek(
    `UPDATE imza_yetkisi_isi SET bolum = $3, ad = $4, aciklama = $5, gorus = $6, arama_sozcukleri = $7, olcu = $8, tur = $9, cift_imza_esigi = $10
      WHERE id = $2 AND revizyon_id = $1 RETURNING id`,
    [taslakId, id, is.bolum, is.ad, is.aciklama, is.gorus, is.aramaSozcukleri, is.olcu, is.tur, is.ciftImzaEsigi],
  )) !== null;
}

export async function isSil(db: Db, taslakId: number, id: number): Promise<boolean> {
  return (await db.tek('DELETE FROM imza_yetkisi_isi WHERE id = $2 AND revizyon_id = $1 RETURNING id', [taslakId, id])) !== null;
}

export async function hucreleriYaz(db: Db, isId: number, hucreler: readonly ImzaHucresi[]): Promise<void> {
  await db.sorgu('DELETE FROM imza_yetkisi_hucresi WHERE is_id = $1', [isId]);
  for (const h of hucreler) {
    await db.sorgu(
      `INSERT INTO imza_yetkisi_hucresi (is_id, rol, eylem, ust_sinir, vekil, vekil_siniri, metin, alt_metin, birlikte) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [isId, h.rol, h.eylem, h.ustSinir, h.vekil, h.vekilSiniri, h.metin, h.altMetin, h.birlikte],
    );
  }
}

export async function belgeyiYaz(db: Db, taslakId: number, b: Pick<ImzaBelgesiGovdesi, 'belgeNo' | 'belgeAdi' | 'belgeSahibi' | 'kurallar'>): Promise<void> {
  await db.sorgu('UPDATE imza_yetkisi_revizyonu SET belge_no = $2, belge_adi = $3, belge_sahibi = $4, kurallar = $5 WHERE id = $1', [
    taslakId, b.belgeNo, b.belgeAdi, b.belgeSahibi, b.kurallar,
  ]);
}

export async function taslagiSil(db: Db, taslakId: number): Promise<void> {
  await db.sorgu(`DELETE FROM imza_yetkisi_revizyonu WHERE id = $1 AND durum = 'taslak'`, [taslakId]);
}

export async function taslagiYayimla(db: Db, taslakId: number, kisiId: number, y: { kurulKararNo: string | null; yururluk: string | null; degisiklikNotu: string }): Promise<void> {
  await db.sorgu(
    `UPDATE imza_yetkisi_revizyonu SET durum = 'yayinda', kurul_karar_no = $3, yururluk = $4, degisiklik_notu = $5, yayimlayan_kisi_id = $2, yayim_zamani = now()
      WHERE id = $1 AND durum = 'taslak'`,
    [taslakId, kisiId, y.kurulKararNo, y.yururluk, y.degisiklikNotu],
  );
}

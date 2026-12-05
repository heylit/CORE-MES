import type { Db } from '#cekirdek/db.ts';
import { zamanMetni } from '#cekirdek/zaman.ts';
import type { PpapElleDurumu, PpapMusteriGeregi, PpapNedeni, PpapPswDurumu } from '#paylasilan/sozlesme/kalite-merkezi-ppap.ts';

export interface DosyaSatiri {
  id: number; resimId: number; malzemeNo: number; merkezBelgeId: number; ozet: string; seviye: number; neden: PpapNedeni; aciklama: string | null;
  pswDurumu: PpapPswDurumu; acanId: number; acilis: string; surum: number;
}
const DOSYA = `d.id, d.resim_id AS "resimId", r.malzeme_no AS "malzemeNo", r.merkez_belge_id AS "merkezBelgeId", r.ozet, d.seviye, d.neden, d.aciklama, d.psw_durumu AS "pswDurumu",
  d.acan_id AS "acanId", ${zamanMetni('d.acilis')} AS acilis, d.surum`;

export function dosyalar(db: Db, malzemeNo: number | null): Promise<DosyaSatiri[]> {
  return db.sorgu(
    `SELECT ${DOSYA} FROM kalite_merkezi_ppap_dosyasi d JOIN kalite_merkezi_resim r ON r.id = d.resim_id
      WHERE $1::int IS NULL OR r.malzeme_no = $1 ORDER BY d.id DESC LIMIT 500`,
    [malzemeNo],
  );
}

export function dosya(db: Db, id: number): Promise<DosyaSatiri | null> {
  return db.tek(`SELECT ${DOSYA} FROM kalite_merkezi_ppap_dosyasi d JOIN kalite_merkezi_resim r ON r.id = d.resim_id WHERE d.id = $1`, [id]);
}

// Yazmadan önce satır kilitlenir: aynı dosyaya eşzamanlı yazma sırayla işlenir, sürüm denetimi tutarlı kalır.
export function dosyaKilitle(db: Db, id: number): Promise<DosyaSatiri | null> {
  return db.tek(
    `SELECT ${DOSYA} FROM kalite_merkezi_ppap_dosyasi d JOIN kalite_merkezi_resim r ON r.id = d.resim_id WHERE d.id = $1 FOR UPDATE OF d`,
    [id],
  );
}

export function acikDosyalar(db: Db, resimIdler: readonly number[]): Promise<{ resimId: number; id: number }[]> {
  if (resimIdler.length === 0) return Promise.resolve([]);
  return db.sorgu(
    `SELECT resim_id AS "resimId", id FROM kalite_merkezi_ppap_dosyasi WHERE resim_id = ANY($1::int[]) AND psw_durumu NOT IN ('onaylandi', 'ret')`,
    [resimIdler],
  );
}

export async function dosyaEkle(db: Db, g: { resimId: number; seviye: number; neden: PpapNedeni; aciklama: string | null; kisiId: number }): Promise<number> {
  const r = await db.tek<{ id: number }>(
    `INSERT INTO kalite_merkezi_ppap_dosyasi (resim_id, seviye, neden, aciklama, acan_id) VALUES ($1, $2, $3, $4, $5) RETURNING id`,
    [g.resimId, g.seviye, g.neden, g.aciklama, g.kisiId],
  );
  return r!.id;
}

// Sürüm eşleşirse yazar; arada değişmişse satır dönmez (409).
export async function dosyaGuncelle(db: Db, id: number, surum: number, g: { seviye?: number; pswDurumu?: PpapPswDurumu }, kisiId: number): Promise<boolean> {
  const r = await db.tek<{ id: number }>(
    `UPDATE kalite_merkezi_ppap_dosyasi SET seviye = COALESCE($3, seviye), psw_durumu = COALESCE($4, psw_durumu),
       surum = surum + 1, guncelleyen_id = $5, guncelleme = now()
     WHERE id = $1 AND surum = $2 RETURNING id`,
    [id, surum, g.seviye ?? null, g.pswDurumu ?? null, kisiId],
  );
  return r !== null;
}

export interface OgeSatiri {
  oge: number; durum: PpapElleDurumu | null; musteriGeregi: PpapMusteriGeregi | null; aciklama: string | null; guncelleyenId: number; guncelleme: string;
}
export function ogeler(db: Db, dosyaId: number): Promise<OgeSatiri[]> {
  return db.sorgu(
    `SELECT oge, durum, musteri_geregi AS "musteriGeregi", aciklama, guncelleyen_id AS "guncelleyenId", ${zamanMetni('guncelleme')} AS guncelleme
       FROM kalite_merkezi_ppap_ogesi WHERE dosya_id = $1 ORDER BY oge`,
    [dosyaId],
  );
}

// İşaretin üçü de boşsa satır kalkar (işaretsiz öğe satırsızdır).
export async function ogeYaz(
  db: Db, dosyaId: number, oge: number, g: { durum: PpapElleDurumu | null; musteriGeregi: PpapMusteriGeregi | null; aciklama: string | null }, kisiId: number,
): Promise<void> {
  if (g.durum === null && g.musteriGeregi === null && g.aciklama === null) {
    await db.sorgu('DELETE FROM kalite_merkezi_ppap_ogesi WHERE dosya_id = $1 AND oge = $2', [dosyaId, oge]);
    return;
  }
  await db.sorgu(
    `INSERT INTO kalite_merkezi_ppap_ogesi (dosya_id, oge, durum, musteri_geregi, aciklama, guncelleyen_id) VALUES ($1, $2, $3, $4, $5, $6)
     ON CONFLICT (dosya_id, oge) DO UPDATE SET durum = EXCLUDED.durum, musteri_geregi = EXCLUDED.musteri_geregi, aciklama = EXCLUDED.aciklama,
       guncelleyen_id = EXCLUDED.guncelleyen_id, guncelleme = now()`,
    [dosyaId, oge, g.durum, g.musteriGeregi, g.aciklama, kisiId],
  );
}

// Dosya açılabilecek resimler: etkin teknik resimler (model değil). Eski revizyon ayrımı serviste yapılır.
export function adayResimler(db: Db): Promise<{ resimId: number; malzemeNo: number; merkezBelgeId: number; ozet: string }[]> {
  return db.sorgu(
    `SELECT id AS "resimId", malzeme_no AS "malzemeNo", merkez_belge_id AS "merkezBelgeId", ozet FROM kalite_merkezi_resim WHERE aktif AND tur = 'resim' ORDER BY malzeme_no, id DESC LIMIT 2000`,
  );
}

// 4206 D1a: resmin balonlarından en az birini isteyen numuneler, yeniden eskiye (örnek parçalar öğesi). Balon sayısı numunenin istediği
// balonlardan bu resimde olanlardır.
export interface ResimNumunesi {
  id: number; uretimEmriId: number; opNo: number; neden: string; balonSayisi: number; parcaSayisi: number | null; karar: 'onay' | 'ret' | 'sapma' | null; istendi: string;
}
export function resimNumuneleri(db: Db, resimId: number, sinir: number): Promise<ResimNumunesi[]> {
  return db.sorgu(
    `SELECT n.id::int AS id, n.uretim_emri_id AS "uretimEmriId", n.op_no AS "opNo", n.neden,
        (SELECT count(*)::int FROM kalite_merkezi_balon b WHERE b.resim_id = $1 AND b.id = ANY(n.balonlar)) AS "balonSayisi",
        n.parca_sayisi AS "parcaSayisi", k.karar, ${zamanMetni('n.istendi')} AS istendi
       FROM kalite_merkezi_numune n LEFT JOIN kalite_merkezi_numune_karari k ON k.numune_id = n.id
      WHERE EXISTS (SELECT 1 FROM kalite_merkezi_balon b WHERE b.resim_id = $1 AND b.id = ANY(n.balonlar))
      ORDER BY n.istendi DESC, n.id DESC LIMIT $2`,
    [resimId, sinir],
  );
}

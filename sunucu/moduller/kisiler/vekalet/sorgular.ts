import type { Db } from '#cekirdek/db.ts';
import { zamanMetni } from '#cekirdek/zaman.ts';
import { ETKIN_VEKALET_KOSULU } from '../sorgular.ts';

export interface VekaletSatiri {
  id: number; verenId: number; verenAdi: string; vekilId: number; vekilAdi: string; islem: string; baslangic: string; bitis: string; aciklama: string;
  tanimlayanAdi: string; olusturma: string; iptalZamani: string | null; iptalEdenAdi: string | null; iptalNotu: string; surum: number;
}

// Kişi verilirse yalnız onun verdiği ya da aldığı vekaletler; null bütün vekaletler (yönetici). Yeni ve geçerli olan önce.
export function vekaletleriListele(db: Db, kisiId: number | null): Promise<VekaletSatiri[]> {
  return vekaletleriListeleSql(db, '($1::int IS NULL OR v.veren_kisi_id = $1 OR v.vekil_kisi_id = $1) ORDER BY v.bitis DESC, v.id DESC LIMIT 500', [kisiId]);
}

export function vekaletOku(db: Db, id: number): Promise<VekaletSatiri | null> {
  return vekaletleriListeleSql(db, 'v.id = $1', [id]).then((r) => r[0] ?? null);
}

function vekaletleriListeleSql(db: Db, kosul: string, p: unknown[]): Promise<VekaletSatiri[]> {
  return db.sorgu<VekaletSatiri>(
    `SELECT v.id, v.veren_kisi_id AS "verenId", ve.ad AS "verenAdi", v.vekil_kisi_id AS "vekilId", vk.ad AS "vekilAdi", v.islem,
            to_char(v.baslangic, 'YYYY-MM-DD') AS baslangic, to_char(v.bitis, 'YYYY-MM-DD') AS bitis, v.aciklama,
            t.ad AS "tanimlayanAdi", ${zamanMetni('v.olusturma')} AS olusturma, ${zamanMetni('v.iptal_zamani')} AS "iptalZamani",
            ie.ad AS "iptalEdenAdi", v.iptal_notu AS "iptalNotu", v.surum
       FROM kisi_vekaleti v
       JOIN kisi ve ON ve.id = v.veren_kisi_id
       JOIN kisi vk ON vk.id = v.vekil_kisi_id
       JOIN kisi t ON t.id = v.tanimlayan_kisi_id
       LEFT JOIN kisi ie ON ie.id = v.iptal_eden_kisi_id
      WHERE ${kosul}`,
    p,
  );
}

// KIS-V5: aynı veren-vekil arasında aynı onay için iptal edilmemiş ve tarihleri kesişen vekalet (4456: çakışma onay başına).
// Çağıran veren kilidini tutar (eşzamanlı ekleme).
export async function cakisanVarMi(db: Db, verenId: number, vekilId: number, islem: string, baslangic: string, bitis: string): Promise<boolean> {
  const r = await db.tek<{ var: boolean }>(
    `SELECT EXISTS (SELECT 1 FROM kisi_vekaleti WHERE veren_kisi_id = $1 AND vekil_kisi_id = $2 AND islem = $5 AND iptal_zamani IS NULL
                      AND baslangic <= $4::date AND bitis >= $3::date) AS var`,
    [verenId, vekilId, baslangic, bitis, islem],
  );
  return r?.var ?? false;
}

export async function vekaletEkle(
  db: Db, v: { verenId: number; vekilId: number; islem: string; baslangic: string; bitis: string; aciklama: string; tanimlayanId: number },
): Promise<number> {
  const r = await db.tek<{ id: number }>(
    `INSERT INTO kisi_vekaleti (veren_kisi_id, vekil_kisi_id, islem, baslangic, bitis, aciklama, tanimlayan_kisi_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
    [v.verenId, v.vekilId, v.islem, v.baslangic, v.bitis, v.aciklama, v.tanimlayanId],
  );
  return r!.id;
}

// Koşullu yazma: iptal edilmemiş ve sürümü tutan satır; satır dönmezse surumluGuncelle nedeni ayırır.
export function vekaletIptalEt(db: Db, id: number, surum: number, kisiId: number, not: string): Promise<{ id: number } | null> {
  return db.tek<{ id: number }>(
    `UPDATE kisi_vekaleti SET iptal_zamani = now(), iptal_eden_kisi_id = $3, iptal_notu = $4, surum = surum + 1
      WHERE id = $1 AND surum = $2 AND iptal_zamani IS NULL RETURNING id`,
    [id, surum, kisiId, not],
  );
}

export async function vekaletVarMi(db: Db, id: number): Promise<boolean> {
  return (await db.tek<{ var: boolean }>('SELECT EXISTS (SELECT 1 FROM kisi_vekaleti WHERE id = $1) AS var', [id]))?.var ?? false;
}

export interface EtkinVekaletSatiri { id: number; verenId: number; verenAdi: string; baslangic: string }

// Vekilin bugün etkin vekaletleri; başlangıcı en eski önce (SAT-V5 sırası). bugun null ise tesis günü.
export function etkinVekaletSatirlari(db: Db, vekilId: number, islem: string, bugun: string | null): Promise<EtkinVekaletSatiri[]> {
  return db.sorgu<EtkinVekaletSatiri>(
    `SELECT v.id, v.veren_kisi_id AS "verenId", vr.ad AS "verenAdi", to_char(v.baslangic, 'YYYY-MM-DD') AS baslangic
       FROM kisi_vekaleti v
       JOIN kisi k ON k.id = v.vekil_kisi_id
       JOIN kisi vr ON vr.id = v.veren_kisi_id
      WHERE v.vekil_kisi_id = $1 AND v.islem = $2 AND ${ETKIN_VEKALET_KOSULU('k', 'COALESCE($3::date, CURRENT_DATE)')}
      ORDER BY v.baslangic, v.id`,
    [vekilId, islem, bugun],
  );
}

// Bugün bu işlem için etkin vekaleti olan vekiller (bildirim ek alıcısı).
export async function etkinVekilNolari(db: Db, islem: string, bugun: string | null): Promise<number[]> {
  const r = await db.sorgu<{ id: number }>(
    `SELECT DISTINCT k.id
       FROM kisi_vekaleti v
       JOIN kisi k ON k.id = v.vekil_kisi_id
      WHERE v.islem = $1 AND ${ETKIN_VEKALET_KOSULU('k', 'COALESCE($2::date, CURRENT_DATE)')}
      ORDER BY k.id`,
    [islem, bugun],
  );
  return r.map((x) => x.id);
}

// Onay kaydındaki vekaletin vereni (çıktıda "vekaleten X adına"); iptal ya da bitmiş vekalet de geçmiş için okunur.
export function vekaletVerenSatirlari(db: Db, idler: readonly number[]): Promise<{ id: number; verenId: number; verenAdi: string }[]> {
  return db.sorgu<{ id: number; verenId: number; verenAdi: string }>(
    `SELECT v.id, v.veren_kisi_id AS "verenId", k.ad AS "verenAdi" FROM kisi_vekaleti v JOIN kisi k ON k.id = v.veren_kisi_id WHERE v.id = ANY($1::int[])`,
    [[...idler]],
  );
}

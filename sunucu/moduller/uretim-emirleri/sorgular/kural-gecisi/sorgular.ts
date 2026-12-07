import type { Db } from '#cekirdek/db.ts';
import type { AlismaKurali, KuralGecisiKurali } from '#paylasilan/sozlesme/kural-gecisi-sabitleri.ts';
import { ISO } from '../ortak/sorgular.ts';

// 4213-2: terminalde "Sorarak geç" ile aşılan sunucu engelinin izi (yalnız eklenir).
export type KuralGecisiEylemi = 'baslat' | 'devam' | 'devral' | 'ayar' | 'katil' | 'sayim' | 'onay' | 'bitir' | 'durus' | 'hurda';
export type KuralGecisiKipi = 'sor' | 'gec' | 'alisma';
export interface KuralGecisiYazisi {
  uretimEmriId: number; isEmriId: number | null; kisiId: number; kural: KuralGecisiKurali | AlismaKurali; kip: KuralGecisiKipi; eylem: KuralGecisiEylemi;
  gerekce: string | null; ayrinti: string; makineIdleri: readonly number[];
}
export async function kuralGecisiEkle(db: Db, y: KuralGecisiYazisi): Promise<void> {
  await db.sorgu(
    `INSERT INTO emir_adimi_kural_gecisi (uretim_emri_id, is_emri_id, kisi_id, kural, kip, eylem, gerekce, ayrinti, makine_idleri)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::int[])`,
    [y.uretimEmriId, y.isEmriId, y.kisiId, y.kural, y.kip, y.eylem, y.gerekce, y.ayrinti, [...y.makineIdleri]],
  );
}
export interface KuralGecisiSatiri {
  id: number; uretimEmriId: number; isEmriId: number | null; kisiId: number; kural: KuralGecisiKurali | AlismaKurali; kip: KuralGecisiKipi; eylem: KuralGecisiEylemi;
  gerekce: string | null; ayrinti: string; makineIdleri: number[]; zaman: string;
}
export function kuralGecisleriGetir(db: Db, uretimEmriIdleri: readonly number[]): Promise<KuralGecisiSatiri[]> {
  return db.sorgu<KuralGecisiSatiri>(
    `SELECT id, uretim_emri_id AS "uretimEmriId", is_emri_id AS "isEmriId", kisi_id AS "kisiId", kural, kip, eylem, gerekce, ayrinti,
            makine_idleri AS "makineIdleri", ${ISO('zaman')} AS zaman
       FROM emir_adimi_kural_gecisi WHERE uretim_emri_id = ANY($1::int[]) ORDER BY id`,
    [[...uretimEmriIdleri]],
  );
}

// 4271: kişi bu emirde bu alışma engelini daha önce geçti mi (girişte geçilen kapsam sonraki komutlarda yeniden sorulmaz).
export async function alismaIziVarMi(db: Db, kisiId: number, uretimEmriId: number, kural: AlismaKurali): Promise<boolean> {
  const [satir] = await db.sorgu<{ var: boolean }>(
    `SELECT EXISTS (SELECT 1 FROM emir_adimi_kural_gecisi WHERE kisi_id = $1 AND uretim_emri_id = $2 AND kural = $3 AND kip = 'alisma') AS var`,
    [kisiId, uretimEmriId, kural],
  );
  return satir?.var === true;
}

// 4271: alışma kipinde geçilenler; yeni kayıt önce, sayfa başına 100 (önceki: son görülen kimlik).
export interface AlismaGecisiOkumasi {
  id: number; uretimEmriId: number; emirNo: string | null; isEmriId: number | null; opNo: number | null; kisiId: number; kural: AlismaKurali;
  eylem: string; ayrinti: string; zaman: string;
}
export function alismaGecisleriGetir(db: Db, onceki: number | null, sinir: number): Promise<AlismaGecisiOkumasi[]> {
  return db.sorgu<AlismaGecisiOkumasi>(
    `SELECT g.id, g.uretim_emri_id AS "uretimEmriId", e.emir_no AS "emirNo", g.is_emri_id AS "isEmriId", ie.op_no AS "opNo", g.kisi_id AS "kisiId",
            g.kural, g.eylem, g.ayrinti, ${ISO('g.zaman')} AS zaman
       FROM emir_adimi_kural_gecisi g
       JOIN uretim_emri e ON e.id = g.uretim_emri_id
       LEFT JOIN uretim_emirleri_is_emri ie ON ie.id = g.is_emri_id
      WHERE g.kip = 'alisma' AND ($1::int IS NULL OR g.id < $1)
      ORDER BY g.id DESC LIMIT $2`,
    [onceki, sinir],
  );
}

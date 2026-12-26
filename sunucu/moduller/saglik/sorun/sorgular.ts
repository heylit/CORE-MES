import type { Db } from '#cekirdek/db.ts';
import type { Dilim } from '#cekirdek/liste.ts';
import { zamanMetni } from '#cekirdek/zaman.ts';
import { SORUN_GIDISAT_GUN, SORUN_KISI_EN_COK } from '#paylasilan/sorun-degerleri.ts';
import type { SorunDurumu, SorunSuzgeci, SorunTuru } from '#paylasilan/sorun-degerleri.ts';
import type { SorunAdimi } from '#paylasilan/sozlesme/sorun.ts';
import { COZULDU_GUNU, YOK_TABAN_GUN } from './kurallar.ts';
import type { DurumDegisimi, Gorulme, SorunDurumBilgisi } from './kurallar.ts';

export const SORUN_EN_COK = 2000;
export const ORNEK_EN_COK = 5;
// Okuyanın göremediği türler; satırı da sayısı da ona gitmez.
export type Gizli = readonly SorunTuru[];

// ---- Sürüm ----
// Aynı sürüm yeniden açılınca ilk açılış anı değişmez: eski sürüme dönüş buradan anlaşılır.
export async function surumAc(db: Db, commit: string, yayin: string | null, an: Date): Promise<Date> {
  const s = await db.tek<{ ilkAcilis: Date }>(
    `INSERT INTO saglik_surum (commit, yayin, ilk_acilis) VALUES ($1, $2, $3)
     ON CONFLICT (commit) DO UPDATE SET yayin = COALESCE(EXCLUDED.yayin, saglik_surum.yayin)
     RETURNING ilk_acilis AS "ilkAcilis"`, [commit, yayin, an],
  );
  if (s === null) throw new Error('Sürüm satırı dönmedi');
  return s.ilkAcilis;
}

export async function yayinAdi(db: Db, commit: string): Promise<string | null> {
  return (await db.tek<{ yayin: string | null }>('SELECT yayin FROM saglik_surum WHERE commit = $1', [commit]))?.yayin ?? null;
}

export interface SurumHam { commit: string; yayin: string | null; ilkAcilis: string; yeniSorun: number }
export function surumleriOku(db: Db, enCok: number, gizli: Gizli): Promise<SurumHam[]> {
  return db.sorgu<SurumHam>(
    `SELECT v.commit, v.yayin, ${zamanMetni('v.ilk_acilis')} AS "ilkAcilis",
            (SELECT count(*)::int FROM saglik_sorun s
              WHERE s.durum <> 'yok' AND s.tur <> ALL($2::text[]) AND s.ilk_an >= v.ilk_acilis AND (v.sonraki IS NULL OR s.ilk_an < v.sonraki)) AS "yeniSorun"
       FROM (SELECT commit, yayin, ilk_acilis, lead(ilk_acilis) OVER (ORDER BY ilk_acilis, commit) AS sonraki FROM saglik_surum) v
      ORDER BY v.ilk_acilis DESC, v.commit DESC LIMIT $1`, [enCok, gizli],
  );
}

export async function surumdenBeri(db: Db, ilkAcilis: Date, gizli: Gizli): Promise<{ geriGelen: number; duzelen: number }> {
  const s = await db.tek<{ geriGelen: number; duzelen: number }>(
    `SELECT count(*) FILTER (WHERE s.durum = 'geri')::int AS "geriGelen",
            count(*) FILTER (WHERE s.durum IN ('izleniyor', 'cozuldu') AND NOT s.surum_sorusu)::int AS duzelen
       FROM saglik_sorun s WHERE s.durum_an >= $1 AND s.tur <> ALL($2::text[])`, [ilkAcilis, gizli],
  );
  return s ?? { geriGelen: 0, duzelen: 0 };
}

// ---- Yazma ----
export interface SorunKaydi extends SorunDurumBilgisi { id: number; surum: number; not: string | null }

const DURUM_ALANLARI = `s.id::int AS id, s.durum, s.surum_sorusu AS "surumSorusu", s.duzeltme_an AS "duzeltmeAn", s.duzeltme_commit AS "duzeltmeCommit",
  s.izlenen_gun AS "izlenenGun", s.yok_esik AS "yokEsik", s.yok_gun AS "yokGun", s.yok_taban AS "yokTaban", s.surum, s.durum_notu AS not`;

export function sorunuKilitle(db: Db, id: number, gizli: Gizli): Promise<SorunKaydi | null> {
  return db.tek<SorunKaydi>(`SELECT ${DURUM_ALANLARI} FROM saglik_sorun s WHERE s.id = $1 AND s.tur <> ALL($2::text[]) FOR UPDATE`, [id, gizli]);
}

export function parmaktanKilitle(db: Db, parmakIzi: string): Promise<SorunKaydi | null> {
  return db.tek<SorunKaydi>(`SELECT ${DURUM_ALANLARI} FROM saglik_sorun s WHERE s.parmak_izi = $1 FOR UPDATE`, [parmakIzi]);
}

export async function sorunSayisi(db: Db): Promise<number> {
  return (await db.tek<{ n: number }>('SELECT count(*)::int AS n FROM saglik_sorun'))?.n ?? 0;
}

// Yalnız kapanmış sorun yer açar; açık sorun hiçbir zaman silinmez.
export async function enEskiKapaliyiSil(db: Db): Promise<boolean> {
  const s = await db.tek<{ id: number }>(
    `DELETE FROM saglik_sorun WHERE id = (SELECT id FROM saglik_sorun WHERE durum IN ('cozuldu', 'yok') ORDER BY son_an, id LIMIT 1) RETURNING id::int AS id`,
  );
  return s !== null;
}

export interface GorulmeOzeti { kez: number; ilkAn: Date; sonAn: Date }

export async function sorunEkle(db: Db, g: Gorulme, o: GorulmeOzeti, surum: string | null): Promise<number> {
  const s = await db.tek<{ id: number }>(
    `INSERT INTO saglik_sorun (parmak_izi, tur, neden, baslik, sayfa, uc, kez, ilk_an, ilk_surum, son_an, son_surum)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $9) RETURNING id::int AS id`,
    [g.parmakIzi, g.tur, g.neden, g.baslik, g.sayfa, g.uc, o.kez, o.ilkAn, surum, o.sonAn],
  );
  if (s === null) throw new Error('Sorun satırı dönmedi');
  return s.id;
}

// `surum` artmaz: sayaç yazımı, yöneticinin açık duran penceresini eskitmez.
// `izlemeGunu`: çalışan sürümde görüldüyse o gün, izleme baştan sayılır. Eski sekmenin görülmesi (null) izlemeyi bozmaz.
export async function sorunSay(db: Db, id: number, o: GorulmeOzeti, surum: string | null, izlemeGunu: string | null): Promise<void> {
  await db.sorgu(
    `UPDATE saglik_sorun SET kez = kez + $2, son_surum = CASE WHEN $4 >= son_an THEN $5 ELSE son_surum END,
            ilk_an = LEAST(ilk_an, $3), son_an = GREATEST(son_an, $4),
            izlenen_gun = CASE WHEN durum = 'izleniyor' AND $6::date IS NOT NULL THEN 0 ELSE izlenen_gun END,
            izlenen_son_gun = CASE WHEN durum = 'izleniyor' AND $6::date IS NOT NULL THEN $6::date ELSE izlenen_son_gun END
      WHERE id = $1`, [id, o.kez, o.ilkAn, o.sonAn, surum, izlemeGunu],
  );
}

export async function gunuSay(db: Db, id: number, gun: string, kez: number): Promise<number> {
  const s = await db.tek<{ kez: number }>(
    `INSERT INTO saglik_sorun_gun (sorun_id, gun, kez) VALUES ($1, $2, $3)
     ON CONFLICT (sorun_id, gun) DO UPDATE SET kez = saglik_sorun_gun.kez + EXCLUDED.kez RETURNING kez`, [id, gun, kez],
  );
  return s?.kez ?? kez;
}

export async function kisileriYaz(db: Db, id: number, kisiler: readonly number[]): Promise<void> {
  if (kisiler.length === 0) return;
  await db.sorgu(
    `INSERT INTO saglik_sorun_kisi (sorun_id, kisi_id)
     SELECT $1, k FROM unnest($2::int[]) AS t(k)
      WHERE NOT EXISTS (SELECT 1 FROM saglik_sorun_kisi v WHERE v.sorun_id = $1 AND v.kisi_id = k)
      LIMIT GREATEST(0, $3 - (SELECT count(*) FROM saglik_sorun_kisi WHERE sorun_id = $1))
     ON CONFLICT DO NOTHING`, [id, kisiler, SORUN_KISI_EN_COK + 1],
  );
}

export async function ornekYaz(db: Db, id: number, g: Gorulme, surum: string | null): Promise<void> {
  await db.sorgu(
    'INSERT INTO saglik_sorun_ornek (sorun_id, an, kisi_id, surum, hata_kodu, ileti, yigin, adimlar) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)',
    [id, g.an, g.kisiId, surum, g.hataKodu, g.ileti, g.yigin, g.adimlar === undefined ? null : JSON.stringify(g.adimlar.map((a) => ({ ...a, an: new Date(a.an).toISOString() })))],
  );
  await db.sorgu(
    'DELETE FROM saglik_sorun_ornek WHERE id IN (SELECT id FROM saglik_sorun_ornek WHERE sorun_id = $1 ORDER BY an DESC, id DESC OFFSET $2)', [id, ORNEK_EN_COK],
  );
}

export interface DurumYazisi {
  kisiId: number | null;
  an: Date;
  bugun: string;
  // Verilmezse not değişmez.
  not?: string;
  duzeltmeCommit?: string | null;
  yok?: { esik: number; taban: number };
}

export async function durumYaz(db: Db, id: number, d: DurumDegisimi, y: DurumYazisi): Promise<void> {
  const duzeltme = y.duzeltmeCommit !== undefined || d.duzeltmeYenilenir === true;
  await db.sorgu(
    `UPDATE saglik_sorun SET durum = $2, surum_sorusu = $3, durum_an = $4, durum_kisi_id = $5, durum_notu = COALESCE($6, durum_notu),
            duzeltme_an = CASE WHEN $7 THEN $4 ELSE duzeltme_an END, duzeltme_commit = CASE WHEN $7 THEN $8 ELSE duzeltme_commit END,
            izlenen_gun = CASE WHEN $9 THEN 0 ELSE izlenen_gun END, izlenen_son_gun = CASE WHEN $9 THEN $10::date ELSE izlenen_son_gun END,
            yok_esik = $11, yok_taban = $12, yok_gun = CASE WHEN $11::int IS NULL THEN NULL ELSE $10::date END, surum = surum + 1
      WHERE id = $1`,
    [id, d.durum, d.surumSorusu, y.an, y.kisiId, y.not ?? null, duzeltme, y.duzeltmeCommit ?? null, d.izlemeBaslar === true, y.bugun, y.yok?.esik ?? null, y.yok?.taban ?? null],
  );
}

export async function notYaz(db: Db, id: number, not: string): Promise<void> {
  await db.sorgu('UPDATE saglik_sorun SET durum_notu = $2, surum = surum + 1 WHERE id = $1', [id, not]);
}

// Yok saymanın ölçüsü: bugünün sayısı ve bugün dahil son 7 günün toplamı.
export async function gunToplami(db: Db, id: number, bugun: string): Promise<{ bugun: number; toplam: number }> {
  const s = await db.tek<{ bugun: number; toplam: number }>(
    `SELECT COALESCE(sum(kez) FILTER (WHERE gun = $2::date), 0)::int AS bugun, COALESCE(sum(kez), 0)::int AS toplam
       FROM saglik_sorun_gun WHERE sorun_id = $1 AND gun > $2::date - $3::int AND gun <= $2::date`, [id, bugun, YOK_TABAN_GUN],
  );
  return s ?? { bugun: 0, toplam: 0 };
}

// ---- Sürüm açılışı ve günlük izleme ----
export function kurulumBekleyenler(db: Db): Promise<SorunKaydi[]> {
  return db.sorgu<SorunKaydi>(`SELECT ${DURUM_ALANLARI} FROM saglik_sorun s WHERE s.durum = 'kurulum' ORDER BY s.id FOR UPDATE`);
}

export function izlenenler(db: Db, bugun: string): Promise<SorunKaydi[]> {
  return db.sorgu<SorunKaydi>(
    `SELECT ${DURUM_ALANLARI} FROM saglik_sorun s
      WHERE s.durum = 'izleniyor' AND NOT s.surum_sorusu AND s.izlenen_gun < $2 AND s.izlenen_son_gun < $1::date ORDER BY s.id FOR UPDATE`, [bugun, COZULDU_GUNU],
  );
}

export async function izlenenGunuArtir(db: Db, idler: readonly number[], bugun: string): Promise<void> {
  if (idler.length === 0) return;
  await db.sorgu('UPDATE saglik_sorun SET izlenen_gun = izlenen_gun + 1, izlenen_son_gun = $2::date WHERE id = ANY($1::bigint[])', [idler, bugun]);
}

// ---- Okuma ----
const ACIK = `(s.durum IN ('yeni', 'geri', 'bakiliyor') OR s.surum_sorusu)`;
const SUZGECLER: Record<SorunSuzgeci, string> = {
  acik: ACIK, geri: `s.durum = 'geri'`, bekleyen: `s.durum IN ('kurulum', 'izleniyor')`, cozuldu: `s.durum = 'cozuldu'`, hepsi: 'true',
};
const listeSuzgeci = (suzgec: SorunSuzgeci, gizli: string): string =>
  `FROM saglik_sorun s WHERE ${SUZGECLER[suzgec]} AND s.tur <> ALL(${gizli}::text[]) AND ($1 = '' OR s.baslik ILIKE $1 OR s.sayfa ILIKE $1 OR s.uc ILIKE $1)`;
// Aranan metindeki desen işaretleri düz karakterdir.
const desen = (ara: string): string => (ara === '' ? '' : `%${ara.replace(/[\\%_]/g, '\\$&')}%`);

export interface SorunHam {
  id: number; tur: string; neden: string; baslik: string; sayfa: string | null; uc: string | null; durum: SorunDurumu; surumSorusu: boolean; kez: number;
  kisiSayisi: number; ilkAn: string; ilkSurum: string | null; sonAn: string; sonSurum: string | null; gunler: number[];
}
const SATIR = `s.id::int AS id, s.tur, s.neden, s.baslik, s.sayfa, s.uc, s.durum, s.surum_sorusu AS "surumSorusu", s.kez,
  (SELECT count(*)::int FROM saglik_sorun_kisi k WHERE k.sorun_id = s.id) AS "kisiSayisi",
  ${zamanMetni('s.ilk_an')} AS "ilkAn", s.ilk_surum AS "ilkSurum", ${zamanMetni('s.son_an')} AS "sonAn", s.son_surum AS "sonSurum",
  ARRAY(SELECT COALESCE(g.kez, 0) FROM generate_series(0, ${String(SORUN_GIDISAT_GUN - 1)}) AS n
          LEFT JOIN saglik_sorun_gun g ON g.sorun_id = s.id AND g.gun = $2::date - (${String(SORUN_GIDISAT_GUN - 1)} - n) ORDER BY n) AS gunler`;

export async function sorunAdedi(db: Db, suzgec: SorunSuzgeci, ara: string, gizli: Gizli): Promise<number> {
  return (await db.tek<{ n: number }>(`SELECT count(*)::int AS n ${listeSuzgeci(suzgec, '$2')}`, [desen(ara), gizli]))?.n ?? 0;
}

export function sorunlariOku(db: Db, suzgec: SorunSuzgeci, ara: string, gizli: Gizli, bugun: string, d: Dilim): Promise<SorunHam[]> {
  return db.sorgu<SorunHam>(
    `SELECT ${SATIR} ${listeSuzgeci(suzgec, '$5')}
      ORDER BY array_position(ARRAY['geri', 'yeni', 'bakiliyor', 'kurulum', 'izleniyor', 'cozuldu', 'yok'], s.durum), s.son_an DESC, s.id DESC
      LIMIT $3 OFFSET $4`, [desen(ara), bugun, d.sinir, d.atla, gizli],
  );
}

export interface SorunSayilari { acik: number; geri: number; bekleyen: number; bakilacak: number; son24Saat: number; hepsi: number; kapali: number }
// `hepsi` ve `kapali` tablonun doluluğudur, süzülmez.
export async function sorunSayilari(db: Db, son24: Date, gizli: Gizli): Promise<SorunSayilari> {
  const gorunen = 's.tur <> ALL($2::text[])';
  const s = await db.tek<SorunSayilari>(
    `SELECT count(*) FILTER (WHERE ${gorunen} AND ${SUZGECLER.acik})::int AS acik, count(*) FILTER (WHERE ${gorunen} AND ${SUZGECLER.geri})::int AS geri,
            count(*) FILTER (WHERE ${gorunen} AND ${SUZGECLER.bekleyen})::int AS bekleyen, count(*) FILTER (WHERE ${gorunen} AND s.son_an >= $1 AND s.durum <> 'yok')::int AS "son24Saat",
            count(*) FILTER (WHERE ${gorunen} AND ${ACIK} AND (s.durum <> 'bakiliyor' OR s.surum_sorusu))::int AS bakilacak,
            count(*)::int AS hepsi, count(*) FILTER (WHERE s.durum IN ('cozuldu', 'yok'))::int AS kapali
       FROM saglik_sorun s`, [son24, gizli],
  );
  return s ?? { acik: 0, geri: 0, bekleyen: 0, bakilacak: 0, son24Saat: 0, hepsi: 0, kapali: 0 };
}

export type SorunAyrintiHam = SorunHam & { not: string | null; duzeltmeAn: string | null; duzeltmeCommit: string | null; izlenenGun: number; yokEsik: number | null; surum: number; durumAn: string | null };
export function sorunOku(db: Db, id: number, bugun: string, gizli: Gizli): Promise<SorunAyrintiHam | null> {
  return db.tek<SorunAyrintiHam>(
    `SELECT ${SATIR}, s.durum_notu AS not, ${zamanMetni('s.duzeltme_an')} AS "duzeltmeAn", s.duzeltme_commit AS "duzeltmeCommit", s.izlenen_gun AS "izlenenGun",
            s.yok_esik AS "yokEsik", s.surum, ${zamanMetni('s.durum_an')} AS "durumAn"
       FROM saglik_sorun s WHERE s.id = $1 AND s.tur <> ALL($3::text[])`, [id, bugun, gizli],
  );
}

export interface SorunOrnegiHam { an: string; kisiId: number | null; surum: string | null; hataKodu: string | null; ileti: string | null; yigin: string | null; adimlar: SorunAdimi[] | null }
export function ornekleriOku(db: Db, id: number): Promise<SorunOrnegiHam[]> {
  return db.sorgu<SorunOrnegiHam>(
    `SELECT ${zamanMetni('o.an')} AS an, o.kisi_id AS "kisiId", o.surum, o.hata_kodu AS "hataKodu", o.ileti, o.yigin, o.adimlar
       FROM saglik_sorun_ornek o WHERE o.sorun_id = $1 ORDER BY o.an DESC, o.id DESC`, [id],
  );
}

// Kısıt ya da dizin adı şemada gerçekten var mı?
export async function semaAdiMi(db: Db, ad: string): Promise<boolean> {
  return (await db.tek('SELECT 1 AS var FROM pg_constraint WHERE conname = $1 UNION SELECT 1 FROM pg_class WHERE relname = $1', [ad])) !== null;
}

// ---- Temizlik ----
// Örnek kişi verisidir: sorun açık kalsa da silinir. Sorunun kendisi yalnız kapanmışsa silinir.
export async function suresiGecenSorunlariSil(db: Db, simdi: Date, gun: number): Promise<{ ornek: number; sorun: number }> {
  const sinir = '$1::timestamptz - make_interval(days => $2::int)';
  const ornek = await db.sorgu(`DELETE FROM saglik_sorun_ornek WHERE an < ${sinir} RETURNING 1`, [simdi, gun]);
  const sorun = await db.sorgu(`DELETE FROM saglik_sorun WHERE durum IN ('cozuldu', 'yok') AND son_an < ${sinir} RETURNING 1`, [simdi, gun]);
  await db.sorgu(`DELETE FROM saglik_sorun_gun WHERE gun < (${sinir})::date`, [simdi, gun]);
  return { ornek: ornek.length, sorun: sorun.length };
}

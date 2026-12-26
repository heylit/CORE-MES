import type { Db } from '#cekirdek/db.ts';
import { SURE_KOVALARI_MS } from '#cekirdek/istek-olcumu.ts';
import { zamanMetni } from '#cekirdek/zaman.ts';
import type { EkranToplami, UcOlcusu, UcToplami } from './kurallar.ts';

// ---- Yazma ----
export async function ucSaatineEkle(db: Db, an: Date, commit: string | null, uclar: readonly UcOlcusu[]): Promise<void> {
  if (uclar.length === 0) return;
  await db.sorgu(
    `INSERT INTO saglik_uc_saat AS s (saat, commit, yontem, yol, istek, toplam_ms, sure_dilimleri, sunucu_hatasi, sorgu)
     SELECT date_trunc('hour', $1::timestamptz), $2, u.yontem, u.yol, u.istek, u.toplam_ms, u.dilimler::int[], u.hata, u.sorgu
       FROM unnest($3::text[], $4::text[], $5::int[], $6::bigint[], $7::text[], $8::int[], $9::bigint[]) AS u (yontem, yol, istek, toplam_ms, dilimler, hata, sorgu)
     ON CONFLICT ON CONSTRAINT saglik_uc_saat_benzersiz DO UPDATE SET
       istek = s.istek + EXCLUDED.istek, toplam_ms = s.toplam_ms + EXCLUDED.toplam_ms, sunucu_hatasi = s.sunucu_hatasi + EXCLUDED.sunucu_hatasi, sorgu = s.sorgu + EXCLUDED.sorgu,
       sure_dilimleri = ARRAY(SELECT x.a + x.b FROM unnest(s.sure_dilimleri, EXCLUDED.sure_dilimleri) WITH ORDINALITY AS x (a, b, sira) ORDER BY x.sira)`,
    [an, commit, uclar.map((u) => u.yontem), uclar.map((u) => u.yol), uclar.map((u) => u.istek), uclar.map((u) => u.toplamMs), uclar.map((u) => `{${u.dilimler.join(',')}}`), uclar.map((u) => u.hata), uclar.map((u) => u.sorgu)],
  );
}

export async function suresiGecenUcSaatleriniSil(db: Db, simdi: Date, gun: number): Promise<void> {
  await db.sorgu('DELETE FROM saglik_uc_saat WHERE saat < $1::timestamptz - make_interval(days => $2::int)', [simdi, gun]);
}

// ---- Okuma ----
const EKRAN = `count(*) FILTER (WHERE sonuc = 'tamam' AND NOT onbellek)::int AS olculen,
  percentile_cont(0.5) WITHIN GROUP (ORDER BY sure_ms) FILTER (WHERE sonuc = 'tamam' AND NOT onbellek) AS "ortancaMs",
  count(*) FILTER (WHERE sonuc IN ('hata', 'zaman-asimi'))::int AS hata, count(*) FILTER (WHERE sonuc = 'terk')::int AS terk`;
const UC = `sum(istek)::float8 AS istek, sum(toplam_ms)::float8 AS "toplamMs", sum(sunucu_hatasi)::float8 AS hata, sum(sorgu)::float8 AS sorgu,
  ARRAY[${Array.from({ length: SURE_KOVALARI_MS.length + 1 }, (_, i) => `sum(sure_dilimleri[${String(i + 1)}])`).join(', ')}]::float8[] AS dilimler`;

export interface SurumOlcumuHam { commit: string | null; yayin: string | null; ilkOlcum: string; sonOlcum: string }
const ARALIK = (an: string): string => `${zamanMetni(`min(${an})`)} AS "ilkOlcum", ${zamanMetni(`max(${an})`)} AS "sonOlcum"`;
const YAYIN = (tablo: string): string => `(SELECT yayin FROM saglik_surum WHERE saglik_surum.commit = ${tablo}.commit) AS yayin`;

export interface Kaynak { tablo: 'saglik_uc_saat' | 'saglik_ekran_acilis'; an: 'saat' | 'an' }
export const UC_KAYNAGI: Kaynak = { tablo: 'saglik_uc_saat', an: 'saat' };
export const EKRAN_KAYNAGI: Kaynak = { tablo: 'saglik_ekran_acilis', an: 'an' };

export function surumOlcumu(db: Db, k: Kaynak, commit: string | null): Promise<SurumOlcumuHam | null> {
  return db.tek<SurumOlcumuHam>(`SELECT commit, ${YAYIN('t')}, ${ARALIK(k.an)} FROM ${k.tablo} t WHERE commit IS NOT DISTINCT FROM $1 GROUP BY commit`, [commit]);
}

// Karşılaştırılacak sürüm: çalışandan başka, en son kullanılan. Kurulup hemen değiştirilen sürüm, en az `enAzSaat` ayrı saat
// kullanılmış bir sürüm varken seçilmez.
export function oncekiSurum(db: Db, k: Kaynak, commit: string | null, enAzSaat: number): Promise<SurumOlcumuHam | null> {
  return db.tek<SurumOlcumuHam>(
    `SELECT commit, ${YAYIN('t')}, ${ARALIK(k.an)} FROM ${k.tablo} t WHERE commit IS NOT NULL AND commit IS DISTINCT FROM $1
      GROUP BY commit ORDER BY count(DISTINCT date_trunc('hour', ${k.an})) >= $2 DESC, max(${k.an}) DESC, commit LIMIT 1`, [commit, enAzSaat]);
}

export type UcSatiriHam = UcToplami & { yontem: string; yol: string };
export function ucToplamlari(db: Db, commit: string | null): Promise<UcSatiriHam[]> {
  return db.sorgu<UcSatiriHam>(`SELECT yontem, yol, ${UC} FROM saglik_uc_saat WHERE commit IS NOT DISTINCT FROM $1 GROUP BY yontem, yol`, [commit]);
}

export type EkranSatiriHam = EkranToplami & { yol: string };
export function ekranToplamlari(db: Db, commit: string | null): Promise<EkranSatiriHam[]> {
  return db.sorgu<EkranSatiriHam>(`SELECT rota AS yol, ${EKRAN} FROM saglik_ekran_acilis WHERE commit IS NOT DISTINCT FROM $1 GROUP BY rota`, [commit]);
}

// Oturumun saat dilimi tesisinkidir (cekirdek/db.ts): gün tesisin günüdür.
const GUNLER = `generate_series($1::date - ($2::int - 1), $1::date, interval '1 day') AS g (gun)`;
export function ucGunleri(db: Db, u: { yontem: string; yol: string }, bugun: string, gun: number): Promise<({ gun: string } & UcToplami)[]> {
  return db.sorgu(
    `SELECT g.gun::date AS gun, COALESCE(t.istek, 0) AS istek, COALESCE(t."toplamMs", 0) AS "toplamMs", COALESCE(t.hata, 0) AS hata, COALESCE(t.sorgu, 0) AS sorgu, COALESCE(t.dilimler, '{}') AS dilimler
       FROM ${GUNLER} LEFT JOIN (SELECT saat::date AS gun, ${UC} FROM saglik_uc_saat WHERE yontem = $3 AND yol = $4 AND saat >= $1::date - ($2::int - 1) GROUP BY 1) t ON t.gun = g.gun::date
      ORDER BY 1`, [bugun, gun, u.yontem, u.yol]);
}
export function ekranGunleri(db: Db, yol: string, bugun: string, gun: number): Promise<({ gun: string } & EkranToplami)[]> {
  return db.sorgu(
    `SELECT g.gun::date AS gun, COALESCE(t.olculen, 0) AS olculen, t."ortancaMs", COALESCE(t.hata, 0) AS hata, COALESCE(t.terk, 0) AS terk
       FROM ${GUNLER} LEFT JOIN (SELECT an::date AS gun, ${EKRAN} FROM saglik_ekran_acilis WHERE rota = $3 AND an >= $1::date - ($2::int - 1) GROUP BY 1) t ON t.gun = g.gun::date
      ORDER BY 1`, [bugun, gun, yol]);
}

export function ucSurumleri(db: Db, u: { yontem: string; yol: string }, enCok: number): Promise<(SurumOlcumuHam & UcToplami)[]> {
  return db.sorgu(`SELECT commit, ${YAYIN('t')}, ${ARALIK('saat')}, ${UC} FROM saglik_uc_saat t WHERE yontem = $1 AND yol = $2 GROUP BY commit ORDER BY max(saat) DESC, commit LIMIT $3`, [u.yontem, u.yol, enCok]);
}
export function ekranSurumleri(db: Db, yol: string, enCok: number): Promise<(SurumOlcumuHam & EkranToplami)[]> {
  return db.sorgu(`SELECT commit, ${YAYIN('t')}, ${ARALIK('an')}, ${EKRAN} FROM saglik_ekran_acilis t WHERE rota = $1 GROUP BY commit ORDER BY max(an) DESC, commit LIMIT $2`, [yol, enCok]);
}

// ---- Düzeltmeden sonraki kullanım (sorun izlemesi) ----
export function acilanRotalar(db: Db, beri: string): Promise<{ yol: string; sayi: number }[]> {
  return db.sorgu('SELECT rota AS yol, count(*)::int AS sayi FROM saglik_ekran_acilis WHERE an >= $1::timestamptz GROUP BY rota', [beri]);
}
// Ölçü saatliktir: `beri`nin içinde kaldığı saat sayılmaz. Ölçme o andan sonra başladıysa kullanım bilinmez (null).
export async function ucKullanimi(db: Db, u: { yontem: string; yol: string }, beri: string): Promise<number | null> {
  return (await db.tek<{ n: number }>(
    `SELECT COALESCE(sum(istek) FILTER (WHERE yontem = $1 AND yol = $2), 0)::float8 AS n FROM saglik_uc_saat WHERE saat > date_trunc('hour', $3::timestamptz)
     HAVING EXISTS (SELECT 1 FROM saglik_uc_saat WHERE saat <= $3::timestamptz)`, [u.yontem, u.yol, beri]))?.n ?? null;
}

// Açılış kaydının tablosu ne zaman kuruldu, elde duran en eski açılış ne zaman; hiç açılış yoksa null.
export function acilisKaydi(db: Db): Promise<{ tabloAcildi: string; ilk: string } | null> {
  return db.tek(
    `SELECT ${zamanMetni('g.uygulandi')} AS "tabloAcildi", ${zamanMetni('e.ilk')} AS ilk
       FROM goc_kaydi g CROSS JOIN (SELECT min(an) AS ilk FROM saglik_ekran_acilis) e
      WHERE g.ad = '20261219160324_saglik_ekran_acilis.sql' AND e.ilk IS NOT NULL`);
}

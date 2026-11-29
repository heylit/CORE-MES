import type { Db } from '#cekirdek/db.ts';
import { zamanMetni } from '#cekirdek/zaman.ts';
import type { NcDurumu, NcKontrolu } from '#paylasilan/sozlesme/proses.ts';

export interface NcProgramSatiri {
  id: number;
  malzemeId: number;
  opNo: number;
  revizyonKodu: string | null;
  ad: string;
  kontrol: NcKontrolu | null;
  makineId: number | null;
  camYazilimi: string | null;
  camDosyasi: string | null;
  sifirNoktasi: string | null;
  cevrimSuresiDk: string | null;
  durum: NcDurumu;
  aciklama: string | null;
  surum: number;
  guncelleme: string;
}
export interface NcTakimSatiri { programId: number; sira: number; tNo: string; malzemeId: number; tutucu: string | null; cikintiMm: string | null; islem: string | null }
export interface NcAparatSatiri { programId: number; sira: number; malzemeId: number; aciklama: string | null }

const PROGRAM_SUTUNLARI = `id, malzeme_id AS "malzemeId", op_no AS "opNo", cizim_revizyon_kodu AS "revizyonKodu", ad, kontrol, makine_id AS "makineId",
  cam_yazilimi AS "camYazilimi", cam_dosyasi AS "camDosyasi", sifir_noktasi AS "sifirNoktasi", cevrim_suresi_dk AS "cevrimSuresiDk", durum, aciklama,
  surum, ${zamanMetni('guncelleme')} AS guncelleme`;

export function parcaninProgramlari(db: Db, malzemeId: number): Promise<NcProgramSatiri[]> {
  return db.sorgu<NcProgramSatiri>(`SELECT ${PROGRAM_SUTUNLARI} FROM proses_nc_programi WHERE malzeme_id = $1 ORDER BY op_no, lower(ad), id`, [malzemeId]);
}

// Kaydetmede programın kendisi kilitlenir: aynı programı iki kişinin aynı anda yazması sürümle ayrılır.
export function programKilitle(db: Db, id: number): Promise<NcProgramSatiri | null> {
  return db.tek<NcProgramSatiri>(`SELECT ${PROGRAM_SUTUNLARI} FROM proses_nc_programi WHERE id = $1 FOR UPDATE`, [id]);
}

export function takimlar(db: Db, programIdleri: readonly number[]): Promise<NcTakimSatiri[]> {
  if (programIdleri.length === 0) return Promise.resolve([]);
  return db.sorgu<NcTakimSatiri>(
    `SELECT program_id AS "programId", sira, t_no AS "tNo", malzeme_id AS "malzemeId", tutucu, cikinti_mm AS "cikintiMm", islem
       FROM proses_nc_takimi WHERE program_id = ANY($1::int[]) ORDER BY program_id, sira`, [programIdleri]);
}

export function aparatlar(db: Db, programIdleri: readonly number[]): Promise<NcAparatSatiri[]> {
  if (programIdleri.length === 0) return Promise.resolve([]);
  return db.sorgu<NcAparatSatiri>(
    `SELECT program_id AS "programId", sira, malzeme_id AS "malzemeId", aciklama FROM proses_nc_aparati
      WHERE program_id = ANY($1::int[]) ORDER BY program_id, sira`, [programIdleri]);
}

export interface ProgramYazimi {
  revizyonKodu: string | null;
  ad: string;
  kontrol: NcKontrolu | null;
  makineId: number | null;
  camYazilimi: string | null;
  camDosyasi: string | null;
  sifirNoktasi: string | null;
  cevrimSuresiDk: number | null;
  durum: NcDurumu;
  aciklama: string | null;
}

const YAZIM_DEGERLERI = (y: ProgramYazimi) =>
  [y.revizyonKodu, y.ad, y.kontrol, y.makineId, y.camYazilimi, y.camDosyasi, y.sifirNoktasi, y.cevrimSuresiDk, y.durum, y.aciklama];

export async function programEkle(db: Db, malzemeId: number, opNo: number, y: ProgramYazimi, kisiId: number): Promise<{ id: number; surum: number }> {
  const s = await db.tek<{ id: number; surum: number }>(
    `INSERT INTO proses_nc_programi (cizim_revizyon_kodu, ad, kontrol, makine_id, cam_yazilimi, cam_dosyasi, sifir_noktasi, cevrim_suresi_dk, durum, aciklama,
       malzeme_id, op_no, olusturan_kisi_id, guncelleyen_kisi_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $13) RETURNING id, surum`,
    [...YAZIM_DEGERLERI(y), malzemeId, opNo, kisiId]);
  if (!s) throw new Error('NC programı eklenemedi.');
  return s;
}

// Sürüm koşullu yazma: arada başkası yazdıysa satır dönmez.
export function programGuncelle(db: Db, id: number, surum: number, y: ProgramYazimi, kisiId: number): Promise<{ id: number; surum: number } | null> {
  return db.tek<{ id: number; surum: number }>(
    `UPDATE proses_nc_programi SET cizim_revizyon_kodu = $1, ad = $2, kontrol = $3, makine_id = $4, cam_yazilimi = $5, cam_dosyasi = $6,
       sifir_noktasi = $7, cevrim_suresi_dk = $8, durum = $9, aciklama = $10, guncelleyen_kisi_id = $13, guncelleme = now(), surum = surum + 1
     WHERE id = $11 AND surum = $12 RETURNING id, surum`,
    [...YAZIM_DEGERLERI(y), id, surum, kisiId]);
}

export async function altlariYaz(
  db: Db, programId: number,
  t: readonly { tNo: string; malzemeId: number; tutucu: string | null; cikintiMm: number | null; islem: string | null }[],
  a: readonly { malzemeId: number; aciklama: string | null }[],
): Promise<void> {
  await db.sorgu('DELETE FROM proses_nc_takimi WHERE program_id = $1', [programId]);
  await db.sorgu('DELETE FROM proses_nc_aparati WHERE program_id = $1', [programId]);
  if (t.length > 0) {
    await db.sorgu(
      `INSERT INTO proses_nc_takimi (program_id, sira, t_no, malzeme_id, tutucu, cikinti_mm, islem)
       SELECT $1, x.sira, x.t_no, x.malzeme_id, x.tutucu, x.cikinti_mm, x.islem
         FROM unnest($2::int[], $3::text[], $4::int[], $5::text[], $6::numeric[], $7::text[]) AS x (sira, t_no, malzeme_id, tutucu, cikinti_mm, islem)`,
      [programId, t.map((_, i) => i + 1), t.map((x) => x.tNo), t.map((x) => x.malzemeId), t.map((x) => x.tutucu), t.map((x) => x.cikintiMm), t.map((x) => x.islem)]);
  }
  if (a.length > 0) {
    await db.sorgu(
      `INSERT INTO proses_nc_aparati (program_id, sira, malzeme_id, aciklama)
       SELECT $1, x.sira, x.malzeme_id, x.aciklama FROM unnest($2::int[], $3::int[], $4::text[]) AS x (sira, malzeme_id, aciklama)`,
      [programId, a.map((_, i) => i + 1), a.map((x) => x.malzemeId), a.map((x) => x.aciklama)]);
  }
}

/* ---------------- PFMEA (3848-2) ---------------- */

export interface PfmeaBasligi { surum: number; guncelleme: string; guncelleyenId: number }
export interface PfmeaSatirKaydi {
  sira: number; opNo: number | null; islev: string | null; hataTuru: string; etki: string | null; siddet: number | null; neden: string | null;
  olasilik: number | null; onleme: string | null; tespit: string | null; tespitPuani: number | null; balonNo: number | null; aksiyon: string | null;
  aksiyonSorumlu: string | null; aksiyonSonGun: string | null; aksiyonKapandi: boolean;
}
export interface ApKuraliKaydi { siddetAlt: number; siddetUst: number; olasilikAlt: number; olasilikUst: number; tespitAlt: number; tespitUst: number; oncelik: 'yuksek' | 'orta' | 'dusuk' }

export function pfmeaBasligi(db: Db, malzemeId: number): Promise<PfmeaBasligi | null> {
  return db.tek(`SELECT surum, ${zamanMetni('guncelleme')} AS guncelleme, guncelleyen_kisi_id AS "guncelleyenId" FROM proses_pfmea WHERE malzeme_id = $1`, [malzemeId]);
}

export function pfmeaSatirlari(db: Db, malzemeId: number): Promise<PfmeaSatirKaydi[]> {
  return db.sorgu(
    `SELECT sira, op_no AS "opNo", islev, hata_turu AS "hataTuru", etki, siddet, neden, olasilik, onleme, tespit, tespit_puani AS "tespitPuani",
        balon_no AS "balonNo", aksiyon, aksiyon_sorumlu AS "aksiyonSorumlu", aksiyon_son_gun::text AS "aksiyonSonGun", aksiyon_kapandi AS "aksiyonKapandi"
       FROM proses_pfmea_satiri WHERE malzeme_id = $1 ORDER BY sira`,
    [malzemeId],
  );
}

// İlk kayıt: aynı anda iki başlatmada ikincisi satır bulamaz (null) ve sürüm çatışması olur.
export async function pfmeaBaslat(db: Db, malzemeId: number, kisiId: number): Promise<number | null> {
  const r = await db.tek<{ surum: number }>(
    `INSERT INTO proses_pfmea (malzeme_id, olusturan_kisi_id, guncelleyen_kisi_id) VALUES ($1, $2, $2)
     ON CONFLICT (malzeme_id) DO NOTHING RETURNING surum`,
    [malzemeId, kisiId],
  );
  return r?.surum ?? null;
}

export async function pfmeaSurumuArtir(db: Db, malzemeId: number, surum: number, kisiId: number): Promise<number | null> {
  const r = await db.tek<{ surum: number }>(
    `UPDATE proses_pfmea SET surum = surum + 1, guncelleyen_kisi_id = $3, guncelleme = now() WHERE malzeme_id = $1 AND surum = $2 RETURNING surum`,
    [malzemeId, surum, kisiId],
  );
  return r?.surum ?? null;
}

export async function pfmeaSatirlariYaz(db: Db, malzemeId: number, satirlar: readonly Omit<PfmeaSatirKaydi, 'sira'>[]): Promise<void> {
  await db.sorgu('DELETE FROM proses_pfmea_satiri WHERE malzeme_id = $1', [malzemeId]);
  if (satirlar.length === 0) return;
  const s = <K extends keyof Omit<PfmeaSatirKaydi, 'sira'>>(k: K) => satirlar.map((x) => x[k]);
  await db.sorgu(
    `INSERT INTO proses_pfmea_satiri (malzeme_id, sira, op_no, islev, hata_turu, etki, siddet, neden, olasilik, onleme, tespit, tespit_puani, balon_no,
        aksiyon, aksiyon_sorumlu, aksiyon_son_gun, aksiyon_kapandi)
     SELECT $1, t.sira, t.op, t.islev, t.hata, t.etki, t.s, t.neden, t.o, t.onleme, t.tespit, t.d, t.balon, t.aksiyon, t.sorumlu, t.son, t.kapandi
       FROM unnest($2::int[], $3::text[], $4::text[], $5::text[], $6::smallint[], $7::text[], $8::smallint[], $9::text[], $10::text[], $11::smallint[],
                   $12::int[], $13::text[], $14::text[], $15::date[], $16::boolean[])
            WITH ORDINALITY AS t(op, islev, hata, etki, s, neden, o, onleme, tespit, d, balon, aksiyon, sorumlu, son, kapandi, sira)`,
    [malzemeId, s('opNo'), s('islev'), s('hataTuru'), s('etki'), s('siddet'), s('neden'), s('olasilik'), s('onleme'), s('tespit'), s('tespitPuani'),
      s('balonNo'), s('aksiyon'), s('aksiyonSorumlu'), s('aksiyonSonGun'), s('aksiyonKapandi')],
  );
}

export function apKurallari(db: Db): Promise<ApKuraliKaydi[]> {
  return db.sorgu(
    `SELECT siddet_alt AS "siddetAlt", siddet_ust AS "siddetUst", olasilik_alt AS "olasilikAlt", olasilik_ust AS "olasilikUst",
        tespit_alt AS "tespitAlt", tespit_ust AS "tespitUst", oncelik FROM proses_pfmea_ap_kurali ORDER BY sira`,
  );
}

// Tablo bütün yazılır; aynı anda iki yazımı sıraya koymak için tablo kilitlenir.
export async function apKurallariYaz(db: Db, kurallar: readonly ApKuraliKaydi[], kisiId: number): Promise<void> {
  await db.sorgu('LOCK TABLE proses_pfmea_ap_kurali IN SHARE ROW EXCLUSIVE MODE');
  await db.sorgu('DELETE FROM proses_pfmea_ap_kurali');
  if (kurallar.length === 0) return;
  const s = <K extends keyof ApKuraliKaydi>(k: K) => kurallar.map((x) => x[k]);
  await db.sorgu(
    `INSERT INTO proses_pfmea_ap_kurali (sira, siddet_alt, siddet_ust, olasilik_alt, olasilik_ust, tespit_alt, tespit_ust, oncelik, guncelleyen_kisi_id)
     SELECT t.sira, t.sa, t.su, t.oa, t.ou, t.ta, t.tu, t.p, $8
       FROM unnest($1::smallint[], $2::smallint[], $3::smallint[], $4::smallint[], $5::smallint[], $6::smallint[], $7::text[])
            WITH ORDINALITY AS t(sa, su, oa, ou, ta, tu, p, sira)`,
    [s('siddetAlt'), s('siddetUst'), s('olasilikAlt'), s('olasilikUst'), s('tespitAlt'), s('tespitUst'), s('oncelik'), kisiId],
  );
}

/* ---------------- Proses panosu (3923-1) ---------------- */

export interface PfmeaPanoSatiri { malzemeId: number; siddet: number | null; olasilik: number | null; tespitPuani: number | null; aksiyonVar: boolean; aksiyonKapandi: boolean }

// Başlatılmış her PFMEA en az bir satırla döner; zinciri olmayan kayıt tek `bos` satırdır.
export function pfmeaPanoSatirlari(db: Db): Promise<(PfmeaPanoSatiri & { bos: boolean })[]> {
  return db.sorgu(
    `SELECT p.malzeme_id AS "malzemeId", s.siddet, s.olasilik, s.tespit_puani AS "tespitPuani",
        coalesce(s.aksiyon IS NOT NULL, false) AS "aksiyonVar", coalesce(s.aksiyon_kapandi, false) AS "aksiyonKapandi", s.sira IS NULL AS bos
       FROM proses_pfmea p LEFT JOIN proses_pfmea_satiri s ON s.malzeme_id = p.malzeme_id
      ORDER BY p.malzeme_id, s.sira`,
  );
}

export function ncPanoSatirlari(db: Db): Promise<{ malzemeId: number; program: number; onaysiz: number }[]> {
  return db.sorgu(
    `SELECT malzeme_id AS "malzemeId", count(*)::int AS program, count(*) FILTER (WHERE durum IN ('taslak', 'dogrulandi'))::int AS onaysiz
       FROM proses_nc_programi WHERE durum <> 'eski' GROUP BY malzeme_id`,
  );
}

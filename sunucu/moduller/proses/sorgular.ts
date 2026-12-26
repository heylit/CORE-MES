import type { Db } from '#cekirdek/db.ts';
import { zamanMetni } from '#cekirdek/zaman.ts';
import type { NcDurumu, NcKontrolu } from '#paylasilan/sozlesme/proses.ts';
import type {
  OnRotaAparati, OnRotaDisTuru, OnRotaDurumu, OnRotaOlcumAleti, OnRotaSertifikasi, OnRotaSinifi, OnRotaTakimi, OnRotaTeminTipi,
} from '#paylasilan/sozlesme/proses-on-rota.ts';
import type { KesmeIslemesi, KesmeMalzemeGrubu, KesmeTakimSinifi, TakimMalzemesi } from '#paylasilan/sozlesme/proses-kural-sabitleri.ts';
import type { KuralKosulu } from '#paylasilan/sozlesme/proses-kural.ts';

export interface NcProgramSatiri {
  id: number;
  malzemeId: number;
  operasyonId: number | null;
  opNo: number;
  programKimligi: string | null;
  onRotaId: number | null;
  onRotaOpNo: number | null;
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
  onaylayanId: number | null;
  onay: string | null;
}
export interface NcTakimSatiri { programId: number; sira: number; tNo: string; malzemeId: number; tutucu: string | null; cikintiMm: string | null; islem: string | null }
export interface NcAparatSatiri { programId: number; sira: number; malzemeId: number; aciklama: string | null }

const PROGRAM_SUTUNLARI = `id, malzeme_id AS "malzemeId", operasyon_id AS "operasyonId", op_no AS "opNo", program_kimligi AS "programKimligi", on_rota_id AS "onRotaId",
  on_rota_op_no AS "onRotaOpNo", cizim_revizyon_kodu AS "revizyonKodu", ad, kontrol, makine_id AS "makineId",
  cam_yazilimi AS "camYazilimi", cam_dosyasi AS "camDosyasi", sifir_noktasi AS "sifirNoktasi", cevrim_suresi_dk AS "cevrimSuresiDk", durum, aciklama,
  surum, ${zamanMetni('guncelleme')} AS guncelleme, onaylayan_kisi_id AS "onaylayanId", ${zamanMetni('onay')} AS onay`;

// Parçanın rota operasyonuna bağlı programları; yalnız ön rotaya bağlı ya da operasyonsuz program burada yoktur (4077 a).
export function parcaninProgramlari(db: Db, malzemeId: number): Promise<NcProgramSatiri[]> {
  return db.sorgu<NcProgramSatiri>(
    `SELECT ${PROGRAM_SUTUNLARI} FROM proses_nc_programi WHERE malzeme_id = $1 AND op_no IS NOT NULL ORDER BY op_no, lower(ad), id`, [malzemeId]);
}

// Parçası ya da rota operasyonu olmayabilen program (4077 a): kütüphane, tek program ve yazma bu biçimi okur.
export type NcProgramKaydi = Omit<NcProgramSatiri, 'malzemeId' | 'opNo'> & { malzemeId: number | null; opNo: number | null };

// Kaydetmede programın kendisi kilitlenir: aynı programı iki kişinin aynı anda yazması sürümle ayrılır.
export function programKilitle(db: Db, id: number): Promise<NcProgramKaydi | null> {
  return db.tek<NcProgramKaydi>(`SELECT ${PROGRAM_SUTUNLARI} FROM proses_nc_programi WHERE id = $1 FOR UPDATE`, [id]);
}

export function programGetir(db: Db, id: number): Promise<NcProgramKaydi | null> {
  return db.tek<NcProgramKaydi>(`SELECT ${PROGRAM_SUTUNLARI} FROM proses_nc_programi WHERE id = $1`, [id]);
}

// Ön rotaların operasyonlarına bağlı programlar (eski olanlar dahil); ön rota kaydı silinen OP'yi bununla denetler.
export function onRotaProgramlari(db: Db, onRotaIdleri: readonly number[]): Promise<NcProgramKaydi[]> {
  if (onRotaIdleri.length === 0) return Promise.resolve([]);
  return db.sorgu<NcProgramKaydi>(
    `SELECT ${PROGRAM_SUTUNLARI} FROM proses_nc_programi WHERE on_rota_id = ANY($1::int[]) ORDER BY on_rota_op_no, lower(ad), id`, [onRotaIdleri]);
}

// Ön rota bağı (4077 a): yalnız bağ ve parça kartı değişir; program içeriği ve onayı değişmez, sürüm artar.
export function programOnRotaBagla(
  db: Db, id: number, surum: number, bag: { onRotaId: number; opNo: number } | null, malzemeId: number | null, kisiId: number,
): Promise<{ id: number; surum: number } | null> {
  return db.tek<{ id: number; surum: number }>(
    `UPDATE proses_nc_programi SET on_rota_id = $3, on_rota_op_no = $4, malzeme_id = $5, guncelleyen_kisi_id = $6, guncelleme = now(), surum = surum + 1
      WHERE id = $1 AND surum = $2 RETURNING id, surum`,
    [id, surum, bag?.onRotaId ?? null, bag?.opNo ?? null, malzemeId, kisiId]);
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
  programKimligi: string | null;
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
  [y.revizyonKodu, y.ad, y.kontrol, y.makineId, y.camYazilimi, y.camDosyasi, y.sifirNoktasi, y.cevrimSuresiDk, y.durum, y.aciklama, y.programKimligi];

// operasyon: numara defterindeki kaydı; op_no sütunu defterin değişmez numarasını taşır.
export interface ProgramYeri { malzemeId: number | null; operasyon: { id: number; kayitliOpNo: number } | null; onRota: { onRotaId: number; opNo: number } | null }

export async function programEkle(db: Db, yer: ProgramYeri, y: ProgramYazimi, kisiId: number): Promise<{ id: number; surum: number }> {
  const s = await db.tek<{ id: number; surum: number }>(
    `INSERT INTO proses_nc_programi (cizim_revizyon_kodu, ad, kontrol, makine_id, cam_yazilimi, cam_dosyasi, sifir_noktasi, cevrim_suresi_dk, durum, aciklama,
       program_kimligi, malzeme_id, op_no, on_rota_id, on_rota_op_no, olusturan_kisi_id, guncelleyen_kisi_id, operasyon_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $16, $17) RETURNING id, surum`,
    [...YAZIM_DEGERLERI(y), yer.malzemeId, yer.operasyon?.kayitliOpNo ?? null, yer.onRota?.onRotaId ?? null, yer.onRota?.opNo ?? null, kisiId, yer.operasyon?.id ?? null]);
  if (!s) throw new Error('NC programı eklenemedi.');
  return s;
}

// Sürüm koşullu yazma: arada başkası yazdıysa satır dönmez.
export function programGuncelle(db: Db, id: number, surum: number, y: ProgramYazimi, kisiId: number): Promise<{ id: number; surum: number } | null> {
  return db.tek<{ id: number; surum: number }>(
    `UPDATE proses_nc_programi SET cizim_revizyon_kodu = $1, ad = $2, kontrol = $3, makine_id = $4, cam_yazilimi = $5, cam_dosyasi = $6,
       sifir_noktasi = $7, cevrim_suresi_dk = $8, durum = $9, aciklama = $10, program_kimligi = $11, guncelleyen_kisi_id = $14, guncelleme = now(),
       surum = surum + 1, onaylayan_kisi_id = NULL, onay = NULL
     WHERE id = $12 AND surum = $13 RETURNING id, surum`,
    [...YAZIM_DEGERLERI(y), id, surum, kisiId]);
}

// Rota operasyonu bağı (4996): onay önceki yere verildiği için düşer, program yeniden onay ister.
export function programOperasyonaBagla(
  db: Db, id: number, surum: number, operasyon: { id: number; kayitliOpNo: number }, kisiId: number,
): Promise<{ id: number; surum: number } | null> {
  return db.tek<{ id: number; surum: number }>(
    `UPDATE proses_nc_programi SET operasyon_id = $3, op_no = $4, durum = CASE durum WHEN 'onayli' THEN 'dogrulandi' ELSE durum END,
       onaylayan_kisi_id = NULL, onay = NULL, guncelleyen_kisi_id = $5, guncelleme = now(), surum = surum + 1
      WHERE id = $1 AND surum = $2 RETURNING id, surum`,
    [id, surum, operasyon.id, operasyon.kayitliOpNo, kisiId]);
}

// Onay (3923-5): yalnız doğrulanmış program, okunan sürümle; onaylayan ve zaman saklanır.
export function programOnayla(db: Db, id: number, surum: number, kisiId: number): Promise<{ id: number; surum: number } | null> {
  return db.tek<{ id: number; surum: number }>(
    `UPDATE proses_nc_programi SET durum = 'onayli', onaylayan_kisi_id = $3, onay = now(), guncelleyen_kisi_id = $3, guncelleme = now(), surum = surum + 1
      WHERE id = $1 AND surum = $2 RETURNING id, surum`,
    [id, surum, kisiId]);
}

// Onaylanan sürümün değişmez kaydı (3998-3): onaydan hemen sonra satırın bugünkü hâli, takım ve aparat listesiyle donar.
// İçerik biçimi göç 20261130115631'deki doldurmayla aynıdır; doldurmada yalnız programKimligi yoktur.
export async function ncSurumuYaz(db: Db, programId: number): Promise<void> {
  await db.sorgu(
    `INSERT INTO proses_nc_programi_surumu (program_id, surum, operasyon_id, op_no, ad, onaylayan_kisi_id, onay, icerik)
     SELECT p.id, p.surum, p.operasyon_id, p.op_no, p.ad, p.onaylayan_kisi_id, p.onay, jsonb_build_object(
         'bicim', 1,
         'program', jsonb_build_object('programKimligi', p.program_kimligi, 'cizimRevizyonKodu', p.cizim_revizyon_kodu, 'kontrol', p.kontrol, 'makineId', p.makine_id, 'camYazilimi', p.cam_yazilimi,
           'camDosyasi', p.cam_dosyasi, 'sifirNoktasi', p.sifir_noktasi, 'cevrimSuresiDk', p.cevrim_suresi_dk::text, 'aciklama', p.aciklama),
         'takimlar', coalesce((SELECT jsonb_agg(jsonb_build_object('tNo', t.t_no, 'malzemeId', t.malzeme_id, 'tutucu', t.tutucu, 'cikintiMm', t.cikinti_mm::text, 'islem', t.islem) ORDER BY t.sira)
           FROM proses_nc_takimi t WHERE t.program_id = p.id), '[]'::jsonb),
         'aparatlar', coalesce((SELECT jsonb_agg(jsonb_build_object('malzemeId', a.malzeme_id, 'aciklama', a.aciklama) ORDER BY a.sira)
           FROM proses_nc_aparati a WHERE a.program_id = p.id), '[]'::jsonb))
       FROM proses_nc_programi p WHERE p.id = $1`,
    [programId]);
}

// Son iki onaylı sürümün donmuş içeriği, yeni önce. programKimligi yalnız 4952'den sonra yazılan sürümde vardır.
export interface NcSurumIcerigi {
  surum: number; ad: string; operasyonId: number | null; opNo: number;
  icerik: {
    program: { makineId: number | null } & Record<string, unknown>;
    takimlar: ({ tNo: string; malzemeId: number } & Record<string, unknown>)[]; aparatlar: ({ malzemeId: number } & Record<string, unknown>)[];
  };
}
export function sonNcSurumleri(db: Db, programId: number): Promise<NcSurumIcerigi[]> {
  return db.sorgu<NcSurumIcerigi>(
    `SELECT surum, ad, operasyon_id AS "operasyonId", op_no AS "opNo", icerik FROM proses_nc_programi_surumu WHERE program_id = $1 ORDER BY surum DESC LIMIT 2`, [programId]);
}

// operasyonId onayın verildiği operasyondur; 4996 öncesi onayda null ve opNo onay günkü numaradır.
export interface NcSurumKaydi { programId: number; operasyonId: number | null; opNo: number; ad: string; surum: number; onaylayanId: number | null; onay: string | null; takimSayisi: number }

export function parcaninNcSurumleri(db: Db, malzemeId: number): Promise<NcSurumKaydi[]> {
  return db.sorgu<NcSurumKaydi>(
    `SELECT s.program_id AS "programId", s.operasyon_id AS "operasyonId", s.op_no AS "opNo", s.ad, s.surum, s.onaylayan_kisi_id AS "onaylayanId", ${zamanMetni('s.onay')} AS onay,
            jsonb_array_length(s.icerik -> 'takimlar') AS "takimSayisi"
       FROM proses_nc_programi_surumu s JOIN proses_nc_programi p ON p.id = s.program_id
      WHERE p.malzeme_id = $1 ORDER BY s.op_no, s.program_id, s.surum DESC`,
    [malzemeId]);
}

// Program kütüphanesi (3923-5): bütün parçaların programları; eski olanlar sonda.
export function programKutuphanesi(db: Db): Promise<NcProgramKaydi[]> {
  return db.sorgu<NcProgramKaydi>(`SELECT ${PROGRAM_SUTUNLARI} FROM proses_nc_programi ORDER BY durum = 'eski', guncelleme DESC, id DESC`);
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

export interface PfmeaBasligi {
  surum: number; guncelleme: string; guncelleyenId: number; kapsam: string | null; baslangic: string | null; hedefTarih: string | null;
}
export interface PfmeaSatirKaydi {
  sira: number; zincirNo: number; operasyonId: number | null; opNo: number | null; islev: string | null; hataTuru: string; etki: string | null; siddet: number | null; neden: string | null;
  olasilik: number | null; onleme: string | null; tespit: string | null; tespitPuani: number | null; balonNo: number | null;
  nedenIsOgesiSira: number | null; sonraSiddet: number | null; sonraOlasilik: number | null; sonraTespit: number | null; gerekce: string | null;
}
export interface AksiyonKaydi {
  tur: 'onleme' | 'tespit'; metin: string; sorumlu: string | null; sonGun: string | null; durum: 'acik' | 'tamam' | 'iptal';
  tamamlanma: string | null; kanit: string | null; sorumluKisiId: number | null; gorevId: number | null;
}
export interface ApKuraliKaydi { siddetAlt: number; siddetUst: number; olasilikAlt: number; olasilikUst: number; tespitAlt: number; tespitUst: number; oncelik: 'yuksek' | 'orta' | 'dusuk' }

export function pfmeaBasligi(db: Db, malzemeId: number): Promise<PfmeaBasligi | null> {
  return db.tek(
    `SELECT surum, ${zamanMetni('guncelleme')} AS guncelleme, guncelleyen_kisi_id AS "guncelleyenId", kapsam, baslangic::text AS baslangic,
        hedef_tarih::text AS "hedefTarih"
       FROM proses_pfmea WHERE malzeme_id = $1`,
    [malzemeId],
  );
}

export function pfmeaSatirlari(db: Db, malzemeId: number): Promise<PfmeaSatirKaydi[]> {
  return db.sorgu(
    `SELECT sira, zincir_no AS "zincirNo", operasyon_id AS "operasyonId", op_no AS "opNo", islev, hata_turu AS "hataTuru", etki, siddet, neden, olasilik, onleme, tespit, tespit_puani AS "tespitPuani",
        balon_no AS "balonNo", neden_is_ogesi_sira AS "nedenIsOgesiSira", sonra_siddet AS "sonraSiddet", sonra_olasilik AS "sonraOlasilik",
        sonra_tespit AS "sonraTespit", gerekce
       FROM proses_pfmea_satiri WHERE malzeme_id = $1 ORDER BY sira`,
    [malzemeId],
  );
}

export function pfmeaAksiyonlari(db: Db, malzemeId: number): Promise<(AksiyonKaydi & { satirSira: number })[]> {
  return db.sorgu(
    `SELECT satir_sira AS "satirSira", tur, metin, sorumlu, son_gun::text AS "sonGun", durum, tamamlanma::text AS tamamlanma, kanit,
            sorumlu_kisi_id AS "sorumluKisiId", gorev_id AS "gorevId"
       FROM proses_pfmea_aksiyon WHERE malzeme_id = $1 ORDER BY satir_sira, sira`,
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

// Zincir numarası sayacı: yeni zincirlere sırayla numara verir ve sayacı ilerletir. Başlık satırı sürüm artışıyla kilitlidir.
export async function sonZincirNo(db: Db, malzemeId: number): Promise<number> {
  return (await db.tek<{ no: number }>('SELECT son_zincir_no AS no FROM proses_pfmea WHERE malzeme_id = $1', [malzemeId]))?.no ?? 0;
}
export async function sonZincirNoYaz(db: Db, malzemeId: number, no: number): Promise<void> {
  await db.sorgu('UPDATE proses_pfmea SET son_zincir_no = $2 WHERE malzeme_id = $1', [malzemeId, no]);
}

export async function pfmeaSurumuArtir(db: Db, malzemeId: number, surum: number, kisiId: number): Promise<number | null> {
  const r = await db.tek<{ surum: number }>(
    `UPDATE proses_pfmea SET surum = surum + 1, guncelleyen_kisi_id = $3, guncelleme = now() WHERE malzeme_id = $1 AND surum = $2 RETURNING surum`,
    [malzemeId, surum, kisiId],
  );
  return r?.surum ?? null;
}

// Zincirler sırayla yazılır (sıra 1'den); aksiyonlar zincirin yeni sırasına bağlanır. Eski aksiyon sütunları (3848-2) artık boş yazılır.
export async function pfmeaSatirlariYaz(
  db: Db, malzemeId: number, satirlar: readonly (Omit<PfmeaSatirKaydi, 'sira'> & { aksiyonlar: readonly AksiyonKaydi[] })[],
): Promise<void> {
  await db.sorgu('DELETE FROM proses_pfmea_satiri WHERE malzeme_id = $1', [malzemeId]);
  if (satirlar.length === 0) return;
  const s = <K extends keyof Omit<PfmeaSatirKaydi, 'sira'>>(k: K) => satirlar.map((x) => x[k]);
  await db.sorgu(
    `INSERT INTO proses_pfmea_satiri (malzeme_id, sira, op_no, islev, hata_turu, etki, siddet, neden, olasilik, onleme, tespit, tespit_puani, balon_no,
        neden_is_ogesi_sira, sonra_siddet, sonra_olasilik, sonra_tespit, gerekce, zincir_no, operasyon_id)
     SELECT $1, t.sira, t.op, t.islev, t.hata, t.etki, t.s, t.neden, t.o, t.onleme, t.tespit, t.d, t.balon, t.oge, t.ss, t.so, t.sd, t.gerekce, t.zincir, t.operasyon
       FROM unnest($2::int[], $3::text[], $4::text[], $5::text[], $6::smallint[], $7::text[], $8::smallint[], $9::text[], $10::text[], $11::smallint[],
                   $12::int[], $13::int[], $14::smallint[], $15::smallint[], $16::smallint[], $17::text[], $18::int[], $19::int[])
            WITH ORDINALITY AS t(op, islev, hata, etki, s, neden, o, onleme, tespit, d, balon, oge, ss, so, sd, gerekce, zincir, operasyon, sira)`,
    [malzemeId, s('opNo'), s('islev'), s('hataTuru'), s('etki'), s('siddet'), s('neden'), s('olasilik'), s('onleme'), s('tespit'), s('tespitPuani'),
      s('balonNo'), s('nedenIsOgesiSira'), s('sonraSiddet'), s('sonraOlasilik'), s('sonraTespit'), s('gerekce'), s('zincirNo'), s('operasyonId')],
  );
  const a = satirlar.flatMap((z, i) => z.aksiyonlar.map((x, j) => ({ ...x, satir: i + 1, sira: j + 1 })));
  if (a.length === 0) return;
  const k = <K extends keyof (typeof a)[number]>(x: K) => a.map((y) => y[x]);
  await db.sorgu(
    `INSERT INTO proses_pfmea_aksiyon (malzeme_id, satir_sira, sira, tur, metin, sorumlu, son_gun, durum, tamamlanma, kanit, sorumlu_kisi_id, gorev_id)
     SELECT $1, t.satir, t.sira, t.tur, t.metin, t.sorumlu, t.son, t.durum, t.tamam, t.kanit, t.kisi, t.gorev
       FROM unnest($2::int[], $3::int[], $4::text[], $5::text[], $6::text[], $7::date[], $8::text[], $9::date[], $10::text[], $11::int[], $12::int[])
            AS t(satir, sira, tur, metin, sorumlu, son, durum, tamam, kanit, kisi, gorev)`,
    [malzemeId, k('satir'), k('sira'), k('tur'), k('metin'), k('sorumlu'), k('sonGun'), k('durum'), k('tamamlanma'), k('kanit'), k('sorumluKisiId'), k('gorevId')],
  );
}

/* PFMEA adım 1-3 (3923-2) */

export interface EkipKaydi { ad: string; gorev: string | null }
export interface IsOgesiKaydi { sira: number; operasyonId: number | null; opNo: number; tur: 'insan' | 'makine' | 'malzeme' | 'ortam' | 'metot' | 'olcum'; ad: string }
export interface IslevKaydi { sira: number; operasyonId: number | null; opNo: number; isOgesiSira: number | null; metin: string; balonNo: number | null }

export function pfmeaEkibi(db: Db, malzemeId: number): Promise<EkipKaydi[]> {
  return db.sorgu('SELECT ad, gorev FROM proses_pfmea_ekip WHERE malzeme_id = $1 ORDER BY sira', [malzemeId]);
}
export function pfmeaIsOgeleri(db: Db, malzemeId: number): Promise<IsOgesiKaydi[]> {
  return db.sorgu('SELECT sira, operasyon_id AS "operasyonId", op_no AS "opNo", tur, ad FROM proses_pfmea_is_ogesi WHERE malzeme_id = $1 ORDER BY op_no, sira', [malzemeId]);
}
export function pfmeaIslevleri(db: Db, malzemeId: number): Promise<IslevKaydi[]> {
  return db.sorgu(
    'SELECT sira, operasyon_id AS "operasyonId", op_no AS "opNo", is_ogesi_sira AS "isOgesiSira", metin, balon_no AS "balonNo" FROM proses_pfmea_islev WHERE malzeme_id = $1 ORDER BY op_no, sira',
    [malzemeId],
  );
}

export async function pfmeaPlanlamaYaz(
  db: Db, malzemeId: number, p: { kapsam: string | null; baslangic: string | null; hedefTarih: string | null }, ekip: readonly EkipKaydi[],
): Promise<void> {
  await db.sorgu('UPDATE proses_pfmea SET kapsam = $2, baslangic = $3, hedef_tarih = $4 WHERE malzeme_id = $1', [malzemeId, p.kapsam, p.baslangic, p.hedefTarih]);
  await db.sorgu('DELETE FROM proses_pfmea_ekip WHERE malzeme_id = $1', [malzemeId]);
  if (ekip.length === 0) return;
  await db.sorgu(
    `INSERT INTO proses_pfmea_ekip (malzeme_id, sira, ad, gorev)
     SELECT $1, t.sira, t.ad, t.gorev FROM unnest($2::text[], $3::text[]) WITH ORDINALITY AS t(ad, gorev, sira)`,
    [malzemeId, ekip.map((e) => e.ad), ekip.map((e) => e.gorev)],
  );
}

// İş öğeleri sırasıyla korunur (zincirler sıraya bağlıdır): önce işlevler silinir, öğeler güncellenir ya da eklenir, listede olmayan öğe
// silinir (zincirin nedeni olan öğenin silinmesi yabancı anahtarla reddedilir), sonra işlevler yazılır.
export async function pfmeaYapiYaz(db: Db, malzemeId: number, ogeler: readonly IsOgesiKaydi[], islevler: readonly IslevKaydi[]): Promise<void> {
  await db.sorgu('DELETE FROM proses_pfmea_islev WHERE malzeme_id = $1', [malzemeId]);
  await db.sorgu(
    `INSERT INTO proses_pfmea_is_ogesi (malzeme_id, sira, op_no, tur, ad, operasyon_id)
     SELECT $1, t.sira, t.op, t.tur, t.ad, t.operasyon FROM unnest($2::int[], $3::int[], $4::text[], $5::text[], $6::int[]) AS t(sira, op, tur, ad, operasyon)
     ON CONFLICT (malzeme_id, sira) DO UPDATE SET op_no = EXCLUDED.op_no, operasyon_id = EXCLUDED.operasyon_id, tur = EXCLUDED.tur, ad = EXCLUDED.ad`,
    [malzemeId, ogeler.map((o) => o.sira), ogeler.map((o) => o.opNo), ogeler.map((o) => o.tur), ogeler.map((o) => o.ad), ogeler.map((o) => o.operasyonId)],
  );
  await db.sorgu('DELETE FROM proses_pfmea_is_ogesi WHERE malzeme_id = $1 AND NOT (sira = ANY($2::int[]))', [malzemeId, ogeler.map((o) => o.sira)]);
  if (islevler.length === 0) return;
  await db.sorgu(
    `INSERT INTO proses_pfmea_islev (malzeme_id, sira, op_no, is_ogesi_sira, metin, balon_no, operasyon_id)
     SELECT $1, t.sira, t.op, t.oge, t.metin, t.balon, t.operasyon
       FROM unnest($2::int[], $3::int[], $4::int[], $5::text[], $6::int[], $7::int[]) AS t(sira, op, oge, metin, balon, operasyon)`,
    [malzemeId, islevler.map((i) => i.sira), islevler.map((i) => i.opNo), islevler.map((i) => i.isOgesiSira), islevler.map((i) => i.metin), islevler.map((i) => i.balonNo), islevler.map((i) => i.operasyonId)],
  );
}

// Kaynak kimlikliyse o operasyonun, değilse o numarada kimliği boş kalmış kayıtlar taşınır; taşınan kayıt sayısı döner.
export async function pfmeaOperasyonTasi(
  db: Db, malzemeId: number, kaynak: { operasyonId: number | null; opNo: number }, hedef: { operasyonId: number; kayitliOpNo: number },
): Promise<number> {
  return (await db.tek<{ n: number }>(
    `WITH satir AS (UPDATE proses_pfmea_satiri SET operasyon_id = $4, op_no = $5
                     WHERE malzeme_id = $1 AND CASE WHEN $2::int IS NULL THEN operasyon_id IS NULL AND op_no = $3 ELSE operasyon_id = $2 END RETURNING 1),
          oge AS (UPDATE proses_pfmea_is_ogesi SET operasyon_id = $4, op_no = $5
                   WHERE malzeme_id = $1 AND CASE WHEN $2::int IS NULL THEN operasyon_id IS NULL AND op_no = $3 ELSE operasyon_id = $2 END RETURNING 1),
          islev AS (UPDATE proses_pfmea_islev SET operasyon_id = $4, op_no = $5
                     WHERE malzeme_id = $1 AND CASE WHEN $2::int IS NULL THEN operasyon_id IS NULL AND op_no = $3 ELSE operasyon_id = $2 END RETURNING 1)
     SELECT ((SELECT count(*) FROM satir) + (SELECT count(*) FROM oge) + (SELECT count(*) FROM islev))::int AS n`,
    [malzemeId, kaynak.operasyonId, kaynak.opNo, hedef.operasyonId, hedef.kayitliOpNo],
  ))?.n ?? 0;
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

/* PFMEA adım 7 yayın (3923-4) */

export interface YayinOzetKaydi { revizyon: number; pfmeaSurum: number; yayin: string; yayinlayanId: number }

export function pfmeaYayinlari(db: Db, malzemeId: number): Promise<YayinOzetKaydi[]> {
  return db.sorgu(
    `SELECT revizyon, pfmea_surum AS "pfmeaSurum", ${zamanMetni('yayin')} AS yayin, yayinlayan_kisi_id AS "yayinlayanId"
       FROM proses_pfmea_yayin WHERE malzeme_id = $1 ORDER BY revizyon DESC`,
    [malzemeId],
  );
}

export function pfmeaYayini(db: Db, malzemeId: number, revizyon: number): Promise<(YayinOzetKaydi & { icerik: unknown }) | null> {
  return db.tek(
    `SELECT revizyon, pfmea_surum AS "pfmeaSurum", ${zamanMetni('yayin')} AS yayin, yayinlayan_kisi_id AS "yayinlayanId", icerik
       FROM proses_pfmea_yayin WHERE malzeme_id = $1 AND revizyon = $2`,
    [malzemeId, revizyon],
  );
}

// Son yayının gerekçeleri; 4967 öncesi yayında alan yoktur.
export async function sonYayinBosOperasyonlari(db: Db, malzemeId: number): Promise<{ operasyonId: number; gerekce: string }[]> {
  return (await db.tek<{ liste: { operasyonId: number; gerekce: string }[] | null }>(
    `SELECT icerik -> 'bosOperasyonlar' AS liste FROM proses_pfmea_yayin WHERE malzeme_id = $1 ORDER BY revizyon DESC LIMIT 1`, [malzemeId],
  ))?.liste ?? [];
}

// Yayın PFMEA başlığını kilitler: araya giren kayıt yayın bitene kadar bekler, donan içerik tek sürümden okunur.
export function pfmeaKilitle(db: Db, malzemeId: number): Promise<{ surum: number } | null> {
  return db.tek('SELECT surum FROM proses_pfmea WHERE malzeme_id = $1 FOR UPDATE', [malzemeId]);
}

// Revizyon parça başına bir artar; aynı anda iki yayında ikincisi birincil anahtarda ya da sürüm tekilliğinde düşer (409).
export async function pfmeaYayinYaz(db: Db, malzemeId: number, pfmeaSurum: number, kisiId: number, icerik: unknown): Promise<number> {
  const r = await db.tek<{ revizyon: number }>(
    `INSERT INTO proses_pfmea_yayin (malzeme_id, revizyon, pfmea_surum, yayinlayan_kisi_id, icerik)
     SELECT $1, coalesce(max(revizyon), 0) + 1, $2, $3, $4::jsonb FROM proses_pfmea_yayin WHERE malzeme_id = $1
     RETURNING revizyon`,
    [malzemeId, pfmeaSurum, kisiId, JSON.stringify(icerik)],
  );
  return r!.revizyon;
}

/* ---------------- Açan ve düzenleyen (5047) ---------------- */

const IZ_TABLOLARI = {
  kesme: { tablo: 'proses_kesme_degeri', kimlik: 'id' },
  kural: { tablo: 'proses_operasyon_kurali', kimlik: 'id' },
  nc: { tablo: 'proses_nc_programi', kimlik: 'id' },
  onRota: { tablo: 'proses_on_rota', kimlik: 'id' },
  pfmea: { tablo: 'proses_pfmea', kimlik: 'malzeme_id' },
} as const;
export type IzliProsesListesi = keyof typeof IZ_TABLOLARI;
export interface ProsesIzi { kimlik: number; acanId: number; acilis: string; duzenleyenId: number; duzenleme: string }
export function prosesIzleri(db: Db, liste: IzliProsesListesi): Promise<ProsesIzi[]> {
  const { tablo, kimlik } = IZ_TABLOLARI[liste];
  return db.sorgu<ProsesIzi>(
    `SELECT ${kimlik} AS kimlik, olusturan_kisi_id AS "acanId", ${zamanMetni('olusturma')} AS acilis,
       guncelleyen_kisi_id AS "duzenleyenId", ${zamanMetni('guncelleme')} AS duzenleme FROM ${tablo}`);
}

/* ---------------- Proses panosu (3923-1) ---------------- */

export interface PfmeaPanoSatiri { malzemeId: number; siddet: number | null; olasilik: number | null; tespitPuani: number | null; aksiyon: number; acik: number; geciken: number; gerekce: boolean }

// Başlatılmış her PFMEA en az bir satırla döner; zinciri olmayan kayıt tek `bos` satırdır.
// Son günü bugün olan aksiyon gecikmiş sayılmaz.
export function pfmeaPanoSatirlari(db: Db, bugun: string): Promise<(PfmeaPanoSatiri & { bos: boolean })[]> {
  return db.sorgu(
    `SELECT p.malzeme_id AS "malzemeId", s.siddet, s.olasilik, s.tespit_puani AS "tespitPuani",
        (SELECT count(*) FILTER (WHERE a.durum <> 'iptal') FROM proses_pfmea_aksiyon a WHERE a.malzeme_id = s.malzeme_id AND a.satir_sira = s.sira)::int AS aksiyon,
        (SELECT count(*) FILTER (WHERE a.durum = 'acik') FROM proses_pfmea_aksiyon a WHERE a.malzeme_id = s.malzeme_id AND a.satir_sira = s.sira)::int AS acik,
        (SELECT count(*) FILTER (WHERE a.durum = 'acik' AND a.son_gun < $1::date) FROM proses_pfmea_aksiyon a WHERE a.malzeme_id = s.malzeme_id AND a.satir_sira = s.sira)::int AS geciken,
        s.gerekce IS NOT NULL AS gerekce, s.sira IS NULL AS bos
       FROM proses_pfmea p LEFT JOIN proses_pfmea_satiri s ON s.malzeme_id = p.malzeme_id
      ORDER BY p.malzeme_id, s.sira`,
    [bugun],
  );
}

export function ncPanoSatirlari(db: Db): Promise<{ malzemeId: number; program: number; onaysiz: number }[]> {
  return db.sorgu(
    `SELECT malzeme_id AS "malzemeId", count(*)::int AS program, count(*) FILTER (WHERE durum IN ('taslak', 'dogrulandi') OR (op_no IS NOT NULL AND operasyon_id IS NULL))::int AS onaysiz
       FROM proses_nc_programi WHERE durum <> 'eski' AND malzeme_id IS NOT NULL GROUP BY malzeme_id`,
  );
}

/* ---------------- Ön rota (3958) ---------------- */

export interface OnRotaSatiri {
  id: number;
  tanim: string;
  malzemeNo: number | null;
  hamMalzeme: string | null;
  hamOlcu: string | null;
  sartnameNotu: string | null;
  ustId: number | null;
  balonNo: number | null;
  miktar: string | null;
  teminTipi: OnRotaTeminTipi;
  sertifikalar: OnRotaSertifikasi[];
  notlar: string | null;
  durum: OnRotaDurumu;
  surum: number;
  guncelleme: string;
  guncelleyenId: number;
  onay: string | null;
  onaylayanId: number | null;
}

export interface OnRotaOperasyonSatiri {
  onRotaId: number;
  opNo: number;
  sinif: OnRotaSinifi;
  operasyonTipiId: number | null;
  tanim: string | null;
  disIslem: string | null;
  disTur: OnRotaDisTuru | null;
  standart: string | null;
  istasyonId: number | null;
  aparat: OnRotaAparati | null;
  takim: OnRotaTakimi | null;
  takimNotu: string | null;
  olcumAleti: OnRotaOlcumAleti | null;
  ayarDk: string | null;
  birimDk: string | null;
  onerilenAyarDk: string | null;
  onerilenBirimDk: string | null;
}

const ON_ROTA_SUTUNLARI = `id, tanim, malzeme_no AS "malzemeNo", ham_malzeme AS "hamMalzeme", ham_olcu AS "hamOlcu", sartname_notu AS "sartnameNotu",
  ust_id AS "ustId", balon_no AS "balonNo", miktar, temin_tipi AS "teminTipi", sertifikalar, notlar, durum, surum, ${zamanMetni('guncelleme')} AS guncelleme, guncelleyen_kisi_id AS "guncelleyenId", ${zamanMetni('onay')} AS onay,
  onaylayan_kisi_id AS "onaylayanId"`;

export function onRotalar(db: Db): Promise<OnRotaSatiri[]> {
  return db.sorgu<OnRotaSatiri>(`SELECT ${ON_ROTA_SUTUNLARI} FROM proses_on_rota ORDER BY guncelleme DESC, id DESC`);
}

// Parça kartının en son güncellenen ön rotası (4205-D5b APQP kanıtı): sürüm, durum ve son kayıt anı.
export function malzemeninSonOnRotasi(db: Db, malzemeNo: number): Promise<{ surum: number; durum: OnRotaDurumu; guncelleme: string } | null> {
  return db.tek<{ surum: number; durum: OnRotaDurumu; guncelleme: string }>(
    `SELECT surum, durum, ${zamanMetni('guncelleme')} AS guncelleme FROM proses_on_rota WHERE malzeme_no = $1 ORDER BY guncelleme DESC, id DESC LIMIT 1`, [malzemeNo]);
}

export function onRotaTanimlari(db: Db, idler: readonly number[]): Promise<{ id: number; tanim: string }[]> {
  if (idler.length === 0) return Promise.resolve([]);
  return db.sorgu<{ id: number; tanim: string }>('SELECT id, tanim FROM proses_on_rota WHERE id = ANY($1::int[])', [idler]);
}

export function onRotaBul(db: Db, id: number, kilitle = false): Promise<OnRotaSatiri | null> {
  return db.tek<OnRotaSatiri>(`SELECT ${ON_ROTA_SUTUNLARI} FROM proses_on_rota WHERE id = $1${kilitle ? ' FOR UPDATE' : ''}`, [id]);
}

export function onRotaOperasyonlari(db: Db, onRotaIdleri: readonly number[]): Promise<OnRotaOperasyonSatiri[]> {
  if (onRotaIdleri.length === 0) return Promise.resolve([]);
  return db.sorgu<OnRotaOperasyonSatiri>(
    `SELECT on_rota_id AS "onRotaId", op_no AS "opNo", sinif, operasyon_tipi_id AS "operasyonTipiId", tanim, dis_islem AS "disIslem", dis_tur AS "disTur", standart,
            istasyon_id AS "istasyonId", aparat, takim, takim_notu AS "takimNotu", olcum_aleti AS "olcumAleti", ayar_dk AS "ayarDk", birim_dk AS "birimDk",
            onerilen_ayar_dk AS "onerilenAyarDk", onerilen_birim_dk AS "onerilenBirimDk"
       FROM proses_on_rota_operasyonu WHERE on_rota_id = ANY($1::int[]) ORDER BY on_rota_id, op_no`, [onRotaIdleri]);
}

export function onRotaMakineleri(db: Db, onRotaIdleri: readonly number[]): Promise<{ onRotaId: number; opNo: number; makineId: number }[]> {
  if (onRotaIdleri.length === 0) return Promise.resolve([]);
  return db.sorgu<{ onRotaId: number; opNo: number; makineId: number }>(
    `SELECT on_rota_id AS "onRotaId", op_no AS "opNo", makine_id AS "makineId" FROM proses_on_rota_makinesi
      WHERE on_rota_id = ANY($1::int[]) ORDER BY on_rota_id, op_no, makine_id`, [onRotaIdleri]);
}

// Kartı olan parçaların onaylı NC programı bulunan operasyonları; operasyonu belirsiz program sayılmaz; "yeni NC gerekli" sayımı için.
export function onayliNcOperasyonlari(db: Db, malzemeIdleri: readonly number[]): Promise<{ malzemeId: number; operasyonId: number; opNo: number }[]> {
  if (malzemeIdleri.length === 0) return Promise.resolve([]);
  return db.sorgu<{ malzemeId: number; operasyonId: number; opNo: number }>(
    `SELECT DISTINCT malzeme_id AS "malzemeId", operasyon_id AS "operasyonId", op_no AS "opNo" FROM proses_nc_programi
      WHERE durum = 'onayli' AND operasyon_id IS NOT NULL AND malzeme_id = ANY($1::int[])`,
    [malzemeIdleri]);
}

export interface OnRotaYazimi {
  tanim: string; malzemeNo: number | null; hamMalzeme: string | null; hamOlcu: string | null; sartnameNotu: string | null;
  ustId: number | null; balonNo: number | null; miktar: number | null; teminTipi: OnRotaTeminTipi; sertifikalar: readonly OnRotaSertifikasi[]; notlar: string | null;
}
const YAZIM = (y: OnRotaYazimi) => [y.tanim, y.malzemeNo, y.hamMalzeme, y.hamOlcu, y.sartnameNotu, y.ustId, y.balonNo, y.miktar, y.teminTipi, y.sertifikalar, y.notlar];

// Seçilen üstten köke kimlikler (üstün kendisi ilk); döngülü veride sınırda durur.
export async function ustZinciri(db: Db, ustId: number): Promise<number[]> {
  return (await db.sorgu<{ id: number }>(
    `WITH RECURSIVE z (id, ust_id, derinlik) AS (
       SELECT id, ust_id, 1 FROM proses_on_rota WHERE id = $1
       UNION ALL SELECT r.id, r.ust_id, z.derinlik + 1 FROM proses_on_rota r JOIN z ON r.id = z.ust_id WHERE z.derinlik < 20)
     SELECT id FROM z ORDER BY derinlik`, [ustId])).map((x) => x.id);
}

// Kaydın altındaki en derin dal (altı yoksa 0).
export async function altDerinlik(db: Db, id: number): Promise<number> {
  const s = await db.tek<{ derinlik: number }>(
    `WITH RECURSIVE a (id, derinlik) AS (
       SELECT id, 1 FROM proses_on_rota WHERE ust_id = $1
       UNION ALL SELECT r.id, a.derinlik + 1 FROM proses_on_rota r JOIN a ON r.ust_id = a.id WHERE a.derinlik < 20)
     SELECT coalesce(max(derinlik), 0)::int AS derinlik FROM a`, [id]);
  return s?.derinlik ?? 0;
}

export async function onRotaEkle(db: Db, y: OnRotaYazimi, kisiId: number): Promise<{ id: number; surum: number }> {
  const s = await db.tek<{ id: number; surum: number }>(
    `INSERT INTO proses_on_rota (tanim, malzeme_no, ham_malzeme, ham_olcu, sartname_notu, ust_id, balon_no, miktar, temin_tipi, sertifikalar, notlar,
       olusturan_kisi_id, guncelleyen_kisi_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $12) RETURNING id, surum`,
    [...YAZIM(y), kisiId]);
  if (!s) throw new Error('Ön rota eklenemedi.');
  return s;
}

// Sürüm koşullu yazma; onaylı ön rota düzenlenince taslağa döner (onay düşer).
export function onRotaGuncelle(db: Db, id: number, surum: number, y: OnRotaYazimi, kisiId: number): Promise<{ id: number; surum: number } | null> {
  return db.tek<{ id: number; surum: number }>(
    `UPDATE proses_on_rota SET tanim = $1, malzeme_no = $2, ham_malzeme = $3, ham_olcu = $4, sartname_notu = $5, ust_id = $6, balon_no = $7, miktar = $8,
       temin_tipi = $9, sertifikalar = $10, notlar = $11, guncelleyen_kisi_id = $14,
       guncelleme = now(), surum = surum + 1, durum = 'taslak', onaylayan_kisi_id = NULL, onay = NULL
     WHERE id = $12 AND surum = $13 AND durum <> 'aktarildi' RETURNING id, surum`,
    [...YAZIM(y), id, surum, kisiId]);
}

export function onRotaOnayla(db: Db, id: number, surum: number, kisiId: number): Promise<{ id: number; surum: number } | null> {
  return db.tek<{ id: number; surum: number }>(
    `UPDATE proses_on_rota SET durum = 'onayli', onaylayan_kisi_id = $3, onay = now(), guncelleyen_kisi_id = $3, guncelleme = now(), surum = surum + 1
      WHERE id = $1 AND surum = $2 AND durum = 'taslak' RETURNING id, surum`, [id, surum, kisiId]);
}

// Doğrudan alt parçalar (aktarımda girdi olur).
export function onRotaAltlari(db: Db, id: number): Promise<{ tanim: string; malzemeNo: number | null; miktar: string | null }[]> {
  return db.sorgu<{ tanim: string; malzemeNo: number | null; miktar: string | null }>(
    `SELECT tanim, malzeme_no AS "malzemeNo", miktar FROM proses_on_rota WHERE ust_id = $1 ORDER BY balon_no NULLS LAST, id`, [id]);
}

// Aktarılan ön rota donar: yalnız onaylıdan, sürüm koşullu.
export function onRotaAktarildi(db: Db, id: number, surum: number, kisiId: number): Promise<{ id: number; surum: number } | null> {
  return db.tek<{ id: number; surum: number }>(
    `UPDATE proses_on_rota SET durum = 'aktarildi', guncelleyen_kisi_id = $3, guncelleme = now(), surum = surum + 1
      WHERE id = $1 AND surum = $2 AND durum = 'onayli' RETURNING id, surum`, [id, surum, kisiId]);
}

export interface OnRotaOperasyonYazimi {
  opNo: number; sinif: OnRotaSinifi; operasyonTipiId: number | null; tanim: string | null; disIslem: string | null; disTur: OnRotaDisTuru | null; standart: string | null;
  istasyonId: number | null; makineIdleri: readonly number[]; aparat: OnRotaAparati | null; takim: OnRotaTakimi | null; takimNotu: string | null;
  olcumAleti: OnRotaOlcumAleti | null; ayarDk: number | null; birimDk: number | null; onerilenAyarDk: number | null; onerilenBirimDk: number | null;
}

// Operasyonlar ve makineleri bütün yazılır (sürüm ana satırdadır); makine satırları operasyonla birlikte silinir.
export async function onRotaOperasyonlariYaz(db: Db, onRotaId: number, o: readonly OnRotaOperasyonYazimi[]): Promise<void> {
  await db.sorgu('DELETE FROM proses_on_rota_operasyonu WHERE on_rota_id = $1', [onRotaId]);
  if (o.length === 0) return;
  await db.sorgu(
    `INSERT INTO proses_on_rota_operasyonu (on_rota_id, op_no, sinif, operasyon_tipi_id, tanim, dis_islem, standart, istasyon_id, aparat, takim,
       takim_notu, olcum_aleti, ayar_dk, birim_dk, dis_tur, onerilen_ayar_dk, onerilen_birim_dk)
     SELECT $1, x.* FROM unnest($2::int[], $3::text[], $4::int[], $5::text[], $6::text[], $7::text[], $8::int[], $9::text[], $10::text[], $11::text[],
       $12::text[], $13::numeric[], $14::numeric[], $15::text[], $16::numeric[], $17::numeric[])
       AS x (op_no, sinif, operasyon_tipi_id, tanim, dis_islem, standart, istasyon_id, aparat, takim, takim_notu, olcum_aleti, ayar_dk, birim_dk, dis_tur,
         onerilen_ayar_dk, onerilen_birim_dk)`,
    [onRotaId, o.map((x) => x.opNo), o.map((x) => x.sinif), o.map((x) => x.operasyonTipiId), o.map((x) => x.tanim), o.map((x) => x.disIslem),
      o.map((x) => x.standart), o.map((x) => x.istasyonId), o.map((x) => x.aparat), o.map((x) => x.takim), o.map((x) => x.takimNotu),
      o.map((x) => x.olcumAleti), o.map((x) => x.ayarDk), o.map((x) => x.birimDk), o.map((x) => x.disTur),
      o.map((x) => x.onerilenAyarDk), o.map((x) => x.onerilenBirimDk)]);
  const makineler = o.flatMap((x) => x.makineIdleri.map((m) => ({ opNo: x.opNo, m })));
  if (makineler.length === 0) return;
  await db.sorgu(
    `INSERT INTO proses_on_rota_makinesi (on_rota_id, op_no, makine_id) SELECT $1, x.op_no, x.makine_id FROM unnest($2::int[], $3::int[]) AS x (op_no, makine_id)`,
    [onRotaId, makineler.map((x) => x.opNo), makineler.map((x) => x.m)]);
}

/* ---------------- eBOM madde listesi (4187 a) ---------------- */

export interface OnRotaMaddeSatiri {
  maddeNo: number; kritiklik: number | null; tur: string | null; aciklama: string; islemTuru: string | null; islem: string | null;
  adet: string | null; stokOlculeri: string | null; operasyon: string | null; ayarDk: string | null; islemDk: string | null;
  notlar: string | null; tezgah: string | null; standart: string | null; talimat: string | null;
}
export interface OnRotaMaddeYazimi extends Omit<OnRotaMaddeSatiri, 'adet' | 'ayarDk' | 'islemDk'> { adet: number | null; ayarDk: number | null; islemDk: number | null }

export function onRotaMaddeleri(db: Db, onRotaId: number): Promise<OnRotaMaddeSatiri[]> {
  return db.sorgu<OnRotaMaddeSatiri>(
    `SELECT madde_no AS "maddeNo", kritiklik, tur, aciklama, islem_turu AS "islemTuru", islem, adet, stok_olculeri AS "stokOlculeri", operasyon,
       ayar_dk AS "ayarDk", islem_dk AS "islemDk", notlar, tezgah, standart, talimat
       FROM proses_on_rota_maddesi WHERE on_rota_id = $1 ORDER BY madde_no`, [onRotaId]);
}

// Liste bütün yazılır; ön rotanın sürümünü ayrıca artıran çağıran (onRotaSurumIlerlet) aynı işlemdedir.
export async function onRotaMaddeleriYaz(db: Db, onRotaId: number, m: readonly OnRotaMaddeYazimi[]): Promise<void> {
  await db.sorgu('DELETE FROM proses_on_rota_maddesi WHERE on_rota_id = $1', [onRotaId]);
  if (m.length === 0) return;
  await db.sorgu(
    `INSERT INTO proses_on_rota_maddesi (on_rota_id, madde_no, kritiklik, tur, aciklama, islem_turu, islem, adet, stok_olculeri, operasyon, ayar_dk, islem_dk,
       notlar, tezgah, standart, talimat)
     SELECT $1, x.* FROM unnest($2::int[], $3::int[], $4::text[], $5::text[], $6::text[], $7::text[], $8::numeric[], $9::text[], $10::text[], $11::numeric[],
       $12::numeric[], $13::text[], $14::text[], $15::text[], $16::text[])
       AS x (madde_no, kritiklik, tur, aciklama, islem_turu, islem, adet, stok_olculeri, operasyon, ayar_dk, islem_dk, notlar, tezgah, standart, talimat)`,
    [onRotaId, m.map((x) => x.maddeNo), m.map((x) => x.kritiklik), m.map((x) => x.tur), m.map((x) => x.aciklama), m.map((x) => x.islemTuru),
      m.map((x) => x.islem), m.map((x) => x.adet), m.map((x) => x.stokOlculeri), m.map((x) => x.operasyon), m.map((x) => x.ayarDk),
      m.map((x) => x.islemDk), m.map((x) => x.notlar), m.map((x) => x.tezgah), m.map((x) => x.standart), m.map((x) => x.talimat)]);
}

// Madde listesi değişince ön rota da değişmiş sayılır: sürüm artar, onaylı taslağa döner (onay düşer), aktarılmış yazılmaz.
export function onRotaSurumIlerlet(db: Db, id: number, surum: number, kisiId: number): Promise<{ id: number; surum: number } | null> {
  return db.tek<{ id: number; surum: number }>(
    `UPDATE proses_on_rota SET guncelleyen_kisi_id = $3, guncelleme = now(), surum = surum + 1, durum = 'taslak', onaylayan_kisi_id = NULL, onay = NULL
      WHERE id = $1 AND surum = $2 AND durum <> 'aktarildi' RETURNING id, surum`, [id, surum, kisiId]);
}

// Operasyon kuralları (4406, CAPP K2): sıra, sonra kimlik. Operasyon tipi künyesini çağıran istasyonlar disari'dan ekler.
export interface OperasyonKuraliSatiri {
  id: number; sira: number; kosul: KuralKosulu; esik: string | null; deger: string | null; operasyonTipiId: number; tanim: string | null; aktif: boolean;
  surum: number; guncelleme: string; guncelleyenId: number;
}
export function operasyonKurallari(db: Db): Promise<OperasyonKuraliSatiri[]> {
  return db.sorgu<OperasyonKuraliSatiri>(
    `SELECT id, sira, kosul, esik::text AS esik, deger, operasyon_tipi_id AS "operasyonTipiId", tanim, aktif, surum, ${zamanMetni('guncelleme')} AS guncelleme,
       guncelleyen_kisi_id AS "guncelleyenId"
       FROM proses_operasyon_kurali ORDER BY sira, id`);
}

export interface OperasyonKuraliYazimi { sira: number; kosul: KuralKosulu; esik: number | null; deger: string | null; operasyonTipiId: number; tanim: string | null }
const KURAL_YAZIMI = (y: OperasyonKuraliYazimi) => [y.sira, y.kosul, y.esik, y.deger, y.operasyonTipiId, y.tanim];

export function operasyonKuraliBul(db: Db, id: number): Promise<{ id: number; operasyonTipiId: number; surum: number } | null> {
  return db.tek<{ id: number; operasyonTipiId: number; surum: number }>(
    'SELECT id, operasyon_tipi_id AS "operasyonTipiId", surum FROM proses_operasyon_kurali WHERE id = $1', [id]);
}

export async function operasyonKuraliEkle(db: Db, y: OperasyonKuraliYazimi, kisiId: number): Promise<{ id: number; surum: number }> {
  const s = await db.tek<{ id: number; surum: number }>(
    `INSERT INTO proses_operasyon_kurali (sira, kosul, esik, deger, operasyon_tipi_id, tanim, olusturan_kisi_id, guncelleyen_kisi_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $7) RETURNING id, surum`, [...KURAL_YAZIMI(y), kisiId]);
  if (!s) throw new Error('Operasyon kuralı eklenemedi.');
  return s;
}

// Sürüm koşullu yazma: arada başkası kaydettiyse satır dönmez (409).
export function operasyonKuraliGuncelle(
  db: Db, id: number, surum: number, y: OperasyonKuraliYazimi & { aktif: boolean }, kisiId: number,
): Promise<{ id: number; surum: number } | null> {
  return db.tek<{ id: number; surum: number }>(
    `UPDATE proses_operasyon_kurali SET sira = $1, kosul = $2, esik = $3, deger = $4, operasyon_tipi_id = $5, tanim = $6, aktif = $7,
       guncelleyen_kisi_id = $8, guncelleme = now(), surum = surum + 1
     WHERE id = $9 AND surum = $10 RETURNING id, surum`, [...KURAL_YAZIMI(y), y.aktif, kisiId, id, surum]);
}

// Kesme değerleri (4409, CAPP K5).
export interface KesmeDegeriYazimi {
  malzemeGrubu: KesmeMalzemeGrubu; takimSinifi: KesmeTakimSinifi; capAlt: number | null; capUst: number | null; takimMalzemesi: TakimMalzemesi;
  isleme: KesmeIslemesi; vc: number; ilerleme: number; kaynak: string;
}
export interface KesmeDegeriSatiri extends Omit<KesmeDegeriYazimi, 'capAlt' | 'capUst' | 'vc' | 'ilerleme'> {
  id: number; capAlt: string | null; capUst: string | null; vc: string; ilerleme: string; aktif: boolean; surum: number; guncelleme: string; guncelleyenId: number;
}
export function kesmeDegerleri(db: Db): Promise<KesmeDegeriSatiri[]> {
  return db.sorgu<KesmeDegeriSatiri>(
    `SELECT id, malzeme_grubu AS "malzemeGrubu", takim_sinifi AS "takimSinifi", cap_alt::text AS "capAlt", cap_ust::text AS "capUst",
       takim_malzemesi AS "takimMalzemesi", isleme, vc::text AS vc, ilerleme::text AS ilerleme, kaynak, aktif, surum,
       ${zamanMetni('guncelleme')} AS guncelleme, guncelleyen_kisi_id AS "guncelleyenId"
       FROM proses_kesme_degeri
      ORDER BY array_position(ARRAY['P', 'M', 'K', 'N', 'S', 'H'], malzeme_grubu), takim_sinifi, cap_alt, cap_ust, takim_malzemesi, isleme, id`);
}

export async function kesmeDegerleriniKilitle(db: Db): Promise<void> {
  await db.sorgu('LOCK TABLE proses_kesme_degeri IN SHARE ROW EXCLUSIVE MODE');
}

const KESME_YAZIMI = (y: KesmeDegeriYazimi) =>
  [y.malzemeGrubu, y.takimSinifi, y.capAlt, y.capUst, y.takimMalzemesi, y.isleme, y.vc, y.ilerleme, y.kaynak];

export async function kesmeDegeriSurumu(db: Db, id: number): Promise<number | null> {
  return (await db.tek<{ surum: number }>('SELECT surum FROM proses_kesme_degeri WHERE id = $1', [id]))?.surum ?? null;
}

export async function kesmeDegeriEkle(db: Db, y: KesmeDegeriYazimi, kisiId: number): Promise<{ id: number; surum: number }> {
  const s = await db.tek<{ id: number; surum: number }>(
    `INSERT INTO proses_kesme_degeri (malzeme_grubu, takim_sinifi, cap_alt, cap_ust, takim_malzemesi, isleme, vc, ilerleme, kaynak, olusturan_kisi_id, guncelleyen_kisi_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $10) RETURNING id, surum`, [...KESME_YAZIMI(y), kisiId]);
  if (!s) throw new Error('Kesme değeri eklenemedi.');
  return s;
}

export function kesmeDegeriGuncelle(
  db: Db, id: number, surum: number, y: KesmeDegeriYazimi & { aktif: boolean }, kisiId: number,
): Promise<{ id: number; surum: number } | null> {
  return db.tek<{ id: number; surum: number }>(
    `UPDATE proses_kesme_degeri SET malzeme_grubu = $1, takim_sinifi = $2, cap_alt = $3, cap_ust = $4, takim_malzemesi = $5, isleme = $6, vc = $7,
       ilerleme = $8, kaynak = $9, aktif = $10, guncelleyen_kisi_id = $11, guncelleme = now(), surum = surum + 1
     WHERE id = $12 AND surum = $13 RETURNING id, surum`, [...KESME_YAZIMI(y), y.aktif, kisiId, id, surum]);
}

import type { Db } from '#cekirdek/db.ts';
import { islemKilidiAl } from '#cekirdek/kilit.ts';
import { adSirasi, adSirasiBirlesimi, durumSirasi, siralamaSql } from '#cekirdek/liste.ts';
import type { Dilim, SiralamaIstegi, SiralamaTanimi } from '#cekirdek/liste.ts';
import { zamanMetni } from '#cekirdek/zaman.ts';
import { duzeltmeSatiriSemasi, PLANLI_DURUS_TEKRARLARI } from '#paylasilan/sozlesme/vardiya.ts';
import type { DuzeltmeSatiri, PlanliDurusKapsami, PlanliDurusListeSorgusu, PlanliDurusTekrari } from '#paylasilan/sozlesme/vardiya.ts';
import type { DurusTekrari, Duzeltme, IleriDegisiklik, MatrisSatiri, SakliDuzen } from './kurallar.ts';

export interface VardiyaSatiri { id: number; ad: string; baslangic: string; bitis: string; aktif: boolean; surum: number }
export interface TakvimGunuSatiri { tarih: string; tur: 'tatil' | 'kapali'; ad: string | null }
export interface VardiyaYazimi { ad: string; baslangic: string; bitis: string; aktif: boolean }

const SAAT = (s: string) => `to_char(${s}, 'HH24:MI')`;
const VARDIYA_SUTUNLARI = `id, ad, ${SAAT('baslangic')} AS baslangic, ${SAAT('bitis')} AS bitis, aktif, surum`;

export const vardiyalar = (db: Db): Promise<VardiyaSatiri[]> =>
  db.sorgu<VardiyaSatiri>(`SELECT ${VARDIYA_SUTUNLARI} FROM vardiya ORDER BY baslangic, id`);

export const matris = (db: Db): Promise<MatrisSatiri[]> =>
  db.sorgu<MatrisSatiri>('SELECT is_merkezi_id AS "isMerkeziId", gun, vardiya_id AS "vardiyaId" FROM vardiya_matrisi ORDER BY is_merkezi_id, gun, vardiya_id');

export const gunler = (db: Db): Promise<TakvimGunuSatiri[]> =>
  db.sorgu<TakvimGunuSatiri>('SELECT tarih, tur, ad FROM vardiya_takvim_gunu ORDER BY tarih');

export async function vardiyaEkle(db: Db, v: VardiyaYazimi): Promise<number> {
  const satir = await db.tek<{ id: number }>('INSERT INTO vardiya (ad, baslangic, bitis, aktif) VALUES ($1, $2, $3, $4) RETURNING id',
    [v.ad, v.baslangic, v.bitis, v.aktif]);
  return satir!.id;
}

// Sürüm koşullu yazma: satır dönmezse kayıt yoktur ya da sürümü ilerlemiştir (ayrımı servis yapar).
export async function vardiyaGuncelle(db: Db, id: number, v: VardiyaYazimi & { surum: number }): Promise<{ id: number } | null> {
  return db.tek<{ id: number }>('UPDATE vardiya SET ad = $2, baslangic = $3, bitis = $4, aktif = $5, surum = surum + 1 WHERE id = $1 AND surum = $6 RETURNING id',
    [id, v.ad, v.baslangic, v.bitis, v.aktif, v.surum]);
}

export async function vardiyaVarMi(db: Db, id: number): Promise<boolean> {
  return (await db.tek('SELECT 1 FROM vardiya WHERE id = $1', [id])) !== null;
}

export async function molalariYaz(db: Db, vardiyaId: number, liste: readonly { baslangic: string; bitis: string }[]): Promise<void> {
  await db.sorgu('DELETE FROM vardiya_molasi WHERE vardiya_id = $1', [vardiyaId]);
  if (liste.length) {
    await db.sorgu('INSERT INTO vardiya_molasi (vardiya_id, baslangic, bitis) SELECT $1, b, s FROM unnest($2::time[], $3::time[]) AS m (b, s)',
      [vardiyaId, liste.map((m) => m.baslangic), liste.map((m) => m.bitis)]);
  }
}

export async function matrisYaz(db: Db, isMerkeziId: number, gun: number, vardiyaId: number, acik: boolean): Promise<void> {
  if (acik) {
    await db.sorgu('INSERT INTO vardiya_matrisi (is_merkezi_id, gun, vardiya_id) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING', [isMerkeziId, gun, vardiyaId]);
  } else {
    await db.sorgu('DELETE FROM vardiya_matrisi WHERE is_merkezi_id = $1 AND gun = $2 AND vardiya_id = $3', [isMerkeziId, gun, vardiyaId]);
  }
}

// Hedeflerin bütün satırları silinir, verilen satırlar yazılır (haftayı uygula).
export async function matrisiYenidenYaz(db: Db, hedefler: readonly number[], satirlar: readonly MatrisSatiri[]): Promise<void> {
  await db.sorgu('DELETE FROM vardiya_matrisi WHERE is_merkezi_id = ANY($1::int[])', [hedefler]);
  if (satirlar.length) {
    await db.sorgu('INSERT INTO vardiya_matrisi (is_merkezi_id, gun, vardiya_id) SELECT * FROM unnest($1::int[], $2::smallint[], $3::int[])',
      [satirlar.map((s) => s.isMerkeziId), satirlar.map((s) => s.gun), satirlar.map((s) => s.vardiyaId)]);
  }
}

// Haftayı uygulayan komut aynı anda gelen matris yazısıyla karışmasın: matrisin tamamı tek kilitle yazılır.
export async function matrisiKilitle(db: Db): Promise<void> {
  await db.sorgu('LOCK TABLE vardiya_matrisi IN SHARE ROW EXCLUSIVE MODE');
}

export async function gunYaz(db: Db, g: TakvimGunuSatiri): Promise<void> {
  await db.sorgu('INSERT INTO vardiya_takvim_gunu (tarih, tur, ad) VALUES ($1, $2, $3) ON CONFLICT (tarih) DO UPDATE SET tur = EXCLUDED.tur, ad = EXCLUDED.ad',
    [g.tarih, g.tur, g.ad]);
}

export async function gunSil(db: Db, tarih: string): Promise<boolean> {
  return (await db.sorgu('DELETE FROM vardiya_takvim_gunu WHERE tarih = $1 RETURNING tarih', [tarih])).length > 0;
}

// Tarihi `enErken` ya da sonrası olan günler silinir; `enErken` null ise hepsi.
export async function gunleriSil(db: Db, enErken: string | null): Promise<number> {
  return (await db.sorgu('DELETE FROM vardiya_takvim_gunu WHERE $1::date IS NULL OR tarih >= $1::date RETURNING tarih', [enErken])).length;
}

export async function kisiVardiyasiYaz(db: Db, kisiId: number, vardiyaId: number | null): Promise<void> {
  if (vardiyaId === null) {
    await db.sorgu('DELETE FROM vardiya_kisi WHERE kisi_id = $1', [kisiId]);
  } else {
    await db.sorgu('INSERT INTO vardiya_kisi (kisi_id, vardiya_id) VALUES ($1, $2) ON CONFLICT (kisi_id) DO UPDATE SET vardiya_id = EXCLUDED.vardiya_id',
      [kisiId, vardiyaId]);
  }
}

// Toplu kişi vardiyası tek sorguda: null hepsinin vardiyasını kaldırır.
export async function kisiVardiyalariYaz(db: Db, kisiIdleri: readonly number[], vardiyaId: number | null): Promise<void> {
  if (vardiyaId === null) {
    await db.sorgu('DELETE FROM vardiya_kisi WHERE kisi_id = ANY($1::int[])', [kisiIdleri]);
  } else {
    await db.sorgu(`INSERT INTO vardiya_kisi (kisi_id, vardiya_id) SELECT k, $2 FROM unnest($1::int[]) AS x (k)
      ON CONFLICT (kisi_id) DO UPDATE SET vardiya_id = EXCLUDED.vardiya_id`, [kisiIdleri, vardiyaId]);
  }
}

export async function bugun(db: Db): Promise<string> {
  return (await db.tek<{ g: string }>("SELECT to_char(current_date, 'YYYY-MM-DD') AS g"))!.g;
}

// An tesis saatiyle bugünün başından önce mi (oturumun saat dilimi tesisinkidir, `bugun` gibi).
export async function bugundenOnceMi(db: Db, an: string): Promise<boolean> {
  return (await db.tek<{ once: boolean }>('SELECT $1::timestamptz < current_date::timestamptz AS once', [an]))!.once;
}

// Dakika ekseni (tarihin 00:00'ından) veritabanı oturumunun saat diliminde ana çevrilir; yaz ve kış saati geçişi dahil.
export async function anlaraCevir(db: Db, tarih: string, dakikalar: readonly number[]): Promise<string[]> {
  if (dakikalar.length === 0) return [];
  const satirlar = await db.sorgu<{ an: string }>(
    `SELECT ${zamanMetni("(($1::date + make_interval(mins => d))::timestamp AT TIME ZONE current_setting('TimeZone'))")} AS an
       FROM unnest($2::int[]) WITH ORDINALITY AS x (d, sira) ORDER BY sira`,
    [tarih, dakikalar],
  );
  return satirlar.map((s) => s.an);
}

// Planlı duruş (kart #519).
export interface PlanliDurusSatiri {
  id: number; baslik: string; durusNedeniId: number | null; kapsam: PlanliDurusKapsami; isMerkeziId: number | null; istasyonId: number | null;
  baslangic: string; bitis: string; tekrar: PlanliDurusTekrari; gunler: number[]; tekrarBitis: string | null; aciklama: string | null;
  aktif: boolean; surum: number; yazanId: number; yazildi: string; kaynakKimligi: string | null;
}
export interface PlanliDurusYazimi {
  baslik: string; durusNedeniId: number | null; kapsam: PlanliDurusKapsami; isMerkeziId: number | null; istasyonId: number | null;
  baslangic: string; bitis: string; tekrar: PlanliDurusTekrari; gunler: readonly number[]; tekrarBitis: string | null; aciklama: string | null; aktif: boolean;
}

const DURUS_SUTUNLARI = `d.id, d.baslik, d.durus_nedeni_id AS "durusNedeniId", d.kapsam, d.is_merkezi_id AS "isMerkeziId", d.istasyon_id AS "istasyonId",
  ${zamanMetni('d.baslangic')} AS baslangic, ${zamanMetni('d.bitis')} AS bitis, d.tekrar, d.gunler::int[] AS gunler,
  ${zamanMetni('d.tekrar_bitis')} AS "tekrarBitis", d.aciklama, d.aktif, d.surum, d.yazan_id AS "yazanId", ${zamanMetni('d.yazildi')} AS yazildi,
  d.kaynak_kimligi AS "kaynakKimligi"`;
const DURUS_KOSULU = '($1::boolean IS NOT TRUE OR d.aktif)';

export type DurusSiralamasi = NonNullable<PlanliDurusListeSorgusu['sirala']>;
export const DURUS_SIRALAMASI: SiralamaTanimi<DurusSiralamasi> = {
  sutunlar: {
    baslangic: 'd.baslangic', baslik: { sql: 'd.baslik', tur: 'metin' }, neden: adSirasi('neden_sirasi'), tekrar: durumSirasi('d.tekrar', PLANLI_DURUS_TEKRARLARI),
    // Aktif önce.
    durum: { sql: '(NOT d.aktif)', tur: 'sayi' },
  },
  ikincil: 'd.id',
  varsayilan: { sutun: 'd.baslangic', yon: 'azalan' },
};

export async function planliDurusSay(db: Db, yalnizAktif: boolean): Promise<number> {
  return Number((await db.tek<{ toplam: string }>(`SELECT count(*) AS toplam FROM vardiya_planli_durus d WHERE ${DURUS_KOSULU}`, [yalnizAktif]))!.toplam);
}

// `nedenSirasi`: neden kimlikleri ekrandaki yazıya göre sıralı (sahibi durus-nedenleri); yalnız nedene göre sıralarken dolu gelir.
export const planliDurusSatirlari = (
  db: Db, yalnizAktif: boolean, siralama: SiralamaIstegi<DurusSiralamasi>, nedenSirasi: readonly number[], dilim: Dilim,
): Promise<PlanliDurusSatiri[]> =>
  db.sorgu<PlanliDurusSatiri>(`SELECT ${DURUS_SUTUNLARI} FROM vardiya_planli_durus d ${adSirasiBirlesimi('neden_sirasi', 4, 'd.durus_nedeni_id')}
      WHERE ${DURUS_KOSULU} ORDER BY ${siralamaSql(DURUS_SIRALAMASI, siralama)} LIMIT $2 OFFSET $3`,
    [yalnizAktif, dilim.sinir, dilim.atla, nedenSirasi]);

// Arkon planlı duruş takvimi bütün kayıtları (pasifler dahil) okur.
export const planliDuruslarinHepsi = (db: Db): Promise<PlanliDurusSatiri[]> =>
  db.sorgu<PlanliDurusSatiri>(`SELECT ${DURUS_SUTUNLARI} FROM vardiya_planli_durus d ORDER BY d.baslangic, d.id`);

export const planliDurus = (db: Db, id: number): Promise<PlanliDurusSatiri | null> =>
  db.tek<PlanliDurusSatiri>(`SELECT ${DURUS_SUTUNLARI} FROM vardiya_planli_durus d WHERE d.id = $1`, [id]);

export const planliDurusKilitle = (db: Db, id: number): Promise<PlanliDurusSatiri | null> =>
  db.tek<PlanliDurusSatiri>(`SELECT ${DURUS_SUTUNLARI} FROM vardiya_planli_durus d WHERE d.id = $1 FOR UPDATE`, [id]);

export const kaynakKimligiyleKilitle = (db: Db, kaynakKimligi: string): Promise<PlanliDurusSatiri | null> =>
  db.tek<PlanliDurusSatiri>(`SELECT ${DURUS_SUTUNLARI} FROM vardiya_planli_durus d WHERE d.kaynak_kimligi = $1 FOR UPDATE`, [kaynakKimligi]);

const DURUS_DEGERLERI = (d: PlanliDurusYazimi) => [
  d.baslik, d.durusNedeniId, d.kapsam, d.isMerkeziId, d.istasyonId, d.baslangic, d.bitis, d.tekrar, d.gunler, d.tekrarBitis, d.aciklama, d.aktif,
];

export async function planliDurusEkle(db: Db, d: PlanliDurusYazimi, yazanId: number, kaynakKimligi: string | null): Promise<number> {
  const satir = await db.tek<{ id: number }>(
    `INSERT INTO vardiya_planli_durus
       (baslik, durus_nedeni_id, kapsam, is_merkezi_id, istasyon_id, baslangic, bitis, tekrar, gunler, tekrar_bitis, aciklama, aktif, yazan_id, kaynak_kimligi)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::smallint[], $10, $11, $12, $13, $14) RETURNING id`,
    [...DURUS_DEGERLERI(d), yazanId, kaynakKimligi],
  );
  return satir!.id;
}

// Sürüm koşullu yazma: satır dönmezse kayıt yoktur ya da sürümü ilerlemiştir (ayrımı servis yapar). Yazan ve zaman her yazmada yenilenir.
export async function planliDurusGuncelle(db: Db, id: number, d: PlanliDurusYazimi, surum: number, yazanId: number): Promise<{ id: number } | null> {
  return db.tek<{ id: number }>(
    `UPDATE vardiya_planli_durus SET baslik = $2, durus_nedeni_id = $3, kapsam = $4, is_merkezi_id = $5, istasyon_id = $6, baslangic = $7, bitis = $8,
       tekrar = $9, gunler = $10::smallint[], tekrar_bitis = $11, aciklama = $12, aktif = $13, yazan_id = $15, yazildi = now(), surum = surum + 1
     WHERE id = $1 AND surum = $14 RETURNING id`,
    [id, ...DURUS_DEGERLERI(d), surum, yazanId],
  );
}

export async function planliDurusSil(db: Db, id: number, surum: number): Promise<boolean> {
  return (await db.sorgu('DELETE FROM vardiya_planli_durus WHERE id = $1 AND surum = $2 RETURNING id', [id, surum])).length > 0;
}

export async function planliDurusVarMi(db: Db, id: number): Promise<boolean> {
  return (await db.tek('SELECT 1 FROM vardiya_planli_durus WHERE id = $1', [id])) !== null;
}

export interface TakvimDurusu {
  id: number; baslik: string;
  kapsam: PlanliDurusKapsami; isMerkeziId: number | null; istasyonId: number | null;
  // Dakika ekseni (`tarih`in 00:00'ı, tesis duvar saati): başlangıç, süre ve tekrarın son başlangıcı.
  basDk: number; sureDk: number; sonDk: number | null; tekrar: DurusTekrari; gunler: number[];
}

// Aralığa (ilk günden bir gün önce ile son günden bir gün sonrası) değebilecek aktif duruşlar, dakika ekseninde.
export const takvimDuruslari = (db: Db, tarih: string, gunSayisi: number): Promise<TakvimDurusu[]> =>
  db.sorgu<TakvimDurusu>(
    `WITH yerel AS (
       SELECT d.*, d.baslangic AT TIME ZONE current_setting('TimeZone') AS yb, d.bitis AT TIME ZONE current_setting('TimeZone') AS ys,
              d.tekrar_bitis AT TIME ZONE current_setting('TimeZone') AS yt
         FROM vardiya_planli_durus d
        WHERE d.aktif
          AND d.baslangic < (($1::date + $2::int + 1)::timestamp AT TIME ZONE current_setting('TimeZone'))
          AND (CASE WHEN d.tekrar = 'yok' THEN d.bitis ELSE COALESCE(d.tekrar_bitis + interval '1 day', 'infinity'::timestamptz) END)
              > (($1::date - 1)::timestamp AT TIME ZONE current_setting('TimeZone')))
     SELECT id, baslik, kapsam, is_merkezi_id AS "isMerkeziId", istasyon_id AS "istasyonId",
            floor(extract(epoch FROM yb - $1::date::timestamp) / 60)::int AS "basDk",
            ceil(extract(epoch FROM ys - yb) / 60)::int AS "sureDk",
            CASE WHEN yt IS NULL THEN NULL ELSE floor(extract(epoch FROM yt - $1::date::timestamp) / 60)::int END AS "sonDk",
            tekrar, gunler::int[] AS gunler
       FROM yerel ORDER BY id`,
    [tarih, gunSayisi],
  );

// Fazla mesai planı (kart #1324).
export interface FazlaMesaiSatiri {
  id: number; tarih: string; baslangic: string; bitis: string; kapsam: 'is-merkezi' | 'istasyon'; isMerkeziId: number | null; istasyonId: number | null;
  kisiIdleri: number[]; aciklama: string | null; iptal: boolean; surum: number; yazanId: number; yazildi: string;
}
export interface FazlaMesaiYazimi {
  tarih: string; baslangic: string; bitis: string; kapsam: 'is-merkezi' | 'istasyon'; isMerkeziId: number | null; istasyonId: number | null; aciklama: string | null;
}

const FAZLA_MESAI_SUTUNLARI = `f.id, to_char(f.tarih, 'YYYY-MM-DD') AS tarih, ${SAAT('f.baslangic')} AS baslangic, ${SAAT('f.bitis')} AS bitis, f.kapsam,
  f.is_merkezi_id AS "isMerkeziId", f.istasyon_id AS "istasyonId",
  COALESCE((SELECT array_agg(k.kisi_id ORDER BY k.kisi_id) FROM vardiya_fazla_mesai_kisi k WHERE k.fazla_mesai_id = f.id), '{}')::int[] AS "kisiIdleri",
  f.aciklama, f.iptal, f.surum, f.yazan_id AS "yazanId", ${zamanMetni('f.yazildi')} AS yazildi`;

// Tarihi aralıkta olan kayıtlar; iptalleri isteyen ekran, takvim yalnız iptal olmayanları okur.
export const fazlaMesailer = (db: Db, baslangic: string, bitis: string, iptallerDahil: boolean): Promise<FazlaMesaiSatiri[]> =>
  db.sorgu<FazlaMesaiSatiri>(`SELECT ${FAZLA_MESAI_SUTUNLARI} FROM vardiya_fazla_mesai f
    WHERE f.tarih BETWEEN $1::date AND $2::date AND ($3::boolean OR NOT f.iptal) ORDER BY f.tarih, f.baslangic, f.id`, [baslangic, bitis, iptallerDahil]);

export const fazlaMesai = (db: Db, id: number): Promise<FazlaMesaiSatiri | null> =>
  db.tek<FazlaMesaiSatiri>(`SELECT ${FAZLA_MESAI_SUTUNLARI} FROM vardiya_fazla_mesai f WHERE f.id = $1`, [id]);

export const fazlaMesaiKilitle = (db: Db, id: number): Promise<FazlaMesaiSatiri | null> =>
  db.tek<FazlaMesaiSatiri>(`SELECT ${FAZLA_MESAI_SUTUNLARI} FROM vardiya_fazla_mesai f WHERE f.id = $1 FOR UPDATE`, [id]);

export async function fazlaMesaiEkle(db: Db, f: FazlaMesaiYazimi, yazanId: number): Promise<number> {
  const satir = await db.tek<{ id: number }>(`INSERT INTO vardiya_fazla_mesai (tarih, baslangic, bitis, kapsam, is_merkezi_id, istasyon_id, aciklama, yazan_id)
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`, [f.tarih, f.baslangic, f.bitis, f.kapsam, f.isMerkeziId, f.istasyonId, f.aciklama, yazanId]);
  return satir!.id;
}

// Sürüm koşullu; yazan ve zaman son yazanındır.
export const fazlaMesaiGuncelle = (db: Db, id: number, f: FazlaMesaiYazimi, surum: number, yazanId: number): Promise<{ id: number } | null> =>
  db.tek<{ id: number }>(`UPDATE vardiya_fazla_mesai SET tarih = $2, baslangic = $3, bitis = $4, kapsam = $5, is_merkezi_id = $6, istasyon_id = $7, aciklama = $8,
    yazan_id = $9, yazildi = now(), surum = surum + 1 WHERE id = $1 AND surum = $10 AND NOT iptal RETURNING id`,
  [id, f.tarih, f.baslangic, f.bitis, f.kapsam, f.isMerkeziId, f.istasyonId, f.aciklama, yazanId, surum]);

export const fazlaMesaiIptalEt = (db: Db, id: number, surum: number, yazanId: number): Promise<{ id: number } | null> =>
  db.tek<{ id: number }>('UPDATE vardiya_fazla_mesai SET iptal = true, yazan_id = $3, yazildi = now(), surum = surum + 1 WHERE id = $1 AND surum = $2 AND NOT iptal RETURNING id',
    [id, surum, yazanId]);

export async function fazlaMesaiKisileriniYaz(db: Db, id: number, kisiIdleri: readonly number[]): Promise<void> {
  await db.sorgu('DELETE FROM vardiya_fazla_mesai_kisi WHERE fazla_mesai_id = $1', [id]);
  if (kisiIdleri.length) {
    await db.sorgu('INSERT INTO vardiya_fazla_mesai_kisi (fazla_mesai_id, kisi_id) SELECT $1, k FROM unnest($2::int[]) AS x (k)', [id, kisiIdleri]);
  }
}

// Takvim (891): aralıkta başlayan, etkin, tek seferlik planlı duruşlar; gün tesis günüdür (oturum tesis saat diliminde).
// Tekrarlı duruşlar (mola, haftalık bakım) her günü dolduracağı için takvime gelmez.
export interface TakvimDurusSatiri {
  id: number; baslik: string; kapsam: PlanliDurusKapsami; isMerkeziId: number | null; istasyonId: number | null;
  gun: string; gecti: boolean;
}
export const tekSeferlikDuruslar = (db: Db, baslangic: string, bitis: string): Promise<TakvimDurusSatiri[]> =>
  db.sorgu<TakvimDurusSatiri>(
    `SELECT d.id, d.baslik, d.kapsam, d.is_merkezi_id AS "isMerkeziId", d.istasyon_id AS "istasyonId",
            d.baslangic::date::text AS gun, d.bitis <= now() AS gecti
       FROM vardiya_planli_durus d
      WHERE d.aktif AND d.tekrar = 'yok' AND d.baslangic::date BETWEEN $1::date AND $2::date
      ORDER BY d.baslangic, d.id`,
    [baslangic, bitis],
  );

// 2452: vardiyanın kendi haftalık günleri, departman varsayılanları ve tesis varsayılanı.
export async function vardiyaGunleriniYaz(db: Db, vardiyaId: number, gunler: readonly number[]): Promise<void> {
  await db.sorgu('DELETE FROM vardiya_gunu WHERE vardiya_id = $1 AND NOT (gun = ANY($2::smallint[]))', [vardiyaId, [...gunler]]);
  if (gunler.length) {
    await db.sorgu('INSERT INTO vardiya_gunu (vardiya_id, gun) SELECT $1, g FROM unnest($2::smallint[]) AS g ON CONFLICT DO NOTHING', [vardiyaId, [...gunler]]);
  }
}

export async function departmanVardiyasiYaz(db: Db, departmanNo: number, vardiyaId: number | null): Promise<void> {
  if (vardiyaId === null) {
    await db.sorgu('DELETE FROM vardiya_departman WHERE departman_no = $1', [departmanNo]);
    return;
  }
  await db.sorgu(`INSERT INTO vardiya_departman (departman_no, vardiya_id) VALUES ($1, $2)
    ON CONFLICT (departman_no) DO UPDATE SET vardiya_id = EXCLUDED.vardiya_id WHERE vardiya_departman.vardiya_id <> EXCLUDED.vardiya_id`, [departmanNo, vardiyaId]);
}

export async function varsayilanVardiyaYaz(db: Db, vardiyaId: number | null): Promise<void> {
  if (vardiyaId === null) {
    await db.sorgu('DELETE FROM vardiya_varsayilani');
    return;
  }
  await db.sorgu(`INSERT INTO vardiya_varsayilani (tek, vardiya_id) VALUES (true, $1)
    ON CONFLICT (tek) DO UPDATE SET vardiya_id = EXCLUDED.vardiya_id WHERE vardiya_varsayilani.vardiya_id <> EXCLUDED.vardiya_id`, [vardiyaId]);
}

// 4888: düzen geçmişi. Kilit düzen yazan komutları sıraya sokar; gün kilitten sonraki saatten okunur (transaction'ın başladığı günden değil):
// gece yarısını bekleyerek geçen yazma, geçerli olduğu günün düzenini saklar.
export async function duzenGecmisiniKilitle(db: Db): Promise<{ dun: string; sonKayit: { sonGun: string; duzen: SakliDuzen } | null }> {
  await islemKilidiAl(db, 'vardiya.duzen');
  const dun = (await db.tek<{ g: string }>("SELECT to_char(clock_timestamp()::date - 1, 'YYYY-MM-DD') AS g"))!.g;
  return { dun, sonKayit: await db.tek('SELECT to_char(son_gun, \'YYYY-MM-DD\') AS "sonGun", duzen FROM vardiya_duzen_gecmisi ORDER BY son_gun DESC LIMIT 1') };
}

export async function duzenGecmisiEkle(db: Db, sonGun: string, duzen: SakliDuzen): Promise<void> {
  await db.sorgu('INSERT INTO vardiya_duzen_gecmisi (son_gun, duzen) VALUES ($1, $2::jsonb)', [sonGun, JSON.stringify(duzen)]);
}

interface SaklananGun { sonGun: string; duzen: SakliDuzen }
// Tarihte ve sonrasında geçerliliği biten düzenler (son güne göre artan), "bundan sonra" düzeltmelerinin önceki değerleri (geri alınanlar
// dahil) ve o günlere değen, geri alınmamış düzeltmeler; tek sorguda, aynı anlık görüntüden. Tarih bugün ya da sonrasıysa hepsi boştur.
export async function duzenGecmisi(db: Db, tarih: string): Promise<{ saklananlar: SaklananGun[]; oncekiler: SaklananGun[]; duzeltmeler: Duzeltme[] }> {
  const r = await db.tek<{ saklananlar: SaklananGun[]; oncekiler: SaklananGun[]; duzeltmeler: HamDuzeltme[] }>(
    `SELECT COALESCE((SELECT jsonb_agg(jsonb_build_object('sonGun', to_char(son_gun, 'YYYY-MM-DD'), 'duzen', duzen) ORDER BY son_gun)
                        FROM vardiya_duzen_gecmisi WHERE son_gun >= $1::date), '[]') AS saklananlar,
            COALESCE((SELECT jsonb_agg(jsonb_build_object('sonGun', to_char(son_gun, 'YYYY-MM-DD'), 'duzen', onceki_duzen) ORDER BY id)
                        FROM vardiya_duzeltme_islemi WHERE son_gun >= $1::date AND bundan_sonra), '[]') AS oncekiler,
            COALESCE((SELECT jsonb_agg(jsonb_build_object('id', d.id, 'ilkGun', to_char(d.ilk_gun, 'YYYY-MM-DD'), 'sonGun', to_char(d.son_gun, 'YYYY-MM-DD'), 'satirlar', ${DUZELTME_SATIRLARI}) ORDER BY d.id)
                        FROM vardiya_duzeltme_islemi d
                       WHERE d.son_gun >= $1::date AND NOT EXISTS (SELECT 1 FROM vardiya_duzeltme_iptali x WHERE x.islem_id = d.id)), '[]') AS duzeltmeler`, [tarih]);
  return { saklananlar: r!.saklananlar, oncekiler: r!.oncekiler, duzeltmeler: r!.duzeltmeler.map((d) => ({ ...d, satirlar: satirlariCoz(d.satirlar) })) };
}

// VR-35 (4931): geçmişe dönük düzeltme. Satır, yazılırken geçtiği şemadan okunurken de geçer.
const DUZELTME_SATIRLARI = `(SELECT jsonb_agg(jsonb_strip_nulls(jsonb_build_object('tur', s.tur, 'hedefId', s.hedef_id, 'gun', s.gun)) || jsonb_build_object('deger', s.deger) ORDER BY s.id)
  FROM vardiya_duzeltme_satiri s WHERE s.islem_id = d.id)`;
type HamDuzeltme = Omit<Duzeltme, 'satirlar'> & { satirlar: unknown[] };
const satirlariCoz = (l: unknown[]): DuzeltmeSatiri[] => l.map((s) => duzeltmeSatiriSemasi.parse(s));

export async function duzeltmeEkle(db: Db, g: { ilkGun: string; sonGun: string; oncekiDuzen: SakliDuzen | null; gerekce: string; satirlar: readonly DuzeltmeSatiri[] }, yazanId: number): Promise<number> {
  const { id } = (await db.tek<{ id: number }>(
    'INSERT INTO vardiya_duzeltme_islemi (ilk_gun, son_gun, bundan_sonra, onceki_duzen, gerekce, yazan_id) VALUES ($1, $2, $3, $4::jsonb, $5, $6) RETURNING id',
    [g.ilkGun, g.sonGun, g.oncekiDuzen !== null, g.oncekiDuzen === null ? null : JSON.stringify(g.oncekiDuzen), g.gerekce, yazanId]))!;
  await db.sorgu(
    `INSERT INTO vardiya_duzeltme_satiri (islem_id, tur, hedef_id, gun, deger)
     SELECT $1, x->>'tur', (x->>'hedefId')::int, (x->>'gun')::smallint, x->'deger' FROM jsonb_array_elements($2::jsonb) WITH ORDINALITY AS t (x, sira) ORDER BY sira`,
    [id, JSON.stringify(g.satirlar)]);
  return id;
}

export interface DuzeltmeKaydi extends Duzeltme {
  bundanSonra: boolean; gerekce: string; yazanId: number; yazildi: string; iptal: { gerekce: string; yazanId: number; yazildi: string } | null;
}
const DUZELTME_SUTUNLARI = `d.id, to_char(d.ilk_gun, 'YYYY-MM-DD') AS "ilkGun", to_char(d.son_gun, 'YYYY-MM-DD') AS "sonGun", d.bundan_sonra AS "bundanSonra", d.gerekce,
  d.yazan_id AS "yazanId", ${zamanMetni('d.yazildi')} AS yazildi, ${DUZELTME_SATIRLARI} AS satirlar,
  (SELECT jsonb_build_object('gerekce', x.gerekce, 'yazanId', x.yazan_id, 'yazildi', ${zamanMetni('x.yazildi')}) FROM vardiya_duzeltme_iptali x WHERE x.islem_id = d.id) AS iptal`;
type HamKayit = Omit<DuzeltmeKaydi, 'satirlar'> & { satirlar: unknown[] };
const kaydiCoz = (d: HamKayit): DuzeltmeKaydi => ({ ...d, satirlar: satirlariCoz(d.satirlar) });

export async function duzeltmeler(db: Db, sinir: number): Promise<DuzeltmeKaydi[]> {
  return (await db.sorgu<HamKayit>(`SELECT ${DUZELTME_SUTUNLARI} FROM vardiya_duzeltme_islemi d ORDER BY d.id DESC LIMIT $1`, [sinir])).map(kaydiCoz);
}
export async function duzeltme(db: Db, id: number): Promise<DuzeltmeKaydi | null> {
  const d = await db.tek<HamKayit>(`SELECT ${DUZELTME_SUTUNLARI} FROM vardiya_duzeltme_islemi d WHERE d.id = $1`, [id]);
  return d === null ? null : kaydiCoz(d);
}
export async function duzeltmeIptalEkle(db: Db, islemId: number, gerekce: string, yazanId: number): Promise<void> {
  await db.sorgu('INSERT INTO vardiya_duzeltme_iptali (islem_id, gerekce, yazan_id) VALUES ($1, $2, $3)', [islemId, gerekce, yazanId]);
}

// İş merkezinin haftanın tek günündeki vardiyaları verilenlerden oluşur.
export async function matrisGununuYaz(db: Db, isMerkeziId: number, gun: number, vardiyaIdleri: readonly number[]): Promise<void> {
  await db.sorgu('DELETE FROM vardiya_matrisi WHERE is_merkezi_id = $1 AND gun = $2 AND NOT (vardiya_id = ANY($3::int[]))', [isMerkeziId, gun, vardiyaIdleri]);
  if (vardiyaIdleri.length) {
    await db.sorgu('INSERT INTO vardiya_matrisi (is_merkezi_id, gun, vardiya_id) SELECT $1, $2, v FROM unnest($3::int[]) AS v ON CONFLICT DO NOTHING', [isMerkeziId, gun, vardiyaIdleri]);
  }
}

export async function vardiyaGunuYaz(db: Db, vardiyaId: number, gun: number, acik: boolean): Promise<void> {
  await db.sorgu(acik ? 'INSERT INTO vardiya_gunu (vardiya_id, gun) VALUES ($1, $2) ON CONFLICT DO NOTHING' : 'DELETE FROM vardiya_gunu WHERE vardiya_id = $1 AND gun = $2', [vardiyaId, gun]);
}

// 4931 D2a: ileri tarihli değişiklikler. Satır, düzeltmede olduğu gibi okunurken de şemadan geçer.
const ILERI_SATIR = `jsonb_build_object('id', x.id, 'ilkGun', to_char(x.ilk_gun, 'YYYY-MM-DD'), 'yazanId', x.yazan_id,
  'surum', x.surum, 'yazildi', ${zamanMetni('x.yazildi')}, 'satir', jsonb_strip_nulls(jsonb_build_object('tur', x.tur, 'hedefId', x.hedef_id, 'gun', x.gun)) || jsonb_build_object('deger', x.deger))`;
export interface IleriKayit extends IleriDegisiklik { yazanId: number; surum: number; yazildi: string }
type HamIleri = Omit<IleriKayit, 'satir'> & { satir: unknown };
// Biçimi artık okunamayan kayıt (sözleşme sonradan daralmışsa) satırsızdır: hiçbir okumayı durdurmaz, uygulanmaz.
export type CozulmusIleri = Omit<IleriKayit, 'satir'> & { satir: DuzeltmeSatiri | null };
const ileriyiCoz = (x: HamIleri): CozulmusIleri => ({ ...x, satir: duzeltmeSatiriSemasi.safeParse(x.satir).data ?? null });
const okunan = (x: CozulmusIleri): x is IleriKayit => x.satir !== null;

export interface DuzenTablolari {
  vardiyalar: (VardiyaSatiri & { molalar: { baslangic: string; bitis: string }[] })[];
  matris: MatrisSatiri[]; kisiler: { kisiId: number; vardiyaId: number }[]; vardiyaGunleri: { vardiyaId: number; gun: number }[];
  departmanlar: { departmanNo: number; vardiyaId: number }[]; varsayilan: number | null; bugun: string; bekleyenler: IleriKayit[];
  okunamayanlar: CozulmusIleri[];
}
// Düzenin tabloları ve bekleyen değişiklikler tek anlık görüntüden: ayrı okunsa araya giren işleme bir değişikliği iki kez ya da hiç
// saydırırdı. Bugün, işlemin başladığı gündür.
export async function duzenTablolari(db: Db): Promise<DuzenTablolari> {
  const r = (await db.tek<Omit<DuzenTablolari, 'bekleyenler' | 'okunamayanlar'> & { bekleyenler: HamIleri[] }>(
    `SELECT COALESCE((SELECT jsonb_agg(jsonb_build_object('id', v.id, 'ad', v.ad, 'baslangic', ${SAAT('v.baslangic')}, 'bitis', ${SAAT('v.bitis')}, 'aktif', v.aktif, 'surum', v.surum,
                        'molalar', COALESCE((SELECT jsonb_agg(jsonb_build_object('baslangic', ${SAAT('m.baslangic')}, 'bitis', ${SAAT('m.bitis')}) ORDER BY m.baslangic, m.id)
                          FROM vardiya_molasi m WHERE m.vardiya_id = v.id), '[]')) ORDER BY v.baslangic, v.id) FROM vardiya v), '[]') AS vardiyalar,
            COALESCE((SELECT jsonb_agg(jsonb_build_object('isMerkeziId', is_merkezi_id, 'gun', gun, 'vardiyaId', vardiya_id) ORDER BY is_merkezi_id, gun, vardiya_id) FROM vardiya_matrisi), '[]') AS matris,
            COALESCE((SELECT jsonb_agg(jsonb_build_object('kisiId', kisi_id, 'vardiyaId', vardiya_id) ORDER BY kisi_id) FROM vardiya_kisi), '[]') AS kisiler,
            COALESCE((SELECT jsonb_agg(jsonb_build_object('vardiyaId', vardiya_id, 'gun', gun) ORDER BY vardiya_id, gun) FROM vardiya_gunu), '[]') AS "vardiyaGunleri",
            COALESCE((SELECT jsonb_agg(jsonb_build_object('departmanNo', departman_no, 'vardiyaId', vardiya_id) ORDER BY departman_no) FROM vardiya_departman), '[]') AS departmanlar,
            (SELECT vardiya_id FROM vardiya_varsayilani) AS varsayilan,
            to_char(current_date, 'YYYY-MM-DD') AS bugun,
            COALESCE((SELECT jsonb_agg(${ILERI_SATIR} ORDER BY x.ilk_gun, x.id) FROM vardiya_ileri_degisiklik x WHERE x.durum = 'bekliyor'), '[]') AS bekleyenler`))!;
  const kayitlar = r.bekleyenler.map(ileriyiCoz);
  return { ...r, bekleyenler: kayitlar.filter(okunan), okunamayanlar: kayitlar.filter((x) => !okunan(x)) };
}

export async function oturumKisisi(db: Db): Promise<number | null> {
  return (await db.tek<{ id: number | null }>("SELECT NULLIF(current_setting('tmiv2.kisi_id', true), '')::int AS id"))!.id;
}

// Kayıt, yazanın adıyla değişiklik defterine düşer: düzeni değiştiren, günü gelince rastlantıyla yazan kişi değildir.
export async function yazanAdina(db: Db, kisiId: number, is: () => Promise<void>): Promise<void> {
  const { onceki } = (await db.tek<{ onceki: string | null }>("SELECT current_setting('tmiv2.kisi_id', true) AS onceki"))!;
  await db.sorgu("SELECT set_config('tmiv2.kisi_id', $1, true)", [String(kisiId)]);
  await is();
  await db.sorgu("SELECT set_config('tmiv2.kisi_id', $1, true)", [onceki ?? '']);
}

export async function ileriEkle(db: Db, ilkGun: string, satirlar: readonly DuzeltmeSatiri[], yazanId: number): Promise<void> {
  await db.sorgu(
    `INSERT INTO vardiya_ileri_degisiklik (ilk_gun, tur, hedef_id, gun, deger, yazan_id)
     SELECT $1, x->>'tur', (x->>'hedefId')::int, (x->>'gun')::smallint, x->'deger', $3 FROM jsonb_array_elements($2::jsonb) WITH ORDINALITY AS t (x, sira) ORDER BY sira`,
    [ilkGun, JSON.stringify(satirlar), yazanId]);
}

export async function ileriKapat(db: Db, idler: readonly number[], durum: 'islendi' | 'islenemedi' | 'iptal', kapatanId: number | null): Promise<void> {
  await db.sorgu(`UPDATE vardiya_ileri_degisiklik SET durum = $2, kapatan_id = $3, kapandi = clock_timestamp(), surum = surum + 1 WHERE id = ANY($1::int[]) AND durum = 'bekliyor'`, [idler, durum, kapatanId]);
}

export type IleriDurumu = CozulmusIleri & { durum: 'bekliyor' | 'islendi' | 'islenemedi' | 'iptal' };
export async function ileriDegisiklikler(db: Db, idler: readonly number[]): Promise<IleriDurumu[]> {
  const l = await db.sorgu<{ kayit: HamIleri; durum: IleriDurumu['durum'] }>(
    `SELECT ${ILERI_SATIR} AS kayit, x.durum FROM vardiya_ileri_degisiklik x WHERE x.id = ANY($1::int[]) ORDER BY x.id`, [idler]);
  return l.map((r) => ({ ...ileriyiCoz(r.kayit), durum: r.durum }));
}

// Son günlerde günü gelip uygulanamayan kayıtlar, yeniden eskiye.
export async function islenemeyenler(db: Db, gun: number, sinir: number): Promise<CozulmusIleri[]> {
  const l = await db.sorgu<{ kayit: HamIleri }>(
    `SELECT ${ILERI_SATIR} AS kayit FROM vardiya_ileri_degisiklik x WHERE x.durum = 'islenemedi' AND x.kapandi > now() - make_interval(days => $1) ORDER BY x.ilk_gun DESC, x.id LIMIT $2`, [gun, sinir]);
  return l.map((r) => ileriyiCoz(r.kayit));
}

// Sürüm istenmez ve artmaz: kayıt kendiliğinden işlenirken vardiyayı düzenleyen kişinin okuduğu sürüm bayatlamaz.
export async function vardiyaSaatiniYaz(db: Db, id: number, v: { baslangic: string; bitis: string; aktif: boolean }): Promise<void> {
  await db.sorgu('UPDATE vardiya SET baslangic = $2, bitis = $3, aktif = $4 WHERE id = $1', [id, v.baslangic, v.bitis, v.aktif]);
}

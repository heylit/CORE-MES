import type { Db } from '#cekirdek/db.ts';

export async function veritabaniYokla(db: Db): Promise<void> {
  await db.tek('SELECT 1 AS ok');
}

// Kayıt tablosu yoksa ya da boşsa hiç göç uygulanmamıştır: bilinmiyor, null.
export async function sonGocAdi(db: Db): Promise<string | null> {
  const tablo = await db.tek<{ tablo: string | null }>("SELECT to_regclass('goc_kaydi')::text AS tablo");
  if (!tablo || tablo.tablo === null) return null;
  const satir = await db.tek<{ ad: string }>('SELECT ad FROM goc_kaydi ORDER BY ad DESC LIMIT 1');
  return satir?.ad ?? null;
}

// Bu veritabanına açık bütün bağlantılar (uygulama, göç, yönetim aracı); havuzun dolup dolmadığını gösterir.
export async function vtBaglantiSay(db: Db): Promise<number | null> {
  const satir = await db.tek<{ sayi: number }>('SELECT count(*)::int AS sayi FROM pg_stat_activity WHERE datname = current_database()');
  return satir?.sayi ?? null;
}

// WAL arşivi (2282b). pg_stat_archiver ve archive_mode süper kullanıcı istemez (kurulum/yedek.md: uygulama kullanıcısıyla denendi).
// archive_mode 'on' ya da 'always' ise açık; 'off' ise kurulmamış.
export interface WalArsivSatiri {
  acik: boolean;
  sonArsivZamani: Date | null;
  sonArsivWal: string | null;
  hataSayisi: number;
  sonHataZamani: Date | null;
  sonHataWal: string | null;
}

export async function walArsiviOku(db: Db): Promise<WalArsivSatiri | null> {
  const s = await db.tek<{
    mod: string; son_arsiv: Date | null; son_wal: string | null; hata: number; son_hata: Date | null; hata_wal: string | null;
  }>(
    `SELECT current_setting('archive_mode') AS mod, last_archived_time AS son_arsiv, last_archived_wal AS son_wal,
            failed_count::int AS hata, last_failed_time AS son_hata, last_failed_wal AS hata_wal
       FROM pg_stat_archiver`,
  );
  if (s === null) return null;
  return {
    acik: s.mod !== 'off', sonArsivZamani: s.son_arsiv, sonArsivWal: s.son_wal, hataSayisi: s.hata, sonHataZamani: s.son_hata, sonHataWal: s.hata_wal,
  };
}

// Dakikalık veritabanı ölçüsü (kart 1661). Yalnız süper kullanıcı istemeyen kaynaklar: pg_stat_database ve pg_stat_activity
// görünümleri, pg_database_size ve pg_database.datfrozenxid. Sayaçlar açılıştan beri artar; fark kurallar.ts'tedir.
// Başka rolün bağlantısında durum ve zaman pg_read_all_stats olmadan boş gelir: o satırlar "görünmeyen" sayılır, uydurulmaz.
export interface VtIstatistigi {
  boyutBayt: number;
  xidYasi: number | null;
  islem: number;
  geriAlma: number;
  deadlock: number;
  blokIsabet: number;
  blokOkuma: number;
  geciciBayt: number;
  baglanti: { toplam: number; aktif: number; bosta: number; bosTx: number; kilitBekleyen: number; gorunmeyen: number };
  enUzunTxSn: number | null;
}

export async function vtIstatistigiOku(db: Db): Promise<VtIstatistigi | null> {
  const d = await db.tek<{
    boyut: number; xid_yasi: number | null; islem: number; geri_alma: number; deadlock: number; isabet: number; okuma: number; gecici: number;
  }>(
    `SELECT pg_database_size(current_database())::float8 AS boyut,
            (SELECT age(datfrozenxid) FROM pg_database WHERE datname = current_database())::int AS xid_yasi,
            xact_commit::float8 AS islem, xact_rollback::float8 AS geri_alma, deadlocks::float8 AS deadlock,
            blks_hit::float8 AS isabet, blks_read::float8 AS okuma, temp_bytes::float8 AS gecici
       FROM pg_stat_database WHERE datname = current_database()`,
  );
  if (d === null) return null;
  // now() okuyan transaction'ın başlangıcıdır; ondan sonra başlayan işlem eksi süre verirdi. Duvar saati her açık işlemden sonradır.
  const a = await db.tek<{
    toplam: number; aktif: number; bosta: number; bos_tx: number; kilit: number; gorunmeyen: number; en_uzun_tx_sn: number | null;
  }>(
    `SELECT count(*)::int AS toplam,
            count(*) FILTER (WHERE state = 'active')::int AS aktif,
            count(*) FILTER (WHERE state = 'idle')::int AS bosta,
            count(*) FILTER (WHERE state LIKE 'idle in transaction%')::int AS bos_tx,
            count(*) FILTER (WHERE wait_event_type = 'Lock')::int AS kilit,
            count(*) FILTER (WHERE state IS NULL)::int AS gorunmeyen,
            extract(epoch FROM max(clock_timestamp() - xact_start) FILTER (WHERE pid <> pg_backend_pid()))::float8 AS en_uzun_tx_sn
       FROM pg_stat_activity
      WHERE datname = current_database() AND backend_type = 'client backend'`,
  );
  return {
    boyutBayt: d.boyut, xidYasi: d.xid_yasi, islem: d.islem, geriAlma: d.geri_alma, deadlock: d.deadlock,
    blokIsabet: d.isabet, blokOkuma: d.okuma, geciciBayt: d.gecici,
    baglanti: {
      toplam: a?.toplam ?? 0, aktif: a?.aktif ?? 0, bosta: a?.bosta ?? 0, bosTx: a?.bos_tx ?? 0, kilitBekleyen: a?.kilit ?? 0, gorunmeyen: a?.gorunmeyen ?? 0,
    },
    enUzunTxSn: a?.en_uzun_tx_sn ?? null,
  };
}

// Metrik tabloları (kart 1662). Satırı yalnız dakikalık iş yazar; jsonb biçimi sözleşmedeki dakika ve kurallar.ts'teki saat özetidir.
export async function metrikDakikasiYaz(db: Db, an: string, veri: unknown): Promise<void> {
  await db.sorgu('INSERT INTO saglik_metrik_dakika (an, veri) VALUES ($1, $2) ON CONFLICT (an) DO NOTHING', [an, JSON.stringify(veri)]);
}

export async function metrikSaatiYaz(db: Db, saat: string, veri: unknown): Promise<void> {
  await db.sorgu('INSERT INTO saglik_metrik_saat (saat, veri) VALUES ($1, $2) ON CONFLICT (saat) DO NOTHING', [saat, JSON.stringify(veri)]);
}

// Özeti yazılmış son saatten sonraki ilk dakika; hiç özet yoksa en eski dakika.
export async function ozetlenmemisIlkDakika(db: Db): Promise<Date | null> {
  const s = await db.tek<{ an: Date | null }>(
    `SELECT min(an) AS an FROM saglik_metrik_dakika
      WHERE an >= coalesce((SELECT max(saat) FROM saglik_metrik_saat) + interval '1 hour', '-infinity'::timestamptz)`,
  );
  return s?.an ?? null;
}

// [baslangic, bitis) aralığının dakikaları, zamana göre.
export async function metrikDakikalariOku<T>(db: Db, baslangic: Date, bitis: Date): Promise<T[]> {
  const satirlar = await db.sorgu<{ veri: T }>(
    'SELECT veri FROM saglik_metrik_dakika WHERE an >= $1 AND an < $2 ORDER BY an', [baslangic, bitis],
  );
  return satirlar.map((s) => s.veri);
}

// Saklama süresi geçen satırlar; yalnız bu iki tabloya dokunur.
export async function suresiGecenMetrikleriSil(db: Db, simdi: Date, dakikaGun: number, saatAy: number): Promise<{ dakika: number; saat: number }> {
  const d = await db.sorgu<{ an: Date }>(
    "DELETE FROM saglik_metrik_dakika WHERE an < $1::timestamptz - make_interval(days => $2::int) RETURNING an", [simdi, dakikaGun],
  );
  const s = await db.sorgu<{ saat: Date }>(
    "DELETE FROM saglik_metrik_saat WHERE saat < $1::timestamptz - make_interval(months => $2::int) RETURNING saat", [simdi, saatAy],
  );
  return { dakika: d.length, saat: s.length };
}

// [baslangic, şimdi] aralığının saatlik özetleri, zamana göre. 13 ayda en çok ~9.500 satır.
export async function metrikSaatleriOku<T>(db: Db, baslangic: Date): Promise<T[]> {
  const satirlar = await db.sorgu<{ veri: T }>('SELECT veri FROM saglik_metrik_saat WHERE saat >= $1 ORDER BY saat', [baslangic]);
  return satirlar.map((s) => s.veri);
}

// Veritabanı büyümesi (kart 1761): en büyük tablolar, ölü satır ve son autovacuum. Kaynak pg_stat_user_tables ve boyut
// fonksiyonları; süper kullanıcı ya da pg_monitor istemez. Satır sayıları istatistik tahminidir (ANALYZE ile güncellenir).
// Yalnız arama yolundaki şemalar: testler kendi şemasında koşar, canlı `public`'tedir.
export interface TabloOlcusu {
  ad: string;
  toplamBayt: number;
  dizinBayt: number;
  canliSatir: number;
  oluSatir: number;
  sonAutovacuum: Date | null;
  sonAutoanalyze: Date | null;
}

export const EN_BUYUK_TABLO_SAYISI = 10;

export async function enBuyukTablolariOku(db: Db, enCok: number = EN_BUYUK_TABLO_SAYISI): Promise<TabloOlcusu[]> {
  const satirlar = await db.sorgu<{
    ad: string; toplam: number; dizin: number; canli: number; olu: number; son_autovacuum: Date | null; son_autoanalyze: Date | null;
  }>(
    `SELECT relname AS ad, pg_total_relation_size(relid)::float8 AS toplam, pg_indexes_size(relid)::float8 AS dizin,
            n_live_tup::float8 AS canli, n_dead_tup::float8 AS olu, last_autovacuum AS son_autovacuum, last_autoanalyze AS son_autoanalyze
       FROM pg_stat_user_tables
      WHERE schemaname = ANY (current_schemas(false))
      ORDER BY pg_total_relation_size(relid) DESC, relname
      LIMIT $1`,
    [enCok],
  );
  return satirlar.map((s) => ({
    ad: s.ad, toplamBayt: s.toplam, dizinBayt: s.dizin, canliSatir: s.canli, oluSatir: s.olu,
    sonAutovacuum: s.son_autovacuum, sonAutoanalyze: s.son_autoanalyze,
  }));
}

// ---- Kapanma kaydı (kart 3668, dilim A) ----

export interface KapanmaYazisi {
  kapandiAn: Date;
  acildiAn: Date;
  kapaliSn: number;
  cikisKodu: number | null;
  sinyal: string | null;
  neden: string;
  kanit: string | null;
  yigin: string | null;
  hataSatirlari: unknown[];
  surenIstekler: unknown[];
  bellek: unknown;
  dakikalar: unknown[];
}

// Aynı kapanış (bekçi satırı) ikinci kez kaydedilmez: kapandi_an benzersizdir. Yeni satırın numarası; zaten varsa null.
export async function kapanmaEkle(db: Db, k: KapanmaYazisi): Promise<number | null> {
  const s = await db.tek<{ id: string }>(
    `INSERT INTO saglik_kapanma (kapandi_an, acildi_an, kapali_sn, cikis_kodu, sinyal, neden, kanit, yigin, hata_satirlari, suren_istekler, bellek, dakikalar)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, $10::jsonb, $11::jsonb, $12::jsonb)
     ON CONFLICT (kapandi_an) DO NOTHING RETURNING id::text AS id`,
    [k.kapandiAn, k.acildiAn, k.kapaliSn, k.cikisKodu, k.sinyal, k.neden, k.kanit, k.yigin, JSON.stringify(k.hataSatirlari),
      JSON.stringify(k.surenIstekler), k.bellek === null ? null : JSON.stringify(k.bellek), JSON.stringify(k.dakikalar)],
  );
  return s === null ? null : Number(s.id);
}

export interface KapanmaSatiriHam {
  id: number;
  kapandiAn: Date;
  acildiAn: Date;
  kapaliSn: number;
  cikisKodu: number | null;
  sinyal: string | null;
  neden: string;
}

const KAPANMA_SUTUNLARI = `id::int AS id, kapandi_an AS "kapandiAn", acildi_an AS "acildiAn", kapali_sn AS "kapaliSn", cikis_kodu AS "cikisKodu", sinyal, neden`;

export function kapanmalariListele(db: Db, baslangic: Date, enCok: number): Promise<KapanmaSatiriHam[]> {
  return db.sorgu<KapanmaSatiriHam>(
    `SELECT ${KAPANMA_SUTUNLARI} FROM saglik_kapanma WHERE kapandi_an >= $1 ORDER BY kapandi_an DESC LIMIT $2`, [baslangic, enCok],
  );
}

export interface KapanmaAyrintiHam extends KapanmaSatiriHam {
  kanit: string | null;
  yigin: string | null;
  hataSatirlari: unknown;
  surenIstekler: unknown;
  bellek: unknown;
  dakikalar: unknown;
}

export function kapanmaOku(db: Db, id: number): Promise<KapanmaAyrintiHam | null> {
  return db.tek<KapanmaAyrintiHam>(
    `SELECT ${KAPANMA_SUTUNLARI}, kanit, yigin, hata_satirlari AS "hataSatirlari", suren_istekler AS "surenIstekler", bellek, dakikalar
       FROM saglik_kapanma WHERE id = $1`, [id],
  );
}

export async function suresiGecenKapanmalariSil(db: Db, simdi: Date, gun: number): Promise<number> {
  const s = await db.sorgu<{ id: string }>(
    'DELETE FROM saglik_kapanma WHERE kapandi_an < $1::timestamptz - make_interval(days => $2::int) RETURNING id::text AS id', [simdi, gun],
  );
  return s.length;
}

// Şu an ekranı (3668 B): bu veritabanındaki bağlantı sayısı, izin verilen en çok bağlantı ve kilit bekleyen işlemler.
// pg_stat_activity ve pg_blocking_pids süper kullanıcı istemez; başka rolün işleminde sorgu metni boş gelir ("görünmeyen").
export interface VtSuAn {
  baglanti: number;
  azami: number;
  kilitler: { sorgu: string | null; bekletenIslem: number; beklemeSn: number }[];
}

export async function vtSuAnOku(db: Db): Promise<VtSuAn | null> {
  const ozet = await db.tek<{ baglanti: number; azami: number }>(
    "SELECT (SELECT count(*)::int FROM pg_stat_activity WHERE datname = current_database()) AS baglanti, current_setting('max_connections')::int AS azami",
  );
  if (ozet === null) return null;
  const kilitler = await db.sorgu<{ sorgu: string | null; bekleten: number; bekleme: number }>(
    `SELECT a.query AS sorgu, (pg_blocking_pids(a.pid))[1] AS bekleten,
            COALESCE(EXTRACT(EPOCH FROM (now() - a.query_start)), 0)::float8 AS bekleme
       FROM pg_stat_activity a
      WHERE a.datname = current_database() AND cardinality(pg_blocking_pids(a.pid)) > 0
      ORDER BY a.query_start LIMIT 20`,
  );
  return { baglanti: ozet.baglanti, azami: ozet.azami, kilitler: kilitler.map((k) => ({ sorgu: k.sorgu, bekletenIslem: k.bekleten, beklemeSn: k.bekleme })) };
}

// ---- Ekran hataları (3668 C) ----
export interface EkranHatasiYazisi { parmakIzi: string; sayfa: string; hata: string; yigin: string | null; surum: string | null; kisiId: number }
// Tablonun şişmesin diye en çok bu kadar ayrı hata tutulur; doluyken yeni hata satırı açılmaz, var olanın sayacı artar.
export const EKRAN_HATASI_EN_COK_SATIR = 2000;

export async function ekranHatasiYaz(db: Db, h: EkranHatasiYazisi): Promise<void> {
  await db.sorgu(
    `INSERT INTO saglik_ekran_hatasi (parmak_izi, sayfa, hata, yigin, surum, kisiler, son_kisi_id)
     SELECT $1, $2, $3, $4, $5, ARRAY[$6::int], $6::int
      WHERE (SELECT count(*) FROM saglik_ekran_hatasi) < $7
        OR EXISTS (SELECT 1 FROM saglik_ekran_hatasi WHERE parmak_izi = $1)
     ON CONFLICT (parmak_izi) DO UPDATE SET
       kez = saglik_ekran_hatasi.kez + 1, son_an = now(), surum = EXCLUDED.surum, son_kisi_id = EXCLUDED.son_kisi_id,
       kisiler = CASE WHEN $6::int = ANY (saglik_ekran_hatasi.kisiler) OR cardinality(saglik_ekran_hatasi.kisiler) >= 50
                      THEN saglik_ekran_hatasi.kisiler ELSE array_append(saglik_ekran_hatasi.kisiler, $6::int) END`,
    [h.parmakIzi, h.sayfa, h.hata, h.yigin, h.surum, h.kisiId, EKRAN_HATASI_EN_COK_SATIR],
  );
}

export interface EkranHatasiHam {
  id: number; hata: string; sayfa: string; yigin: string | null; surum: string | null; kez: number; kisiSayisi: number;
  sonKisiId: number | null; ilkAn: Date; sonAn: Date;
}

export function ekranHatalariOku(db: Db, baslangic: Date, enCok: number): Promise<EkranHatasiHam[]> {
  return db.sorgu<EkranHatasiHam>(
    `SELECT id::int AS id, hata, sayfa, yigin, surum, kez, cardinality(kisiler) AS "kisiSayisi", son_kisi_id AS "sonKisiId", ilk_an AS "ilkAn", son_an AS "sonAn"
       FROM saglik_ekran_hatasi WHERE son_an >= $1 ORDER BY son_an DESC LIMIT $2`, [baslangic, enCok],
  );
}

export async function ekranHatasiSayisi(db: Db, baslangic: Date): Promise<number> {
  const s = await db.tek<{ n: number }>('SELECT count(*)::int AS n FROM saglik_ekran_hatasi WHERE son_an >= $1', [baslangic]);
  return s?.n ?? 0;
}

export async function ekranHatasiSonAni(db: Db): Promise<Date | null> {
  const s = await db.tek<{ an: Date | null }>('SELECT max(son_an) AS an FROM saglik_ekran_hatasi');
  return s?.an ?? null;
}

export async function suresiGecenEkranHatalariniSil(db: Db, simdi: Date, gun: number): Promise<number> {
  const s = await db.sorgu<{ id: string }>(
    'DELETE FROM saglik_ekran_hatasi WHERE son_an < $1::timestamptz - make_interval(days => $2::int) RETURNING id::text AS id', [simdi, gun],
  );
  return s.length;
}

// ---- Ekran açılışı (4625) ----
export interface EkranAcilisYazisi { rota: string; sureMs: number; sonuc: string; onbellek: boolean }

export async function ekranAcilislariYaz(db: Db, olculer: readonly EkranAcilisYazisi[]): Promise<number> {
  if (olculer.length === 0) return 0;
  const s = await db.sorgu<{ id: string }>(
    `INSERT INTO saglik_ekran_acilis (rota, sure_ms, sonuc, onbellek)
     SELECT * FROM unnest($1::text[], $2::int[], $3::text[], $4::boolean[]) RETURNING id::text AS id`,
    [olculer.map((o) => o.rota), olculer.map((o) => o.sureMs), olculer.map((o) => o.sonuc), olculer.map((o) => o.onbellek)],
  );
  return s.length;
}

export interface EkranAcilisOzetiHam { rota: string; tamam: number; onbellek: number; terk: number; hata: number; zamanAsimi: number; ortancaMs: number | null; p75Ms: number | null }

// Ortanca ve P75 yalnız ağdan veri bekleyen "tamam" açılışlardan: önbellekten anlık açılış ortancayı aşağı çekmesin (4625 Risk).
export function ekranAcilisOzetiOku(db: Db, baslangic: Date, enCok: number): Promise<EkranAcilisOzetiHam[]> {
  return db.sorgu<EkranAcilisOzetiHam>(
    `SELECT rota,
            count(*) FILTER (WHERE sonuc = 'tamam')::int AS tamam,
            count(*) FILTER (WHERE sonuc = 'tamam' AND onbellek)::int AS onbellek,
            count(*) FILTER (WHERE sonuc = 'terk')::int AS terk,
            count(*) FILTER (WHERE sonuc = 'hata')::int AS hata,
            count(*) FILTER (WHERE sonuc = 'zaman-asimi')::int AS "zamanAsimi",
            percentile_cont(0.5) WITHIN GROUP (ORDER BY sure_ms) FILTER (WHERE sonuc = 'tamam' AND NOT onbellek) AS "ortancaMs",
            percentile_cont(0.75) WITHIN GROUP (ORDER BY sure_ms) FILTER (WHERE sonuc = 'tamam' AND NOT onbellek) AS "p75Ms"
       FROM saglik_ekran_acilis
      WHERE an >= $1
      GROUP BY rota
      ORDER BY count(*) DESC, rota
      LIMIT $2`,
    [baslangic, enCok],
  );
}

export async function suresiGecenEkranAcilislariniSil(db: Db, simdi: Date, gun: number): Promise<number> {
  const s = await db.sorgu<{ id: string }>(
    'DELETE FROM saglik_ekran_acilis WHERE an < $1::timestamptz - make_interval(days => $2::int) RETURNING id::text AS id', [simdi, gun],
  );
  return s.length;
}

// ---- Veritabanı (3668 C) ----
export type VtEklentiDurumu = 'var' | 'yok' | 'yetkisiz';
export interface VtSorguHam { sorgu: string; cagri: number; toplamMs: number; ortMs: number; satir: number }

// pg_stat_statements bir PostgreSQL eklentisidir (kurulum/yavas-sorgular.md); kurulu değilse ya da okunamıyorsa durum söylenir, sayı uydurulmaz.
// Sorgu metni, okuyan rol pg_read_all_stats üyesi değilse başkasının sorgusunda "<insufficient privilege>" gelir.
export async function vtPahaliSorgular(db: Db, enCok: number): Promise<{ durum: VtEklentiDurumu; sorgular: VtSorguHam[] }> {
  const var_ = await db.tek<{ var: boolean }>("SELECT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_stat_statements') AS var");
  if (var_?.var !== true) return { durum: 'yok', sorgular: [] };
  try {
    const s = await db.sorgu<VtSorguHam>(
      `SELECT query AS sorgu, calls::float8 AS cagri, total_exec_time AS "toplamMs", mean_exec_time AS "ortMs", rows::float8 AS satir
         FROM pg_stat_statements WHERE dbid = (SELECT oid FROM pg_database WHERE datname = current_database())
        ORDER BY total_exec_time DESC LIMIT $1`, [enCok],
    );
    if (s.length > 0 && s.every((r) => r.sorgu === '<insufficient privilege>')) return { durum: 'yetkisiz', sorgular: [] };
    return { durum: 'var', sorgular: s.filter((r) => r.sorgu !== '<insufficient privilege>') };
  } catch {
    // Eklenti kurulu ama bu veritabanında CREATE EXTENSION yapılmamış ya da görünüm okunamıyor.
    return { durum: 'yok', sorgular: [] };
  }
}

export interface VtTabloHam { ad: string; okunanSatir: number; tamTarama: number; dizinTaramasi: number | null; yazma: number; canliSatir: number }

export function vtTabloKullanimi(db: Db, enCok: number): Promise<VtTabloHam[]> {
  return db.sorgu<VtTabloHam>(
    `SELECT relname AS ad, (coalesce(seq_tup_read, 0) + coalesce(idx_tup_fetch, 0))::float8 AS "okunanSatir", coalesce(seq_scan, 0)::float8 AS "tamTarama",
            idx_scan::float8 AS "dizinTaramasi", (coalesce(n_tup_ins, 0) + coalesce(n_tup_upd, 0) + coalesce(n_tup_del, 0))::float8 AS yazma, n_live_tup::float8 AS "canliSatir"
       FROM pg_stat_user_tables ORDER BY (coalesce(seq_tup_read, 0) + coalesce(idx_tup_fetch, 0)) DESC, relname LIMIT $1`, [enCok],
  );
}

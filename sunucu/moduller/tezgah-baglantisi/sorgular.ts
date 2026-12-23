import type { Db } from '#cekirdek/db.ts';
import { zamanMetni } from '#cekirdek/zaman.ts';
import type { TezgahDurumu } from '#paylasilan/sozlesme/tezgah-baglantisi.ts';
import { SAYILMAYAN_SAYAC_ALT_TURLERI } from '#paylasilan/sozlesme/tezgah-deneme-sabitleri.ts';
import type { AlanSecimleri } from '#paylasilan/sozlesme/tezgah-deneme-sabitleri.ts';
import type { AlanTanimi, GecmisKaydi, GecmisKategorisi, Lsv2ProgramDosyasi, Lsv2TakimSatiri, OmurDegeri, TezgahOgesi, TezgahOzeti, TezgahTanimi, TezgahVarligi } from './kurallar.ts';

export interface OkumaSatiri extends TezgahOzeti {
  cihazAdi: string;
  okundu: string;
}

const SUTUNLAR = `cihaz_adi AS "cihazAdi", durum, calisma, mod, program, sayac, takim, is_mili_hizi::float8 AS "isMiliHizi",
  is_mili_yuku::float8 AS "isMiliYuku", is_mili_sicakligi::float8 AS "isMiliSicakligi", ilerleme::float8 AS ilerleme, alarm, ${zamanMetni('okundu')} AS okundu`;

export function okumalar(db: Db): Promise<OkumaSatiri[]> {
  return db.sorgu<OkumaSatiri>(`SELECT ${SUTUNLAR} FROM tezgah_okuma ORDER BY cihaz_adi`);
}

export function okumaGetir(db: Db, cihazAdi: string): Promise<(OkumaSatiri & { ogeler: TezgahOgesi[] }) | null> {
  return db.tek(`SELECT ${SUTUNLAR}, ogeler FROM tezgah_okuma WHERE cihaz_adi = $1`, [cihazAdi]);
}

// 4399 şeridi: her 5 sn okunur, öğeler (büyük JSON) gelmez.
export function seritOkumasi(db: Db, cihazAdi: string): Promise<{ durum: TezgahDurumu; program: string | null; alarm: string | null; okundu: string } | null> {
  return db.tek(`SELECT durum, program, alarm, ${zamanMetni('okundu')} AS okundu FROM tezgah_okuma WHERE cihaz_adi = $1`, [cihazAdi]);
}

// Son durum örneği: örnek yalnız durum değişince yazılır, anı şimdiki durumun başıdır.
export function sonDurumOrnegi(db: Db, cihazAdi: string): Promise<{ zaman: string; durum: TezgahDurumu } | null> {
  return db.tek(`SELECT ${zamanMetni('zaman')} AS zaman, durum FROM tezgah_ornek WHERE cihaz_adi = $1 ORDER BY zaman DESC, id DESC LIMIT 1`, [cihazAdi]);
}

export async function oncekiDurum(db: Db, cihazAdi: string): Promise<TezgahDurumu | null> {
  return (await db.tek<{ durum: TezgahDurumu }>('SELECT durum FROM tezgah_okuma WHERE cihaz_adi = $1', [cihazAdi]))?.durum ?? null;
}

export async function okumaYaz(db: Db, cihazAdi: string, o: TezgahOzeti, ogeler: readonly TezgahOgesi[], zaman: Date): Promise<void> {
  await db.sorgu(
    `INSERT INTO tezgah_okuma (cihaz_adi, durum, calisma, mod, program, sayac, takim, is_mili_hizi, is_mili_yuku, ilerleme, alarm, ogeler, okundu, is_mili_sicakligi)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12::jsonb, $13, $14)
     ON CONFLICT (cihaz_adi) DO UPDATE SET durum = EXCLUDED.durum, calisma = EXCLUDED.calisma, mod = EXCLUDED.mod, program = EXCLUDED.program,
       sayac = EXCLUDED.sayac, takim = EXCLUDED.takim, is_mili_hizi = EXCLUDED.is_mili_hizi, is_mili_yuku = EXCLUDED.is_mili_yuku,
       ilerleme = EXCLUDED.ilerleme, alarm = EXCLUDED.alarm, ogeler = EXCLUDED.ogeler, okundu = EXCLUDED.okundu,
       is_mili_sicakligi = EXCLUDED.is_mili_sicakligi`,
    [cihazAdi, o.durum, o.calisma, o.mod, o.program, o.sayac, o.takim, o.isMiliHizi, o.isMiliYuku, o.ilerleme, o.alarm, JSON.stringify(ogeler), zaman, o.isMiliSicakligi],
  );
}

export async function ornekYaz(db: Db, cihazAdi: string, zaman: Date, durum: TezgahDurumu, sayac: number | null): Promise<void> {
  await db.sorgu('INSERT INTO tezgah_ornek (cihaz_adi, zaman, durum, sayac) VALUES ($1, $2, $3, $4)', [cihazAdi, zaman, durum, sayac]);
}

export async function eskiOrnekleriSil(db: Db, sinir: Date): Promise<void> {
  await db.sorgu('DELETE FROM tezgah_ornek WHERE zaman < $1', [sinir]);
}

// Servis cevap verdi: bilinen her tezgahın son okuma anı yenilenir (değişiklik yoksa da). Heidenhain makineleri kendi turlarında yenilenir.
export async function okunduYenile(db: Db, zaman: Date, haric: readonly string[] = []): Promise<void> {
  await db.sorgu('UPDATE tezgah_okuma SET okundu = $1 WHERE NOT (lower(cihaz_adi) = ANY($2::text[]))', [zaman, haric.map((a) => a.toLowerCase())]);
}

export async function ogeleriGetir(db: Db, cihazAdi: string): Promise<TezgahOgesi[] | null> {
  return (await db.tek<{ ogeler: TezgahOgesi[] }>('SELECT ogeler FROM tezgah_okuma WHERE cihaz_adi = $1', [cihazAdi]))?.ogeler ?? null;
}

export async function tanimlariYaz(db: Db, tanimlar: readonly TezgahTanimi[]): Promise<void> {
  for (const t of tanimlar) {
    await db.sorgu('DELETE FROM tezgah_alan_tanimi WHERE cihaz_adi = $1', [t.cihazAdi]);
    if (t.alanlar.length === 0) continue;
    await db.sorgu(
      `INSERT INTO tezgah_alan_tanimi (cihaz_adi, data_item_id, tur, alt_tur, bilesen, bilesen_adi, birim, kategori)
       SELECT $1, * FROM unnest($2::text[], $3::text[], $4::text[], $5::text[], $6::text[], $7::text[], $8::text[])
       ON CONFLICT DO NOTHING`,
      [t.cihazAdi, t.alanlar.map((a) => a.kimlik), t.alanlar.map((a) => a.tur), t.alanlar.map((a) => a.altTur), t.alanlar.map((a) => a.bilesen),
        t.alanlar.map((a) => a.bilesenAdi), t.alanlar.map((a) => a.birim), t.alanlar.map((a) => a.kategori)],
    );
  }
}

export function tanimlariGetir(db: Db, cihazAdi: string): Promise<(AlanTanimi & { kimlik: string })[]> {
  return db.sorgu(
    `SELECT data_item_id AS kimlik, tur, alt_tur AS "altTur", bilesen, bilesen_adi AS "bilesenAdi", birim, kategori
     FROM tezgah_alan_tanimi WHERE cihaz_adi = $1 ORDER BY bilesen, bilesen_adi, tur`,
    [cihazAdi],
  );
}

export async function kategorileriGetir(db: Db, cihazAdi: string): Promise<Map<string, GecmisKategorisi>> {
  const satirlar = await db.sorgu<{ kimlik: string; kategori: GecmisKategorisi }>('SELECT data_item_id AS kimlik, kategori FROM tezgah_alan_tanimi WHERE cihaz_adi = $1', [cihazAdi]);
  return new Map(satirlar.map((r) => [r.kimlik, r.kategori]));
}

// Aynı (cihaz, öğe, sıra, zaman) ikinci kez yazılmaz: /current tekrarı ve yeniden denenen tur çift satır üretmez. Gerçekten eklenen satır sayısı döner.
export async function gecmisYaz(db: Db, kayitlar: readonly GecmisKaydi[]): Promise<number> {
  if (kayitlar.length === 0) return 0;
  const r = await db.tek<{ n: number }>(
    `WITH eklenen AS (
       INSERT INTO tezgah_deger_gecmisi (cihaz_adi, data_item_id, sira, zaman, deger, kosul)
       SELECT * FROM unnest($1::text[], $2::text[], $3::bigint[], $4::timestamptz[], $5::text[], $6::text[])
       ON CONFLICT ON CONSTRAINT tezgah_deger_gecmisi_tekil DO NOTHING RETURNING 1)
     SELECT count(*)::int AS n FROM eklenen`,
    [kayitlar.map((k) => k.cihazAdi), kayitlar.map((k) => k.kimlik), kayitlar.map((k) => k.sira), kayitlar.map((k) => k.zaman),
      kayitlar.map((k) => k.deger), kayitlar.map((k) => k.kosul)],
  );
  return r?.n ?? 0;
}

export async function boslukYaz(db: Db, zaman: Date, neden: 'tampon-asildi' | 'servis-yeniden-basladi' | 'satir-siniri', istenen: number | null, ilk: number | null): Promise<void> {
  await db.sorgu('INSERT INTO tezgah_veri_boslugu (zaman, neden, istenen_sira, ilk_sira) VALUES ($1, $2, $3, $4)', [zaman, neden, istenen, ilk]);
}

export async function bosluklariTemizle(db: Db, sinir: Date): Promise<void> {
  await db.sorgu('DELETE FROM tezgah_veri_boslugu WHERE zaman < $1', [sinir]);
}

// Temizlik parçası: en çok `parca` satır silinir, silinen sayı döner (parçadan azsa iş bitmiştir).
// Kimlikler ARRAY(...) ile bir kez toplanır: `id IN (alt sorgu)` biçiminde tablo boşken alınmış istatistik (satır 0, sayfa var)
// planlayıcıya iç içe döngü seçtirir, alt sorgu her satır için yeniden koşar ve 150.000 satırda dakikalar sürer.
export async function eskiGecmisParcasiniSil(db: Db, sinir: Date, parca: number): Promise<number> {
  const r = await db.tek<{ n: number }>(
    `WITH silinen AS (DELETE FROM tezgah_deger_gecmisi WHERE id = ANY (ARRAY(SELECT id FROM tezgah_deger_gecmisi WHERE zaman < $1 LIMIT $2)) RETURNING 1)
     SELECT count(*)::int AS n FROM silinen`,
    [sinir, parca],
  );
  return r?.n ?? 0;
}

// Satır sınırı: en eski satırlar silinir; silinenlerin en yenisinin zamanı döner (veri boşluğu o ana yazılır). ARRAY(...): yukarıdaki not.
export async function enEskiGecmisParcasiniSil(db: Db, parca: number): Promise<{ silinen: number; sonZaman: string | null }> {
  const r = await db.tek<{ n: number; son: string | null }>(
    `WITH silinen AS (DELETE FROM tezgah_deger_gecmisi WHERE id = ANY (ARRAY(SELECT id FROM tezgah_deger_gecmisi ORDER BY zaman, id LIMIT $1)) RETURNING zaman)
     SELECT count(*)::int AS n, ${zamanMetni('max(zaman)')} AS son FROM silinen`,
    [parca],
  );
  return { silinen: r?.n ?? 0, sonZaman: r?.son ?? null };
}

export async function gecmisSatirSay(db: Db): Promise<number> {
  return (await db.tek<{ n: number }>('SELECT count(*)::int AS n FROM tezgah_deger_gecmisi'))?.n ?? 0;
}

export async function gecmisBoyutu(db: Db): Promise<{ diskBayt: number | null; enEski: string | null }> {
  const r = await db.tek<{ bayt: number | null; eski: string | null }>(
    `SELECT pg_total_relation_size(to_regclass('tezgah_deger_gecmisi'))::float8 AS bayt, (SELECT ${zamanMetni('min(zaman)')} FROM tezgah_deger_gecmisi) AS eski`,
  );
  return { diskBayt: r?.bayt ?? null, enEski: r?.eski ?? null };
}

export async function varliklariYaz(db: Db, varliklar: readonly TezgahVarligi[], zaman: Date): Promise<void> {
  await db.sorgu('DELETE FROM tezgah_varlik');
  for (const v of varliklar) {
    await db.sorgu(
      `INSERT INTO tezgah_varlik (asset_id, tur, takim_no, omurler, zaman, okundu) VALUES ($1, $2, $3, $4::jsonb, $5, $6)
       ON CONFLICT (asset_id) DO UPDATE SET tur = EXCLUDED.tur, takim_no = EXCLUDED.takim_no, omurler = EXCLUDED.omurler, zaman = EXCLUDED.zaman, okundu = EXCLUDED.okundu`,
      [v.kimlik, v.tur, v.takimNo, JSON.stringify(v.omurler), v.zaman === null || Number.isNaN(Date.parse(v.zaman)) ? null : new Date(v.zaman), zaman],
    );
  }
}

export interface VarlikSatiri {
  kimlik: string;
  tur: string;
  takimNo: string | null;
  omurler: OmurDegeri[];
  zaman: string | null;
}

export function varliklar(db: Db): Promise<VarlikSatiri[]> {
  return db.sorgu(`SELECT asset_id AS kimlik, tur, takim_no AS "takimNo", omurler, ${zamanMetni('zaman')} AS zaman FROM tezgah_varlik ORDER BY takim_no NULLS LAST, asset_id`);
}

export async function sonVarlikOkuma(db: Db): Promise<string | null> {
  return (await db.tek<{ z: string | null }>(`SELECT ${zamanMetni('max(okundu)')} AS z FROM tezgah_varlik`))?.z ?? null;
}

export function bosluklar(db: Db, sinir: Date): Promise<{ zaman: string; neden: 'tampon-asildi' | 'servis-yeniden-basladi' | 'satir-siniri' }[]> {
  return db.sorgu(`SELECT ${zamanMetni('zaman')} AS zaman, neden FROM tezgah_veri_boslugu WHERE zaman >= $1 ORDER BY zaman`, [sinir]);
}

const SAYI_KALIBI = '^-?[0-9]+(\\.[0-9]+)?([eE][-+]?[0-9]+)?$';

// Son bir saatin değerleri dakikalık ortalamaya indirilir (en çok 60 nokta); sayı olmayan değer atlanır.
export function egriler(db: Db, cihazAdi: string, baslangic: Date): Promise<{ kimlik: string; zaman: string; deger: number }[]> {
  return db.sorgu(
    `SELECT data_item_id AS kimlik, ${zamanMetni('date_bin(\'1 minute\', zaman, $2::timestamptz)')} AS zaman, avg(deger::float8)::float8 AS deger
     FROM tezgah_deger_gecmisi WHERE cihaz_adi = $1 AND zaman >= $2 AND kosul IS NULL AND deger ~ '${SAYI_KALIBI}'
     GROUP BY 1, date_bin('1 minute', zaman, $2::timestamptz) ORDER BY 1, 2`,
    [cihazAdi, baslangic],
  );
}

export interface KosulSatiri {
  kimlik: string;
  hal: string;
  ileti: string | null;
  baslangic: string;
  bitis: string | null;
}

// Her kayıt bir sonraki kaydın zamanında biter; son kayıt sürüyordur (bitis null).
export function kosullar(db: Db, cihazAdi: string, baslangic: Date): Promise<KosulSatiri[]> {
  return db.sorgu(
    `SELECT kimlik, hal, ileti, ${zamanMetni('zaman')} AS baslangic, ${zamanMetni('bitis')} AS bitis FROM (
       SELECT data_item_id AS kimlik, kosul AS hal, deger AS ileti, zaman,
              lead(zaman) OVER (PARTITION BY data_item_id ORDER BY zaman, sira) AS bitis
       FROM tezgah_deger_gecmisi WHERE cihaz_adi = $1 AND kosul IS NOT NULL AND zaman >= $2
     ) k ORDER BY zaman DESC LIMIT 100`,
    [cihazAdi, baslangic],
  );
}

export async function sonOkuma(db: Db): Promise<string | null> {
  return (await db.tek<{ z: string | null }>(`SELECT ${zamanMetni('max(okundu)')} AS z FROM tezgah_okuma`))?.z ?? null;
}

export async function turGetir(db: Db, cihazAdi: string): Promise<string | null> {
  return (await db.sorgu<{ tur: string }>('SELECT tur FROM tezgah_turu WHERE cihaz_adi = $1', [cihazAdi]))[0]?.tur ?? null;
}

export async function turYaz(db: Db, cihazAdi: string, tur: string | null): Promise<void> {
  if (tur === null) {
    await db.sorgu('DELETE FROM tezgah_turu WHERE cihaz_adi = $1', [cihazAdi]);
    return;
  }
  await db.sorgu(
    'INSERT INTO tezgah_turu (cihaz_adi, tur) VALUES ($1, $2) ON CONFLICT (cihaz_adi) DO UPDATE SET tur = EXCLUDED.tur, guncellendi = now()',
    [cihazAdi, tur],
  );
}

// ---- Heidenhain takım tablosu (kart 3790) ----
const TAKIM_SUTUNLARI = 'takim_no AS no, ad, boy, yaricap, omur, kullanilan, kilitli';

export function lsv2TakimlariGetir(db: Db, cihazAdi: string): Promise<Lsv2TakimSatiri[]> {
  return db.sorgu<Lsv2TakimSatiri>(`SELECT ${TAKIM_SUTUNLARI} FROM tezgah_lsv2_takim WHERE cihaz_adi = $1 ORDER BY takim_no`, [cihazAdi]);
}

// Son durum makine başına bütünüyle yenilenir: tablodan çıkan takım son durumdan da çıkar.
export async function lsv2TakimlariYaz(db: Db, cihazAdi: string, satirlar: readonly Lsv2TakimSatiri[], zaman: Date): Promise<void> {
  await db.sorgu('DELETE FROM tezgah_lsv2_takim WHERE cihaz_adi = $1', [cihazAdi]);
  if (satirlar.length === 0) return;
  await db.sorgu(
    `INSERT INTO tezgah_lsv2_takim (cihaz_adi, takim_no, ad, boy, yaricap, omur, kullanilan, kilitli, okundu)
     SELECT $1, * , $9 FROM unnest($2::int[], $3::text[], $4::float8[], $5::float8[], $6::float8[], $7::float8[], $8::bool[])
     ON CONFLICT DO NOTHING`,
    [cihazAdi, satirlar.map((s) => s.no), satirlar.map((s) => s.ad?.slice(0, 100) ?? null), satirlar.map((s) => s.boy), satirlar.map((s) => s.yaricap),
      satirlar.map((s) => s.omur), satirlar.map((s) => s.kullanilan), satirlar.map((s) => s.kilitli), zaman],
  );
}

export async function lsv2TakimGecmisiYaz(db: Db, cihazAdi: string, satirlar: readonly Lsv2TakimSatiri[], zaman: Date): Promise<void> {
  if (satirlar.length === 0) return;
  await db.sorgu(
    `INSERT INTO tezgah_lsv2_takim_gecmisi (cihaz_adi, takim_no, zaman, omur, kullanilan, kilitli)
     SELECT $1, n, $2, o, k, l FROM unnest($3::int[], $4::float8[], $5::float8[], $6::bool[]) AS u(n, o, k, l)`,
    [cihazAdi, zaman, satirlar.map((s) => s.no), satirlar.map((s) => s.omur), satirlar.map((s) => s.kullanilan), satirlar.map((s) => s.kilitli)],
  );
}

export async function lsv2TakimGecmisiSay(db: Db, cihazAdi: string): Promise<number> {
  return (await db.tek<{ n: number }>('SELECT count(*)::int AS n FROM tezgah_lsv2_takim_gecmisi WHERE cihaz_adi = $1', [cihazAdi]))?.n ?? 0;
}

export async function lsv2SeyrekYaz(db: Db, cihazAdi: string, zaman: Date, takimTani: string | null, programTani: string | null): Promise<void> {
  await db.sorgu(
    `INSERT INTO tezgah_lsv2_seyrek (cihaz_adi, okundu, takim_tani, program_tani) VALUES ($1, $2, $3, $4)
     ON CONFLICT (cihaz_adi) DO UPDATE SET okundu = EXCLUDED.okundu, takim_tani = EXCLUDED.takim_tani, program_tani = EXCLUDED.program_tani`,
    [cihazAdi, zaman, takimTani?.slice(0, 200) ?? null, programTani?.slice(0, 200) ?? null],
  );
}

export function lsv2SeyrekGetir(db: Db, cihazAdi: string): Promise<{ okundu: string; takimTani: string | null; programTani: string | null } | null> {
  return db.tek(
    `SELECT ${zamanMetni('okundu')} AS okundu, takim_tani AS "takimTani", program_tani AS "programTani" FROM tezgah_lsv2_seyrek WHERE cihaz_adi = $1`,
    [cihazAdi],
  );
}

// Program listesi son durumu makine başına bütünüyle yenilenir (geçmiş tutulmaz).
export async function lsv2ProgramlariYaz(db: Db, cihazAdi: string, dosyalar: readonly Lsv2ProgramDosyasi[], zaman: Date): Promise<void> {
  await db.sorgu('DELETE FROM tezgah_lsv2_program WHERE cihaz_adi = $1', [cihazAdi]);
  if (dosyalar.length === 0) return;
  await db.sorgu(
    `INSERT INTO tezgah_lsv2_program (cihaz_adi, ad, boyut, tarih, okundu)
     SELECT $1, * , $5 FROM unnest($2::text[], $3::bigint[], $4::timestamptz[])
     ON CONFLICT DO NOTHING`,
    [cihazAdi, dosyalar.map((d) => d.ad), dosyalar.map((d) => d.boyut), dosyalar.map((d) => d.tarih), zaman],
  );
}

export function lsv2ProgramlariGetir(db: Db, cihazAdi: string): Promise<Lsv2ProgramDosyasi[]> {
  return db.sorgu<Lsv2ProgramDosyasi>(
    `SELECT ad, boyut::float8 AS boyut, ${zamanMetni('tarih')} AS tarih FROM tezgah_lsv2_program WHERE cihaz_adi = $1 ORDER BY ad`,
    [cihazAdi],
  );
}

/* ---------------- deneme sayfası (kart 3811) ---------------- */
export interface EslemeSatiri {
  cihazAdi: string;
  makineId: number | null;
  cevrimdeParca: number;
  durusEsigiDk: number;
  alarmKaynagi: 'smartes' | 'terminal' | null;
  sayacOgesi: string | null;
  secimler: AlanSecimleri;
  degistirenKisiId: number;
  degisti: string;
}

// 4624 bölüm 2: beş değerin seçili öğeleri (null otomatik).
const SECIM_SUTUNLARI = `json_build_object('isMiliYuku', is_mili_yuku_ogesi, 'isMiliHizi', is_mili_hizi_ogesi, 'isMiliSicakligi', is_mili_sicakligi_ogesi,
  'takim', takim_ogesi, 'ilerleme', ilerleme_ogesi)`;
const SECIMSIZ_SATIR: AlanSecimleri = { isMiliYuku: null, isMiliHizi: null, isMiliSicakligi: null, takim: null, ilerleme: null };
export async function alanSecimiGetir(db: Db, cihazAdi: string): Promise<AlanSecimleri> {
  return (await db.tek<{ s: AlanSecimleri }>(`SELECT ${SECIM_SUTUNLARI} AS s FROM tezgah_makine_esleme WHERE cihaz_adi = $1`, [cihazAdi]))?.s ?? SECIMSIZ_SATIR;
}
// Eşleme satırı yoksa açılır (alarm kaynağı gibi); yalnız beş seçim sütunu yazılır, öteki eşleme alanları korunur.
export async function alanSecimiYaz(db: Db, cihazAdi: string, s: AlanSecimleri, kisiId: number): Promise<void> {
  await db.sorgu(
    `INSERT INTO tezgah_makine_esleme (cihaz_adi, is_mili_yuku_ogesi, is_mili_hizi_ogesi, is_mili_sicakligi_ogesi, takim_ogesi, ilerleme_ogesi, degistiren_kisi_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     ON CONFLICT (cihaz_adi) DO UPDATE SET is_mili_yuku_ogesi = EXCLUDED.is_mili_yuku_ogesi, is_mili_hizi_ogesi = EXCLUDED.is_mili_hizi_ogesi,
       is_mili_sicakligi_ogesi = EXCLUDED.is_mili_sicakligi_ogesi, takim_ogesi = EXCLUDED.takim_ogesi, ilerleme_ogesi = EXCLUDED.ilerleme_ogesi,
       degistiren_kisi_id = EXCLUDED.degistiren_kisi_id, degisti = now()`,
    [cihazAdi, s.isMiliYuku, s.isMiliHizi, s.isMiliSicakligi, s.takim, s.ilerleme, kisiId],
  );
}
// Eşleme ekranının seçenekleri: her tezgâhın son okumasındaki öğeler.
export function sonOgeler(db: Db): Promise<{ cihazAdi: string; ogeler: TezgahOgesi[] }[]> {
  return db.sorgu('SELECT cihaz_adi AS "cihazAdi", ogeler FROM tezgah_okuma ORDER BY cihaz_adi');
}

export function eslemeleriGetir(db: Db): Promise<EslemeSatiri[]> {
  return db.sorgu<EslemeSatiri>(
    `SELECT cihaz_adi AS "cihazAdi", makine_id AS "makineId", cevrimde_parca AS "cevrimdeParca", durus_esigi_dk AS "durusEsigiDk",
            alarm_kaynagi AS "alarmKaynagi", sayac_ogesi AS "sayacOgesi", ${SECIM_SUTUNLARI} AS secimler, degistiren_kisi_id AS "degistirenKisiId", ${zamanMetni('degisti')} AS degisti
       FROM tezgah_makine_esleme ORDER BY cihaz_adi`,
  );
}

// sayacOgesi verilmezse (undefined) kayıtlı seçim korunur; null "ilk sayaç"tır.
export async function eslemeYaz(
  db: Db, cihazAdi: string, e: { makineId: number | null; cevrimdeParca: number; durusEsigiDk: number; sayacOgesi?: string | null }, kisiId: number,
): Promise<void> {
  await db.sorgu(
    `INSERT INTO tezgah_makine_esleme (cihaz_adi, makine_id, cevrimde_parca, durus_esigi_dk, degistiren_kisi_id, sayac_ogesi) VALUES ($1, $2, $3, $4, $5, $6)
     ON CONFLICT (cihaz_adi) DO UPDATE SET makine_id = EXCLUDED.makine_id, cevrimde_parca = EXCLUDED.cevrimde_parca,
       durus_esigi_dk = EXCLUDED.durus_esigi_dk, degistiren_kisi_id = EXCLUDED.degistiren_kisi_id, degisti = now(),
       sayac_ogesi = CASE WHEN $7 THEN EXCLUDED.sayac_ogesi ELSE tezgah_makine_esleme.sayac_ogesi END`,
    [cihazAdi, e.makineId, e.cevrimdeParca, e.durusEsigiDk, kisiId, e.sayacOgesi ?? null, e.sayacOgesi !== undefined],
  );
}

// Sayaç öğesi seçimi (4347 D3): eşlemede seçilen öğe ve probe'da hedef/kalan alt türlü PartCount kimlikleri.
const PART_COUNT_KOSULU = "lower(replace(tur, '_', '')) = 'partcount'";
export async function sayacSecimiGetir(db: Db, cihazAdi: string): Promise<{ secili: string | null; atlanacak: string[] }> {
  const r = await db.tek<{ secili: string | null; atlanacak: string[] }>(
    `SELECT (SELECT sayac_ogesi FROM tezgah_makine_esleme WHERE cihaz_adi = $1) AS secili,
            COALESCE((SELECT array_agg(data_item_id ORDER BY data_item_id) FROM tezgah_alan_tanimi
                       WHERE cihaz_adi = $1 AND ${PART_COUNT_KOSULU} AND upper(alt_tur) = ANY($2::text[])), '{}') AS atlanacak`,
    [cihazAdi, [...SAYILMAYAN_SAYAC_ALT_TURLERI]],
  );
  return r ?? { secili: null, atlanacak: [] };
}

export interface SayacAdayiSatiri { cihazAdi: string; kimlik: string; altTur: string | null; bilesen: string | null }
// Probe'daki PartCount öğeleri, eşleme ekranındaki seçim için (bileşen adı varsa o, yoksa bileşen türü).
export function sayacAdaylariGetir(db: Db): Promise<SayacAdayiSatiri[]> {
  return db.sorgu<SayacAdayiSatiri>(
    `SELECT cihaz_adi AS "cihazAdi", data_item_id AS kimlik, alt_tur AS "altTur", COALESCE(bilesen_adi, bilesen) AS bilesen
       FROM tezgah_alan_tanimi WHERE ${PART_COUNT_KOSULU} ORDER BY cihaz_adi, data_item_id`,
  );
}

// Yalnız alarm kaynağı (4128): eşleme satırı yoksa varsayılanlarla açılır; makine ve deneme ayarları değişmez.
export async function alarmKaynagiYaz(db: Db, cihazAdi: string, alarmKaynagi: 'smartes' | 'terminal' | null, kisiId: number): Promise<void> {
  await db.sorgu(
    `INSERT INTO tezgah_makine_esleme (cihaz_adi, alarm_kaynagi, degistiren_kisi_id) VALUES ($1, $2, $3)
     ON CONFLICT (cihaz_adi) DO UPDATE SET alarm_kaynagi = EXCLUDED.alarm_kaynagi, degistiren_kisi_id = EXCLUDED.degistiren_kisi_id, degisti = now()`,
    [cihazAdi, alarmKaynagi, kisiId],
  );
}

export async function durusEsigiDk(db: Db, cihazAdi: string): Promise<number | null> {
  return (await db.tek<{ dk: number }>('SELECT durus_esigi_dk AS dk FROM tezgah_makine_esleme WHERE cihaz_adi = $1', [cihazAdi]))?.dk ?? null;
}

export async function makineninEslemesi(db: Db, makineId: number): Promise<string | null> {
  return (await db.tek<{ cihazAdi: string }>('SELECT cihaz_adi AS "cihazAdi" FROM tezgah_makine_esleme WHERE makine_id = $1', [makineId]))?.cihazAdi ?? null;
}

export function acikAlarmlar(db: Db, cihazAdi: string): Promise<{ oge: string; kod: string | null; metin: string }[]> {
  return db.sorgu('SELECT oge, kod, metin FROM tezgah_alarm_olayi WHERE cihaz_adi = $1 AND bitis IS NULL', [cihazAdi]);
}

export async function alarmlariKapat(db: Db, cihazAdi: string, ogeler: readonly string[], zaman: Date): Promise<void> {
  if (ogeler.length === 0) return;
  await db.sorgu('UPDATE tezgah_alarm_olayi SET bitis = GREATEST($3, baslangic) WHERE cihaz_adi = $1 AND oge = ANY($2::text[]) AND bitis IS NULL', [cihazAdi, [...ogeler], zaman]);
}

export async function alarmlariAc(db: Db, cihazAdi: string, alarmlar: readonly { oge: string; kod: string | null; metin: string }[], zaman: Date): Promise<void> {
  for (const a of alarmlar) {
    await db.sorgu(
      'INSERT INTO tezgah_alarm_olayi (cihaz_adi, oge, kod, metin, baslangic) VALUES ($1, $2, $3, left($4, 1000), $5)',
      [cihazAdi, a.oge, a.kod, a.metin, zaman],
    );
  }
}

export async function eskiAlarmlariSil(db: Db, sinir: Date): Promise<void> {
  await db.sorgu('DELETE FROM tezgah_alarm_olayi WHERE bitis IS NOT NULL AND bitis < $1', [sinir]);
}

export interface AlarmOlayiSatiri { cihazAdi: string; kod: string | null; metin: string; baslangic: string; bitis: string | null }
export function alarmOlaylari(db: Db, baslangic: Date, bitis: Date): Promise<AlarmOlayiSatiri[]> {
  return db.sorgu<AlarmOlayiSatiri>(
    `SELECT cihaz_adi AS "cihazAdi", kod, metin, ${zamanMetni('baslangic')} AS baslangic, ${zamanMetni('bitis')} AS bitis
       FROM tezgah_alarm_olayi WHERE baslangic < $2 AND COALESCE(bitis, $2) > $1 ORDER BY baslangic, id`,
    [baslangic, bitis],
  );
}

/* ---------------- sayaç artışı ve program sürümü (kart 3811-2) ---------------- */
// Son sayaç satırı ve okunduğu öğe (4347 D3 öncesi satırlarda öğe boştur).
export async function sonSayac(db: Db, cihazAdi: string): Promise<{ deger: number; oge: string | null } | null> {
  const r = await db.tek<{ deger: string; oge: string | null }>(
    'SELECT deger, sayac_ogesi AS oge FROM tezgah_sayac_artisi WHERE cihaz_adi = $1 ORDER BY zaman DESC, id DESC LIMIT 1', [cihazAdi],
  );
  return r === null ? null : { deger: Number(r.deger), oge: r.oge };
}

export async function sayacDegisimiYaz(
  db: Db, cihazAdi: string, zaman: Date, onceki: number | null, deger: number, b: { program: string | null; kip: string | null; dryrun: boolean | null; singleblock: boolean | null },
  sayacOgesi: string | null = null,
): Promise<void> {
  await db.sorgu(
    `INSERT INTO tezgah_sayac_artisi (cihaz_adi, zaman, onceki, deger, program, kip, dryrun, singleblock, sayac_ogesi)
     VALUES ($1, $2, $3, $4, left($5, 500), left($6, 60), $7, $8, $9)`,
    [cihazAdi, zaman, onceki, deger, b.program, b.kip, b.dryrun, b.singleblock, sayacOgesi],
  );
}

export async function eskiSayacArtislariniSil(db: Db, sinir: Date): Promise<void> {
  // Cihazın son satırı tabandır, silinmez (yoksa sonraki okuma aradaki artışı göremezdi).
  await db.sorgu(
    `DELETE FROM tezgah_sayac_artisi a WHERE a.zaman < $1
       AND EXISTS (SELECT 1 FROM tezgah_sayac_artisi b WHERE b.cihaz_adi = a.cihaz_adi AND (b.zaman, b.id) > (a.zaman, a.id))`,
    [sinir],
  );
}

export interface SayacArtisiSatiri { cihazAdi: string; zaman: string; onceki: number | null; deger: number; program: string | null; kip: string | null; dryrun: boolean | null; singleblock: boolean | null }
// Penceredeki değişimler; pencere başından önceki son satır da gelir (taban).
export function sayacArtislari(db: Db, cihazlar: readonly string[], baslangic: Date, bitis: Date): Promise<SayacArtisiSatiri[]> {
  return db.sorgu<SayacArtisiSatiri>(
    `SELECT cihaz_adi AS "cihazAdi", ${zamanMetni('zaman')} AS zaman, onceki::float8 AS onceki, deger::float8 AS deger, program, kip, dryrun, singleblock
       FROM tezgah_sayac_artisi WHERE cihaz_adi = ANY($1::text[]) AND zaman >= $2 AND zaman < $3
     ORDER BY cihaz_adi, zaman, id`,
    [[...cihazlar], baslangic, bitis],
  );
}

// Son sayaç satırları zaman sırasıyla (4399 şeridinin son çevrimi; pencere yok, satır sayısıyla sınırlı).
export async function sonSayacSatirlari(db: Db, cihazAdi: string, adet: number): Promise<SayacArtisiSatiri[]> {
  const r = await db.sorgu<SayacArtisiSatiri>(
    `SELECT cihaz_adi AS "cihazAdi", ${zamanMetni('zaman')} AS zaman, onceki::float8 AS onceki, deger::float8 AS deger, program, kip, dryrun, singleblock
       FROM tezgah_sayac_artisi WHERE cihaz_adi = $1 ORDER BY zaman DESC, id DESC LIMIT $2`,
    [cihazAdi, adet],
  );
  return r.reverse();
}

export async function programSurumleriYaz(db: Db, cihazAdi: string, dosyalar: readonly Lsv2ProgramDosyasi[], zaman: Date): Promise<void> {
  if (dosyalar.length === 0) return;
  await db.sorgu(
    `INSERT INTO tezgah_program_surumu (cihaz_adi, ad, boyut, tarih, ilk_goruldu)
     SELECT $1, * , $5 FROM unnest($2::text[], $3::bigint[], $4::timestamptz[])
     ON CONFLICT DO NOTHING`,
    [cihazAdi, dosyalar.map((d) => d.ad), dosyalar.map((d) => d.boyut), dosyalar.map((d) => d.tarih), zaman],
  );
}

export async function eskiProgramSurumleriniSil(db: Db, sinir: Date): Promise<void> {
  // Yalnız yerine yenisi gelmiş eski sürüm silinir; bir dosyanın en yeni sürümü kalır.
  await db.sorgu(
    `DELETE FROM tezgah_program_surumu a WHERE a.ilk_goruldu < $1
       AND EXISTS (SELECT 1 FROM tezgah_program_surumu b WHERE b.cihaz_adi = a.cihaz_adi AND b.ad = a.ad AND b.ilk_goruldu > a.ilk_goruldu AND b.ilk_goruldu < $1)`,
    [sinir],
  );
}

export interface ProgramSurumuSatiri { cihazAdi: string; ad: string; boyut: number; tarih: string | null; ilkGoruldu: string }
export function programSurumleri(db: Db, cihazlar: readonly string[]): Promise<ProgramSurumuSatiri[]> {
  return db.sorgu<ProgramSurumuSatiri>(
    `SELECT cihaz_adi AS "cihazAdi", ad, boyut::float8 AS boyut, ${zamanMetni('tarih')} AS tarih, ${zamanMetni('ilk_goruldu')} AS "ilkGoruldu"
       FROM tezgah_program_surumu WHERE cihaz_adi = ANY($1::text[]) ORDER BY cihaz_adi, ad, ilk_goruldu, id`,
    [[...cihazlar]],
  );
}

export interface DurumOrnegiSatiri { cihazAdi: string; zaman: string; durum: TezgahDurumu }
// Penceredeki durum örnekleri ve her cihazın pencereden önceki son örneği (pencere başındaki hâl).
// Aynı andaki iki örnekte sonra yazılan geçerlidir (okuma boşluğunun yeniden yazdığı hâl, aynı turda değişen hâlden öncedir).
export function durumOrnekleri(db: Db, cihazlar: readonly string[], baslangic: Date, bitis: Date): Promise<DurumOrnegiSatiri[]> {
  return db.sorgu<DurumOrnegiSatiri>(
    `SELECT "cihazAdi", ${zamanMetni('zaman')} AS zaman, durum FROM (
       SELECT * FROM (
         SELECT DISTINCT ON (cihaz_adi) cihaz_adi AS "cihazAdi", zaman, durum, id
           FROM tezgah_ornek WHERE cihaz_adi = ANY($1::text[]) AND zaman < $2 ORDER BY cihaz_adi, zaman DESC, id DESC) once
       UNION ALL
       SELECT cihaz_adi, zaman, durum, id FROM tezgah_ornek WHERE cihaz_adi = ANY($1::text[]) AND zaman >= $2 AND zaman < $3) t
     ORDER BY "cihazAdi", t.zaman, id`,
    [[...cihazlar], baslangic, bitis],
  );
}

// 4400 Risk k1: durum örneği yalnız hâl değişince yazılır; okuma kesilince (servis ya da sunucu durdu) son hâl aralığı kapatırdı.
// Okuma yeniden gelince son okumadan eşik sonra 'bağlantı yok', okuma anında son hâl yeniden yazılır; turun değişen hâli bundan sonra
// yazılır (durumOrnekleri aynı anda sonrakini alır). Hâli zaten bağlantı yok olan tezgâhta yazılacak bir şey yoktur.
export async function okumaBosluguYaz(db: Db, zaman: Date, esikMs: number, secim: { yalniz: string } | { haric: readonly string[] }): Promise<void> {
  const [kosul, deger] = 'yalniz' in secim
    ? ['cihaz_adi = $3', secim.yalniz] as const
    : ['NOT (lower(cihaz_adi) = ANY($3::text[]))', secim.haric.map((a) => a.toLowerCase())] as const;
  await db.sorgu(
    `WITH eski AS (
       SELECT cihaz_adi, okundu, durum, sayac FROM tezgah_okuma
        WHERE okundu < $1::timestamptz - make_interval(secs => $2::float8 / 1000) AND durum <> 'baglanti-yok' AND ${kosul})
     INSERT INTO tezgah_ornek (cihaz_adi, zaman, durum, sayac)
     SELECT cihaz_adi, okundu + make_interval(secs => $2::float8 / 1000), 'baglanti-yok', NULL FROM eski
     UNION ALL
     SELECT cihaz_adi, $1::timestamptz, durum, sayac FROM eski`,
    [zaman, esikMs, deger],
  );
}

export function sonOkumaAnlari(db: Db, cihazlar: readonly string[]): Promise<{ cihazAdi: string; okundu: string; durum: TezgahDurumu }[]> {
  return db.sorgu(`SELECT cihaz_adi AS "cihazAdi", ${zamanMetni('okundu')} AS okundu, durum FROM tezgah_okuma WHERE cihaz_adi = ANY($1::text[])`, [[...cihazlar]]);
}

// Seçili öğelerin sayı değerleri penceresinde (değer geçmişi 24 saattir), zaman sırasıyla.
export function sayiDegerleri(db: Db, cihazAdi: string, kimlikler: readonly string[], baslangic: Date, bitis: Date): Promise<{ zaman: string; deger: number }[]> {
  return db.sorgu(
    `SELECT ${zamanMetni('zaman')} AS zaman, deger::float8 AS deger FROM tezgah_deger_gecmisi
      WHERE cihaz_adi = $1 AND data_item_id = ANY($2::text[]) AND zaman >= $3 AND zaman < $4 AND kosul IS NULL AND deger ~ '${SAYI_KALIBI}'
      ORDER BY zaman, sira`,
    [cihazAdi, [...kimlikler], baslangic, bitis],
  );
}

/* ---------------- Doğrudan kip (4289 D3) ---------------- */
export interface ImlecSatiri {
  makineId: number; isEmriId: number | null; imlec: string; bekleme: string | null; hata: string | null; deneme: number; sonrakiDeneme: string | null;
}
const IMLEC_SUTUNLARI = `makine_id AS "makineId", is_emri_id AS "isEmriId", ${zamanMetni('imlec')} AS imlec, bekleme, hata, deneme,
  ${zamanMetni('sonraki_deneme')} AS "sonrakiDeneme"`;

export async function imlecVarMi(db: Db): Promise<boolean> {
  return (await db.tek('SELECT 1 AS var FROM tezgah_sayim_imleci LIMIT 1')) !== null;
}
// Kip Doğrudan'dan çıkınca: bekleyen eski fark kendiliğinden yazılmasın (Risk d8, s2).
export async function imlecleriBosalt(db: Db): Promise<void> {
  await db.sorgu('DELETE FROM tezgah_sayim_imleci');
}
// Geçiş anı işareti: satırı olmayan makinede imleç şimdidir; o ana kadar birikmiş fark yazılmaz.
export async function imlecIsaretle(db: Db, makineIdleri: readonly number[], zaman: Date): Promise<void> {
  if (makineIdleri.length === 0) return;
  await db.sorgu(
    `INSERT INTO tezgah_sayim_imleci (makine_id, imlec, degisti) SELECT unnest($1::int[]), $2, $2 ON CONFLICT (makine_id) DO NOTHING`,
    [[...makineIdleri], zaman],
  );
}
export function imlecler(db: Db, makineIdleri: readonly number[]): Promise<ImlecSatiri[]> {
  return db.sorgu<ImlecSatiri>(`SELECT ${IMLEC_SUTUNLARI} FROM tezgah_sayim_imleci WHERE makine_id = ANY($1::int[])`, [[...makineIdleri]]);
}
// Tur ve onay aynı makine kilidinin altında okur; satır kilidi "Yeniden dene" ile yarışı da kapatır.
export function imlecKilitle(db: Db, makineId: number): Promise<ImlecSatiri | null> {
  return db.tek<ImlecSatiri>(`SELECT ${IMLEC_SUTUNLARI} FROM tezgah_sayim_imleci WHERE makine_id = $1 FOR UPDATE`, [makineId]);
}
export async function imlecIlerlet(db: Db, makineId: number, isEmriId: number, imlec: Date, zaman: Date): Promise<void> {
  await db.sorgu(
    `UPDATE tezgah_sayim_imleci SET is_emri_id = $2, imlec = $3, bekleme = NULL, hata = NULL, deneme = 0, sonraki_deneme = NULL, degisti = $4
      WHERE makine_id = $1`,
    [makineId, isEmriId, imlec, zaman],
  );
}
export async function imlecBeklet(
  db: Db, makineId: number, b: { bekleme: string | null; hata?: string | null; deneme?: number; sonrakiDeneme?: Date | null }, zaman: Date,
): Promise<void> {
  await db.sorgu(
    `UPDATE tezgah_sayim_imleci SET bekleme = $2, hata = $3, deneme = $4, sonraki_deneme = $5, degisti = $6 WHERE makine_id = $1`,
    [makineId, b.bekleme, b.hata ?? null, b.deneme ?? 0, b.sonrakiDeneme ?? null, zaman],
  );
}
// "Yeniden dene": bekleme süresi sıfırlanır; neden kalır, sonraki turda yeniden değerlendirilir.
export async function imlecYenidenDene(db: Db, makineId: number, zaman: Date): Promise<boolean> {
  return (await db.tek(
    'UPDATE tezgah_sayim_imleci SET sonraki_deneme = NULL, degisti = $2 WHERE makine_id = $1 AND bekleme IS NOT NULL RETURNING 1 AS var', [makineId, zaman],
  )) !== null;
}
export async function sayimYazimiEkle(db: Db, y: {
  makineId: number; cihazAdi: string; isEmriId: number; uretimEmriId: number; kisiId: number; kaynak: 'dogrudan' | 'onay';
  bas: Date; bit: Date; sayac: number | null; tezgahAdedi: number; terminalAdedi: number; adet: number; olusma: Date;
}): Promise<void> {
  await db.sorgu(
    `INSERT INTO tezgah_sayim_yazimi (makine_id, cihaz_adi, is_emri_id, uretim_emri_id, kisi_id, kaynak, bas, bit, sayac, tezgah_adedi, terminal_adedi, adet, olusma)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
    [y.makineId, y.cihazAdi, y.isEmriId, y.uretimEmriId, y.kisiId, y.kaynak, y.bas, y.bit, y.sayac, y.tezgahAdedi, y.terminalAdedi, y.adet, y.olusma],
  );
}

/* ---------------- OEE geçişi (4400) ---------------- */
export interface OeeGecisiSatiri { makineId: number; baslangic: string; bitis: string | null; acanKisiId: number }
const GECIS_SUTUNLARI = `makine_id AS "makineId", ${zamanMetni('baslangic')} AS baslangic, ${zamanMetni('bitis')} AS bitis, acan_kisi_id AS "acanKisiId"`;

// Pencereye değen geçiş aralıkları (açık olan bitişsizdir).
export function oeeGecisleri(db: Db, makineIdleri: readonly number[], baslangic: Date, bitis: Date): Promise<OeeGecisiSatiri[]> {
  return db.sorgu<OeeGecisiSatiri>(
    `SELECT ${GECIS_SUTUNLARI} FROM tezgah_oee_gecisi
      WHERE makine_id = ANY($1::int[]) AND baslangic < $3 AND (bitis IS NULL OR bitis > $2) ORDER BY makine_id, baslangic, id`,
    [[...makineIdleri], baslangic, bitis],
  );
}

export function acikOeeGecisleri(db: Db): Promise<OeeGecisiSatiri[]> {
  return db.sorgu<OeeGecisiSatiri>(`SELECT ${GECIS_SUTUNLARI} FROM tezgah_oee_gecisi WHERE bitis IS NULL ORDER BY makine_id`);
}

// Makine başına tek açık geçiş kısmi tekil dizinle korunur; yarışta ikinci yazma eklenmez (false döner).
export async function oeeGecisiAc(db: Db, makineId: number, zaman: Date, kisiId: number): Promise<boolean> {
  const r = await db.tek<{ id: number }>(
    `INSERT INTO tezgah_oee_gecisi (makine_id, baslangic, acan_kisi_id) VALUES ($1, $2, $3)
     ON CONFLICT (makine_id) WHERE bitis IS NULL DO NOTHING RETURNING id`,
    [makineId, zaman, kisiId],
  );
  return r !== null;
}

// Kapatma aralığı bitirir, silmez: geçmiş pencerelerin OEE'si değişmez.
export async function oeeGecisiKapat(db: Db, makineId: number, zaman: Date, kisiId: number): Promise<boolean> {
  const r = await db.tek<{ id: number }>(
    'UPDATE tezgah_oee_gecisi SET bitis = GREATEST($2, baslangic), kapatan_kisi_id = $3 WHERE makine_id = $1 AND bitis IS NULL RETURNING id',
    [makineId, zaman, kisiId],
  );
  return r !== null;
}

export function makineCihazlari(db: Db, makineIdleri: readonly number[]): Promise<{ makineId: number; cihazAdi: string }[]> {
  return db.sorgu(
    'SELECT makine_id AS "makineId", cihaz_adi AS "cihazAdi" FROM tezgah_makine_esleme WHERE makine_id = ANY($1::int[])',
    [[...makineIdleri]],
  );
}

import type { Db } from '#cekirdek/db.ts';
import { zamanMetni } from '#cekirdek/zaman.ts';
import { KULLANILABILIR_SQL, SERBEST_BAKIYE_SQL } from '../ortak/sorgular.ts';

// ---- Takımhane (kart 3613): kişi konumu, takımın konuma göre dağılımı, iade durumu ----------------------------------------------
// Kişi konumu kişiden kendiliğinden açılır (zimmet); kişi başına tek, eşzamanlı ikinci açılış satır döndürmez, çağıran okur.
export const kisiKonumuAc = async (db: Db, k: { depoId: number; kod: string; ad: string; kisiId: number }): Promise<number | null> =>
  (await db.tek<{ id: number }>(
    `INSERT INTO stok_konum (depo_id, kod, tur, ad, kisi_id) VALUES ($1, $2, 'kisi', $3, $4)
     ON CONFLICT ON CONSTRAINT stok_konum_kisi_tek DO NOTHING RETURNING id`, [k.depoId, k.kod, k.ad, k.kisiId]))?.id ?? null;
export const kisiKonumu = async (db: Db, kisiId: number): Promise<number | null> =>
  (await db.tek<{ id: number }>('SELECT id FROM stok_konum WHERE kisi_id = $1', [kisiId]))?.id ?? null;
export const konumKisisi = async (db: Db, konumId: number): Promise<number | null> =>
  (await db.tek<{ kisiId: number | null }>('SELECT kisi_id AS "kisiId" FROM stok_konum WHERE id = $1', [konumId]))?.kisiId ?? null;

export interface KonumTurToplami { malzemeId: number; tur: string; miktar: string }
// Takımın hangi türde konumda kaç adet durduğu (bütün kalite durumları; eksi bakiye sayılmaz).
export const malzemeKonumTurToplamlari = (db: Db, malzemeIdler: readonly number[]): Promise<KonumTurToplami[]> =>
  malzemeIdler.length === 0 ? Promise.resolve([]) : db.sorgu(
    `SELECT b.malzeme_id AS "malzemeId", k.tur, sum(b.miktar)::text AS miktar
       FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id
      WHERE b.malzeme_id = ANY($1::int[]) AND b.miktar > 0 GROUP BY b.malzeme_id, k.tur`, [[...malzemeIdler]]);

// Raftan alınıp kullanılabilecek adet: karar bekleyen, red ve statülü bakiye sayılmaz (4409).
export const kullanilabilirRafAdetleri = (db: Db, malzemeIdler: readonly number[]): Promise<{ malzemeId: number; miktar: string }[]> =>
  malzemeIdler.length === 0 ? Promise.resolve([]) : db.sorgu(
    `SELECT b.malzeme_id AS "malzemeId", sum(b.miktar)::text AS miktar
       FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id
      WHERE b.malzeme_id = ANY($1::int[]) AND k.tur = 'raf_gozu' AND b.miktar > 0 AND ${SERBEST_BAKIYE_SQL('b', 'k')} GROUP BY b.malzeme_id`, [[...malzemeIdler]]);

// Atölyede iş görebilecek adet: raf, tezgâh ve kişide duran serbest bakiye (gönderilip alınmamış adet kaynağında sayılır).
export const saglamTakimAdetleri = (db: Db, malzemeIdler: readonly number[]): Promise<{ malzemeId: number; miktar: string }[]> =>
  malzemeIdler.length === 0 ? Promise.resolve([]) : db.sorgu(
    `SELECT b.malzeme_id AS "malzemeId", sum(b.miktar)::text AS miktar FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id
      WHERE b.malzeme_id = ANY($1::int[]) AND k.tur IN ('raf_gozu', 'istasyon', 'kisi') AND b.miktar > 0 AND ${SERBEST_BAKIYE_SQL('b', 'k')} GROUP BY b.malzeme_id`, [[...malzemeIdler]]);

// Emir için toplanabilecek raf adedi, göz göz (en doludan). Takım çıkışı yalnız statüsüz serbest kaliteden yapılır; ondan, o
// gözden verilip henüz alınmamış adet düşülür (alan almadan bakiye rafta kalır; ikinci emre hazır sayılmasın).
export const toplanabilirGozler = (db: Db, malzemeIdler: readonly number[]): Promise<{ malzemeId: number; konumId: number; kod: string; miktar: string }[]> =>
  malzemeIdler.length === 0 ? Promise.resolve([]) : db.sorgu(
    `WITH raf AS (
       SELECT b.malzeme_id, b.konum_id, sum(b.miktar) AS miktar FROM stok_bakiye b
        WHERE b.malzeme_id = ANY($1::int[]) AND b.miktar > 0 AND b.statu_id IS NULL AND b.kalite_durumu = 'serbest' GROUP BY b.malzeme_id, b.konum_id),
     yolda AS (
       SELECT t.malzeme_id, t.kaynak_konum_id AS konum_id, sum(t.miktar) AS miktar FROM stok_teslim t
        WHERE t.malzeme_id = ANY($1::int[]) AND t.durum = 'yolda' AND t.statu_id IS NULL AND t.kalite_durumu = 'serbest'
        GROUP BY t.malzeme_id, t.kaynak_konum_id)
     SELECT raf.malzeme_id AS "malzemeId", k.id AS "konumId", k.kod, (raf.miktar - coalesce(yolda.miktar, 0))::text AS miktar
       FROM raf JOIN stok_konum k ON k.id = raf.konum_id AND k.tur = 'raf_gozu' AND k.aktif
       LEFT JOIN yolda ON yolda.malzeme_id = raf.malzeme_id AND yolda.konum_id = raf.konum_id
      WHERE raf.miktar > coalesce(yolda.miktar, 0) ORDER BY raf.malzeme_id, raf.miktar - coalesce(yolda.miktar, 0) DESC, k.kod`, [[...malzemeIdler]]);

// İstasyonlarda duran kullanılabilir takım adedi.
export const istasyonTakimlari = (db: Db, malzemeIdler: readonly number[]): Promise<{ malzemeId: number; istasyonId: number; miktar: string }[]> =>
  malzemeIdler.length === 0 ? Promise.resolve([]) : db.sorgu(
    `SELECT b.malzeme_id AS "malzemeId", k.istasyon_id AS "istasyonId", sum(b.miktar)::text AS miktar FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id
      WHERE b.malzeme_id = ANY($1::int[]) AND k.tur = 'istasyon' AND k.istasyon_id IS NOT NULL AND b.miktar > 0 AND ${SERBEST_BAKIYE_SQL('b', 'k')}
      GROUP BY b.malzeme_id, k.istasyon_id`, [[...malzemeIdler]]);
// Verilip henüz alınmamış takım: alınana kadar bakiye kaynakta durur, bu yüzden kaynağın adedinden düşülür. Serbest olmayan
// (statülü, karar bekleyen, reddedilen) teslim ayrı satırdır: kaynağın kullanılabilir adedinden düşülmez.
export interface YoldakiTakim {
  malzemeId: number; kaynakKonumId: number; kaynakIstasyonId: number | null; hedefTur: string; hedefAd: string | null; hedefIstasyonId: number | null; hedefKisiId: number | null;
  emirId: number | null; serbest: boolean; miktar: string;
}
export const yoldakiTakimlar = (db: Db, malzemeIdler: readonly number[]): Promise<YoldakiTakim[]> =>
  malzemeIdler.length === 0 ? Promise.resolve([]) : db.sorgu(
    `SELECT t.malzeme_id AS "malzemeId", kk.id AS "kaynakKonumId", kk.istasyon_id AS "kaynakIstasyonId", hk.tur AS "hedefTur", hk.ad AS "hedefAd",
            hk.istasyon_id AS "hedefIstasyonId", hk.kisi_id AS "hedefKisiId", t.uretim_emri_id AS "emirId",
            ${SERBEST_BAKIYE_SQL('t', 'kk')} AS serbest, sum(t.miktar)::text AS miktar
       FROM stok_teslim t JOIN stok_konum hk ON hk.id = t.hedef_konum_id JOIN stok_konum kk ON kk.id = t.kaynak_konum_id
      WHERE t.malzeme_id = ANY($1::int[]) AND t.durum = 'yolda' AND (hk.tur IN ('kisi', 'istasyon') OR kk.tur IN ('kisi', 'istasyon'))
      GROUP BY t.malzeme_id, kk.id, kk.istasyon_id, hk.id, hk.tur, hk.ad, hk.istasyon_id, hk.kisi_id, t.uretim_emri_id, serbest
      ORDER BY t.malzeme_id, hk.id, serbest`, [[...malzemeIdler]]);

export interface AlandakiTakim { malzemeId: number; konumId: number; konumTur: string; konumAd: string | null; kisiId: number | null; istasyonId: number | null; miktar: string; gelis: string | null }
// Kişide ve istasyonda duran takım bakiyesi (teslimdekiler).
export const alandakiTakimlar = (db: Db, malzemeIdler: readonly number[]): Promise<AlandakiTakim[]> =>
  malzemeIdler.length === 0 ? Promise.resolve([]) : db.sorgu(
    `SELECT b.malzeme_id AS "malzemeId", k.id AS "konumId", k.tur AS "konumTur", k.ad AS "konumAd", k.kisi_id AS "kisiId", k.istasyon_id AS "istasyonId",
            sum(b.miktar)::text AS miktar, ${zamanMetni('max(b.konuma_gelis)')} AS gelis
       FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id
      WHERE b.malzeme_id = ANY($1::int[]) AND k.tur IN ('kisi', 'istasyon') AND b.miktar > 0
      GROUP BY b.malzeme_id, k.id, k.tur, k.ad, k.kisi_id, k.istasyon_id ORDER BY max(b.konuma_gelis) DESC`, [[...malzemeIdler]]);

// Takımın raftaki yeri: en çok kullanılabilir adedin durduğu raf gözü; hiç yoksa kartın varsayılan konumu; o da yoksa takımın en son
// raftan çıktığı göz (bütün adet dışarıdayken iade geldiğinde geldiği yere döner).
export const malzemeRafKonumu = async (db: Db, malzemeId: number): Promise<number | null> =>
  (await db.tek<{ id: number }>(
    `SELECT k.id FROM stok_konum k LEFT JOIN stok_bakiye b ON b.konum_id = k.id AND b.malzeme_id = $1 AND b.${KULLANILABILIR_SQL}
      WHERE k.aktif AND k.tur = 'raf_gozu' AND (b.malzeme_id IS NOT NULL OR k.id = (SELECT varsayilan_konum_id FROM stok_malzeme_ayari WHERE malzeme_id = $1))
      ORDER BY coalesce(b.miktar, 0) DESC, k.kod LIMIT 1`, [malzemeId]))?.id
  ?? (await db.tek<{ id: number }>(
    `SELECT k.id FROM stok_teslim t JOIN stok_konum k ON k.id = t.kaynak_konum_id
      WHERE t.malzeme_id = $1 AND k.aktif AND k.tur = 'raf_gozu' ORDER BY t.id DESC LIMIT 1`, [malzemeId]))?.id ?? null;
// Takımhane'nin kendi yeri: pasifse yeniden etkin olur, yoksa açılır; kodu başka türde kullanılmışsa null. Çağıran kilitler: kod tekilliği
// ertelenebilir olduğundan ON CONFLICT kullanılamaz.
export const takimYeriSagla = async (db: Db, k: { depoId: number; tur: string; kod: string; ad: string }): Promise<number | null> => {
  const var0 = await db.tek<{ id: number; aktif: boolean }>("SELECT id, aktif FROM stok_konum WHERE tur = $2 AND (tur <> 'hurda' OR kod = $1)", [k.kod, k.tur]);
  if (var0?.aktif === true) return var0.id;
  if (var0 !== null) return (await db.tek<{ id: number }>('UPDATE stok_konum SET aktif = true, surum = surum + 1 WHERE id = $1 RETURNING id', [var0.id]))!.id;
  return (await db.tek<{ id: number }>(
    'INSERT INTO stok_konum (depo_id, kod, tur, ad) SELECT $1, $2, $3, $4 WHERE NOT EXISTS (SELECT 1 FROM stok_konum WHERE kod = $2) RETURNING id', [k.depoId, k.kod, k.tur, k.ad]))?.id ?? null;
};
// Takımın bileme, ara alan ve hurda konumlarında duran adedi; gönderilip alınmamış adet düşülmüş.
export const takimYerleri = (db: Db, malzemeIdler: readonly number[], turler: readonly string[]): Promise<{ malzemeId: number; konumId: number; tur: string; miktar: string }[]> =>
  malzemeIdler.length === 0 ? Promise.resolve([]) : db.sorgu(
    `SELECT b.malzeme_id AS "malzemeId", k.id AS "konumId", k.tur, (sum(b.miktar) - coalesce((SELECT sum(t.miktar) FROM stok_teslim t
              WHERE t.durum = 'yolda' AND t.kaynak_konum_id = k.id AND t.malzeme_id = b.malzeme_id AND t.statu_id IS NULL AND t.kalite_durumu = 'serbest'), 0))::text AS miktar
       FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id
      WHERE b.malzeme_id = ANY($1::int[]) AND k.tur = ANY($2::text[]) AND k.aktif AND b.miktar > 0 AND b.statu_id IS NULL AND b.kalite_durumu = 'serbest'
      GROUP BY b.malzeme_id, k.id, k.tur ORDER BY b.malzeme_id, k.kod`, [[...malzemeIdler], [...turler]]);
const TAKIMHANE_TESLIMI = "t.kaynak_kimligi ~ '^kisi:[0-9]+:tkm:(iade|tasi):' AND t.durum = 'teslim'";
// Takımhane'nin hurdaya gönderip geri almadığı adet, hurda konumu başına. Hareketi geri alınan teslim iptaldir, sayılmaz.
export const takimHurdaGidenleri = (db: Db, malzemeIdler: readonly number[]): Promise<{ malzemeId: number; konumId: number; miktar: string }[]> =>
  malzemeIdler.length === 0 ? Promise.resolve([]) : db.sorgu(
    `SELECT u.malzeme_id AS "malzemeId", u.konum_id AS "konumId", sum(u.miktar)::text AS miktar
       FROM (SELECT t.malzeme_id, t.hedef_konum_id AS konum_id, t.miktar FROM stok_teslim t WHERE t.malzeme_id = ANY($1::int[]) AND ${TAKIMHANE_TESLIMI}
             UNION ALL
             SELECT t.malzeme_id, t.kaynak_konum_id, -t.miktar FROM stok_teslim t WHERE t.malzeme_id = ANY($1::int[]) AND ${TAKIMHANE_TESLIMI}) u
       JOIN stok_konum k ON k.id = u.konum_id AND k.tur = 'hurda'
      GROUP BY u.malzeme_id, u.konum_id`, [[...malzemeIdler]]);
export const ilkAktifKonum = async (db: Db, tur: string): Promise<number | null> =>
  (await db.tek<{ id: number }>('SELECT id FROM stok_konum WHERE aktif AND tur = $1 ORDER BY kod, id LIMIT 1', [tur]))?.id ?? null;
// CNC takım değişiminde önce düşülecek: o istasyonun konumundaki serbest bakiye.
export const istasyonBakiyeleri = (db: Db, malzemeId: number, istasyonId: number): Promise<{ konumId: number; partiId: number | null; miktar: string }[]> =>
  db.sorgu(
    `SELECT b.konum_id AS "konumId", b.parti_id AS "partiId", b.miktar::text AS miktar
       FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id
      WHERE b.malzeme_id = $1 AND k.tur = 'istasyon' AND k.istasyon_id = $2 AND b.miktar > 0 AND b.${KULLANILABILIR_SQL}
      ORDER BY b.ilk_giris, b.id`, [malzemeId, istasyonId]);
export const malzemeBakiyeleriniKilitle = (db: Db, malzemeId: number): Promise<unknown[]> =>
  db.sorgu('SELECT id FROM stok_bakiye WHERE malzeme_id = $1 AND statu_id IS NULL ORDER BY id FOR UPDATE', [malzemeId]);
export const teslimIadeDurumuYaz = (db: Db, teslimIdler: readonly number[], g: { durum: string; neden: string | null; sonuc: string | null }): Promise<unknown[]> =>
  db.sorgu('UPDATE stok_teslim SET iade_durumu = $2, iade_nedeni = $3, iade_sonucu = $4 WHERE id = ANY($1::int[]) RETURNING id', [[...teslimIdler], g.durum, g.neden, g.sonuc]);
// Bir komutun yazdığı teslimler: lotlara bölünen komutun parçaları :1, :2 ekini taşır.
export const komutunTeslimleri = async (db: Db, kaynakKimligi: string): Promise<number[]> =>
  (await db.sorgu<{ id: number }>('SELECT id FROM stok_teslim WHERE kaynak_kimligi = ANY($1::text[]) ORDER BY id',
    [[kaynakKimligi, ...Array.from({ length: 50 }, (_, i) => `${kaynakKimligi}:${String(i + 1)}`)]])).map((r) => r.id);
export interface IadeBilgisi { hareketId: number; durum: 'saglam' | 'asinmis' | 'kirik'; neden: string | null; sonuc: 'bileme' | 'hurda' | null }
export const hareketIadeleri = (db: Db, hareketIdler: readonly number[]): Promise<IadeBilgisi[]> =>
  hareketIdler.length === 0 ? Promise.resolve([]) : db.sorgu(
    `SELECT hareket_id AS "hareketId", iade_durumu AS durum, iade_nedeni AS neden, iade_sonucu AS sonuc FROM stok_teslim
      WHERE hareket_id = ANY($1::bigint[]) AND iade_durumu IS NOT NULL`, [[...hareketIdler]]);
// Takım kartının sipariş noktası ve en çok girişin yapıldığı rafın kodu (liste satırı).
export const takimEsikleri = (db: Db, malzemeIdler: readonly number[]): Promise<{ malzemeId: number; kritikSeviye: string | null; rafKodu: string | null }[]> =>
  malzemeIdler.length === 0 ? Promise.resolve([]) : db.sorgu(
    `SELECT m.id AS "malzemeId", a.kritik_seviye::text AS "kritikSeviye",
            (SELECT k.kod FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id
              WHERE b.malzeme_id = m.id AND k.tur = 'raf_gozu' AND b.miktar > 0 ORDER BY b.miktar DESC, k.kod LIMIT 1) AS "rafKodu"
       FROM unnest($1::int[]) AS m (id) LEFT JOIN stok_malzeme_ayari a ON a.malzeme_id = m.id`, [[...malzemeIdler]]);

// Aparat (kart 3651): emir ve konum başına tezgâha ya da kişiye çıkmış, henüz dönmemiş adet. Çıkış teslim kaydıdır (alan aldığında bakiye
// taşınır); aynı emirden kişi ya da tezgâhtan dönen iade düşer. `yolda`: alan henüz almadığı çıkış (bakiye hâlâ rafta).
export interface EmirAparatCikisi { emirId: number | null; malzemeId: number; konumId: number; konumTur: string; konumAd: string | null; disarida: string; yolda: string; sonCikis: string | null }
export const emirAparatCikislari = (db: Db, malzemeIdler: readonly number[]): Promise<EmirAparatCikisi[]> =>
  malzemeIdler.length === 0 ? Promise.resolve([]) : db.sorgu(
    `WITH hareket AS (
       SELECT t.uretim_emri_id AS emir, t.malzeme_id AS malzeme, hk.id AS konum, hk.tur AS tur, hk.ad AS ad,
              CASE WHEN t.durum = 'teslim' THEN t.alinan ELSE 0 END AS giden, CASE WHEN t.durum = 'yolda' THEN t.miktar ELSE 0 END AS yolda, t.gonderim AS gonderim
         FROM stok_teslim t JOIN stok_konum hk ON hk.id = t.hedef_konum_id
        WHERE t.malzeme_id = ANY($1::int[]) AND hk.tur IN ('kisi', 'istasyon') AND t.durum IN ('teslim', 'yolda')
       UNION ALL
       SELECT t.uretim_emri_id, t.malzeme_id, kk.id, kk.tur, kk.ad, -t.alinan, 0, NULL::timestamptz
         FROM stok_teslim t JOIN stok_konum kk ON kk.id = t.kaynak_konum_id
        WHERE t.malzeme_id = ANY($1::int[]) AND kk.tur IN ('kisi', 'istasyon') AND t.durum = 'teslim')
     SELECT emir AS "emirId", malzeme AS "malzemeId", konum AS "konumId", tur AS "konumTur", max(ad) AS "konumAd",
            sum(giden)::text AS disarida, sum(yolda)::text AS yolda,
            ${zamanMetni('max(gonderim)')} AS "sonCikis"
       FROM hareket GROUP BY emir, malzeme, konum, tur HAVING sum(giden) <> 0 OR sum(yolda) <> 0`, [[...malzemeIdler]]);

// 4090 Yerleşim: kişiye ya da tezgâha giren (+) ve oradan dönen (-) kapanmış teslimler, alındıkları sırayla; hangi emirden çıktığı
// (iade emirsizse null). Takımhane bu sırayı yeniden oynatıp konumda duran adedin hangi emirlerden kaldığını çıkarır.
export interface AlanTeslimOlayi { malzemeId: number; konumId: number; emirId: number | null; adet: string }
export const alanTeslimOlaylari = (db: Db, malzemeIdler: readonly number[]): Promise<AlanTeslimOlayi[]> =>
  malzemeIdler.length === 0 ? Promise.resolve([]) : db.sorgu(
    `SELECT o.malzeme AS "malzemeId", o.konum AS "konumId", o.emir AS "emirId", o.adet::text AS adet
       FROM (SELECT t.id, t.malzeme_id AS malzeme, t.hedef_konum_id AS konum, t.uretim_emri_id AS emir, t.alinan AS adet, coalesce(t.kapanis, t.gonderim) AS an
               FROM stok_teslim t JOIN stok_konum k ON k.id = t.hedef_konum_id
              WHERE t.malzeme_id = ANY($1::int[]) AND k.tur IN ('kisi', 'istasyon') AND t.durum = 'teslim'
             UNION ALL
             SELECT t.id, t.malzeme_id, t.kaynak_konum_id, t.uretim_emri_id, -t.alinan, coalesce(t.kapanis, t.gonderim)
               FROM stok_teslim t JOIN stok_konum k ON k.id = t.kaynak_konum_id
              WHERE t.malzeme_id = ANY($1::int[]) AND k.tur IN ('kisi', 'istasyon') AND t.durum = 'teslim') o
      ORDER BY o.an, o.id`, [[...malzemeIdler]]);

// Kişide ya da tezgâhta bakiyesi duran her malzeme: kartı kümeden düşmüş (emir kapanmış, kapasite satırı silinmiş) aparatın iadesi yine alınabilir.
export const konumlardakiMalzemeler = async (db: Db): Promise<number[]> =>
  (await db.sorgu<{ id: number }>(
    `SELECT DISTINCT b.malzeme_id AS id FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id WHERE k.tur IN ('kisi', 'istasyon') AND b.miktar > 0`)).map((r) => r.id);

// ---- 3762: takımın raf gözleri, açılış ve sayım -------------------------------------------------------------------------------------
export interface TakimGozu { malzemeId: number; konumId: number; kod: string; miktar: string; partiSayisi: number }
// Takımın dolu raf gözleri (bütün kalite durumları; eksi ya da sıfır bakiye gözü dolu saymaz).
export const takimGozleri = (db: Db, malzemeIdler: readonly number[]): Promise<TakimGozu[]> =>
  malzemeIdler.length === 0 ? Promise.resolve([]) : db.sorgu(
    `SELECT b.malzeme_id AS "malzemeId", k.id AS "konumId", k.kod, sum(b.miktar)::text AS miktar, count(*)::int AS "partiSayisi"
       FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id
      WHERE b.malzeme_id = ANY($1::int[]) AND k.tur = 'raf_gozu' AND b.miktar > 0
      GROUP BY b.malzeme_id, k.id, k.kod ORDER BY b.malzeme_id, sum(b.miktar) DESC, k.kod`, [[...malzemeIdler]]);

export interface RafGozu { konumId: number; kod: string; ad: string | null }
// Seçilebilir raf gözleri: aktif, raf gözü türünde. Aranan metin kodda ya da adda geçer.
export const aktifRafGozleri = (db: Db, metin: string | null, sinir: number): Promise<RafGozu[]> =>
  db.sorgu(
    `SELECT id AS "konumId", kod, ad FROM stok_konum
      WHERE aktif AND tur = 'raf_gozu' AND ($1::text IS NULL OR kod ILIKE '%' || $1 || '%' OR ad ILIKE '%' || $1 || '%')
      ORDER BY kod LIMIT $2`, [metin, sinir]);
export const rafGozleriKodla = (db: Db, kodlar: readonly string[]): Promise<RafGozu[]> =>
  kodlar.length === 0 ? Promise.resolve([]) : db.sorgu(
    `SELECT id AS "konumId", kod, ad FROM stok_konum WHERE aktif AND tur = 'raf_gozu' AND upper(kod) = ANY($1::text[])`, [kodlar.map((k) => k.toUpperCase())]);
export const rafGozuMu = async (db: Db, konumId: number): Promise<RafGozu | null> =>
  db.tek<RafGozu>(`SELECT id AS "konumId", kod, ad FROM stok_konum WHERE id = $1 AND aktif AND tur = 'raf_gozu'`, [konumId]);
// Gözdeki bakiye satırları (lot başına); sayım bu satırlar üzerinden yapılır.
export const takimGozPartileri = (db: Db, malzemeId: number, konumId: number): Promise<{ partiId: number | null; miktar: string }[]> =>
  db.sorgu('SELECT parti_id AS "partiId", sum(miktar)::text AS miktar FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2 AND miktar <> 0 GROUP BY parti_id', [malzemeId, konumId]);

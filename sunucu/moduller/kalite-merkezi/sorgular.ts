import type { IadeKararSatiri } from './iade-karari-kurallar.ts';
import type { Db } from '#cekirdek/db.ts';
import { islemKilidiAl } from '#cekirdek/kilit.ts';
import { zamanMetni } from '#cekirdek/zaman.ts';
import type { KontrolPlaniIcerigi, NcrAramaSatiri } from './kurallar.ts';
import type { KmProsesSatiri } from '#paylasilan/sozlesme/kalite-merkezi-studyo.ts';
import type { HataliKokNedeni } from '#paylasilan/sozlesme/kalite-merkezi.ts';
import { MALZEME_KARTI_IZ_YOLU, malzemeKartiIzParametreleri, type MalzemeKartiAnahtari, type MalzemeKartiIzi } from '#paylasilan/malzeme-karti-izi.ts';
import { DUSENDEN_SONRA, SAYILAN } from './olcum-cevabi/sorgular.ts';

export interface DegisiklikSatiri {
  koleksiyon: string;
  kimlik: string;
  govde: Record<string, unknown> | null;
  surum: number;
  degisti: string;
}
export interface IzliDegisiklikSatiri extends DegisiklikSatiri {
  yazanId: number;
  // Kaydın geçmişteki ilk hâli; açıldığından beri değişmemiş kayıtta null.
  ilkYazanId: number | null;
  ilkYazildi: string | null;
}

// Yazanlar sırayla yazar: sürüm sırası işlenme sırasıyla aynı kalır, okuyan bir sürümü atlayıp sonrakini görmez. Okuma kilitlenmez.
export async function yazmaKilidi(db: Db): Promise<void> {
  await db.sorgu('LOCK TABLE kalite_merkezi_belge IN SHARE ROW EXCLUSIVE MODE');
}

export function degisiklikler(db: Db, sonra: number): Promise<IzliDegisiklikSatiri[]> {
  return db.sorgu(
    `SELECT b.koleksiyon, b.kimlik, b.govde, b.surum, ${zamanMetni('b.degisti')} AS degisti, b.degistiren_id AS "yazanId",
            g.yazan_id AS "ilkYazanId", ${zamanMetni('g.yazildi')} AS "ilkYazildi"
       FROM kalite_merkezi_belge b
       LEFT JOIN LATERAL (SELECT yazan_id, yazildi FROM kalite_merkezi_belge_gecmisi
                           WHERE koleksiyon = b.koleksiyon AND kimlik = b.kimlik ORDER BY surum LIMIT 1) g ON b.govde IS NOT NULL
      WHERE b.surum > $1 AND b.koleksiyon <> 'iz' ORDER BY b.surum`,
    [sonra],
  );
}

// Uygunsuzluğa bağlı, silinmemiş DÖF ya da müşteri onayı (VIR) var mı.
export async function ncrBagliMi(db: Db, kimlik: string): Promise<boolean> {
  const satir = await db.tek<{ var: boolean }>(
    `SELECT EXISTS (SELECT 1 FROM kalite_merkezi_belge WHERE koleksiyon IN ('capa', 'vir') AND govde IS NOT NULL AND govde->>'ncrRef' = $1) AS var`, [kimlik]);
  return satir?.var ?? false;
}

export async function sonSurum(db: Db): Promise<number> {
  const satir = await db.tek<{ surum: number }>('SELECT coalesce(max(surum), 0)::int8 AS surum FROM kalite_merkezi_belge');
  return satir?.surum ?? 0;
}

// Kaydın şimdiki gövdesi; olmayan ya da silinmiş kayıtta null.
export async function kayitGovdesi(db: Db, koleksiyon: string, kimlik: string): Promise<Record<string, unknown> | null> {
  const satir = await db.tek<{ govde: Record<string, unknown> | null }>(
    'SELECT govde FROM kalite_merkezi_belge WHERE koleksiyon = $1 AND kimlik = $2',
    [koleksiyon, kimlik],
  );
  return satir?.govde ?? null;
}

// Dolu kaydın sürümü; olmayan ya da silinmiş kayıtta null.
export const kayitSurumu = async (db: Db, koleksiyon: string, kimlik: string): Promise<number | null> =>
  (await db.tek<{ surum: number }>('SELECT surum FROM kalite_merkezi_belge WHERE koleksiyon = $1 AND kimlik = $2 AND govde IS NOT NULL', [koleksiyon, kimlik]))?.surum ?? null;

export async function doluMu(db: Db, koleksiyon: string, kimlik: string): Promise<boolean> {
  const satir = await db.tek<{ dolu: boolean }>(
    'SELECT govde IS NOT NULL AS dolu FROM kalite_merkezi_belge WHERE koleksiyon = $1 AND kimlik = $2',
    [koleksiyon, kimlik],
  );
  return satir?.dolu ?? false;
}

// Koşulsuz yazma: sürüm aranmaz (deneme kurulumu); kullanıcı yazması beklenen sürümle yazar (yeniYaz, surumluYaz).
export async function yaz(db: Db, koleksiyon: string, kimlik: string, govde: Record<string, unknown>, kisiId: number): Promise<number> {
  const satir = await db.tek<{ surum: number }>(
    `INSERT INTO kalite_merkezi_belge (koleksiyon, kimlik, govde, degistiren_id) VALUES ($1, $2, $3::jsonb, $4)
     ON CONFLICT (koleksiyon, kimlik) DO UPDATE
       SET govde = EXCLUDED.govde, surum = nextval('kalite_merkezi_surum'), degistiren_id = EXCLUDED.degistiren_id, degisti = now()
     RETURNING surum`,
    [koleksiyon, kimlik, JSON.stringify(govde), kisiId],
  );
  if (satir === null) throw new Error(`Kalite Merkezi kaydı yazılamadı: ${koleksiyon}/${kimlik}`);
  return satir.surum;
}

// Kayıt yoksa ya da silinmişse yazar; dolu kayıt varsa satır döndürmez (başkası arada açtı).
export async function yeniYaz(db: Db, koleksiyon: string, kimlik: string, govde: Record<string, unknown>, kisiId: number): Promise<number | null> {
  const satir = await db.tek<{ surum: number }>(
    `INSERT INTO kalite_merkezi_belge (koleksiyon, kimlik, govde, degistiren_id) VALUES ($1, $2, $3::jsonb, $4)
     ON CONFLICT (koleksiyon, kimlik) DO UPDATE
       SET govde = EXCLUDED.govde, surum = nextval('kalite_merkezi_surum'), degistiren_id = EXCLUDED.degistiren_id, degisti = now()
       WHERE kalite_merkezi_belge.govde IS NULL
     RETURNING surum`,
    [koleksiyon, kimlik, JSON.stringify(govde), kisiId],
  );
  return satir?.surum ?? null;
}

// Dolu kaydın sürümü beklenen sürümse yazar; değilse satır döndürmez.
export async function surumluYaz(
  db: Db, koleksiyon: string, kimlik: string, govde: Record<string, unknown>, kisiId: number, beklenen: number,
): Promise<number | null> {
  const satir = await db.tek<{ surum: number }>(
    `UPDATE kalite_merkezi_belge SET govde = $3::jsonb, surum = nextval('kalite_merkezi_surum'), degistiren_id = $4, degisti = now()
      WHERE koleksiyon = $1 AND kimlik = $2 AND govde IS NOT NULL AND surum = $5
      RETURNING surum`,
    [koleksiyon, kimlik, JSON.stringify(govde), kisiId, beklenen],
  );
  return satir?.surum ?? null;
}

export async function satirVarMi(db: Db, koleksiyon: string, kimlik: string): Promise<boolean> {
  const satir = await db.tek<{ var: boolean }>(
    'SELECT EXISTS (SELECT 1 FROM kalite_merkezi_belge WHERE koleksiyon = $1 AND kimlik = $2) AS var',
    [koleksiyon, kimlik],
  );
  return satir?.var ?? false;
}

// Silinen kaydın satırı gövdesiz kalır; olmayan kayıt için satır açılmaz. Yalnız beklenen sürümdeki dolu kayıt silinir.
export async function sil(db: Db, koleksiyon: string, kimlik: string, kisiId: number, beklenen: number): Promise<number | null> {
  const satir = await db.tek<{ surum: number }>(
    `UPDATE kalite_merkezi_belge SET govde = NULL, surum = nextval('kalite_merkezi_surum'), degistiren_id = $3, degisti = now()
      WHERE koleksiyon = $1 AND kimlik = $2 AND govde IS NOT NULL AND surum = $4
      RETURNING surum`,
    [koleksiyon, kimlik, kisiId, beklenen],
  );
  return satir?.surum ?? null;
}

// Örnek veri (kart #906): örnek kayıtların kimliği ORN- önekiyle başlar.
export async function ornekKaydiVarMi(db: Db): Promise<boolean> {
  const satir = await db.tek<{ var: boolean }>(
    "SELECT EXISTS (SELECT 1 FROM kalite_merkezi_belge WHERE kimlik LIKE 'ORN-%' AND govde IS NOT NULL) AS var",
  );
  return satir?.var ?? false;
}

export async function acikKayitSayisi(db: Db, koleksiyon: string, kapaliDurum: string): Promise<number> {
  const satir = await db.tek<{ sayi: number }>(
    "SELECT count(*)::int AS sayi FROM kalite_merkezi_belge WHERE koleksiyon = $1 AND govde IS NOT NULL AND coalesce(govde->>'durum', '') <> $2",
    [koleksiyon, kapaliDurum],
  );
  return satir?.sayi ?? 0;
}

export async function karantinaYaz(db: Db, ncrKimlik: string, stokHareketiId: number, kisiId: number): Promise<void> {
  await db.sorgu('INSERT INTO kalite_merkezi_karantina (ncr_kimlik, stok_hareketi_id, kisi_id) VALUES ($1, $2, $3)', [ncrKimlik, stokHareketiId, kisiId]);
}
// Uygunsuzluğun defterindeki stok hareketleri.
export const karantinaHareketleri = async (db: Db, ncrKimlik: string): Promise<number[]> =>
  (await db.sorgu<{ id: number }>('SELECT stok_hareketi_id AS id FROM kalite_merkezi_karantina WHERE ncr_kimlik = $1', [ncrKimlik])).map((k) => Number(k.id));
// Birden çok uygunsuzluğun defteri tek sorguda.
export const karantinaDefterleri = async (db: Db, ncrKimlikler: readonly string[]): Promise<{ ncrKimlik: string; hareketId: number }[]> => ncrKimlikler.length === 0 ? []
  : (await db.sorgu<{ ncrKimlik: string; hareketId: string | number }>('SELECT ncr_kimlik AS "ncrKimlik", stok_hareketi_id AS "hareketId" FROM kalite_merkezi_karantina WHERE ncr_kimlik = ANY($1::text[])', [[...ncrKimlikler]]))
    .map((k) => ({ ncrKimlik: k.ncrKimlik, hareketId: Number(k.hareketId) }));
export const karantinaDefteri = async (db: Db): Promise<{ ncrKimlik: string; hareketId: number }[]> =>
  (await db.sorgu<{ ncrKimlik: string; hareketId: string | number }>('SELECT ncr_kimlik AS "ncrKimlik", stok_hareketi_id AS "hareketId" FROM kalite_merkezi_karantina ORDER BY stok_hareketi_id'))
    .map((k) => ({ ncrKimlik: k.ncrKimlik, hareketId: Number(k.hareketId) }));
// 5411: değişiklik emri kararlarından türetilmiş uygunsuzluklar (kimlik `ncr-degisiklik-<karar>` ve sıra eki); silinmişte gövde null.
export const degisiklikKayitlari = async (db: Db, kararIdler: readonly number[]): Promise<{ kararId: number; kimlik: string; govde: Record<string, unknown> | null; surum: number }[]> =>
  (await db.sorgu<{ karar: string; kimlik: string; govde: Record<string, unknown> | null; surum: number }>(
    `SELECT substring(kimlik from '^ncr-degisiklik-([0-9]+)(?:-[0-9]+)?$') AS karar, kimlik, govde, surum FROM kalite_merkezi_belge
      WHERE koleksiyon = 'ncr' AND kimlik LIKE 'ncr-degisiklik-%' AND substring(kimlik from '^ncr-degisiklik-([0-9]+)(?:-[0-9]+)?$') = ANY($1::text[])`, [kararIdler.map(String)]))
    .map(({ karar, ...k }) => ({ ...k, kararId: Number(karar) }));
// Verilen stok hareketlerinden karantina defterinde olanlar, yazan uygunsuzluğun bugünkü durumu ve kararıyla; silinmiş uygunsuzlukta gövde null.
export const karantinaSahipleri = (db: Db, stokHareketIdleri: readonly number[]): Promise<{ hareketId: number; ncrKimlik: string; govde: Record<string, unknown> | null }[]> => db.sorgu(
  `SELECT k.stok_hareketi_id AS "hareketId", k.ncr_kimlik AS "ncrKimlik", CASE WHEN b.govde IS NOT NULL THEN jsonb_build_object('durum', b.govde->'durum', 'mrb', b.govde->'mrb') END AS govde
     FROM kalite_merkezi_karantina k LEFT JOIN kalite_merkezi_belge b ON b.koleksiyon = 'ncr' AND b.kimlik = k.ncr_kimlik
    WHERE k.stok_hareketi_id = ANY($1::bigint[])`, [[...stokHareketIdleri]]);

// isEmriId: kararın ait olduğu adım (744 a); iş emirsiz emirde boş.
// olcu yalnız bekleyen parçası olan kararda doludur; dolu satır adımın yeni ölçüm dönemini başlatır (4901).
export async function ilkParcaKarariYaz(db: Db, g: {
  uretimEmriId: number; karar: 'onay' | 'ret'; adet: number; kisiId: number; isEmriId: number | null; gerekce: string | null;
  olcu: { durum: string; eksik: number; sinirDisi: number; sonOlcumId: number | null } | null;
}): Promise<void> {
  await db.sorgu(
    `INSERT INTO kalite_merkezi_ilk_parca_karari (uretim_emri_id, karar, adet, kisi_id, is_emri_id, gerekce, olcu_durumu, eksik_olcu, sinir_disi_olcu, son_olcum_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
    [g.uretimEmriId, g.karar, g.adet, g.kisiId, g.isEmriId, g.gerekce, g.olcu?.durum ?? null, g.olcu?.eksik ?? null, g.olcu?.sinirDisi ?? null, g.olcu?.sonOlcumId ?? null],
  );
}

// 744 a: adım başına son karar; iş emirsiz eski karar hiçbir adıma sayılmaz (756 a).
export function adimIlkParcaSonKararlari(db: Db, isEmriIdler: readonly number[]): Promise<{ isEmriId: number; karar: 'onay' | 'ret'; zaman: string; kisiId: number | null }[]> {
  return db.sorgu(
    `SELECT DISTINCT ON (is_emri_id) is_emri_id AS "isEmriId", karar, to_json(zaman) #>> '{}' AS zaman, kisi_id AS "kisiId"
     FROM kalite_merkezi_ilk_parca_karari WHERE is_emri_id = ANY($1::int[]) ORDER BY is_emri_id, zaman DESC, id DESC`,
    [[...isEmriIdler]],
  );
}

// Emir başına son karar; aynı anda verilen iki kararda sonra yazılan kazanır.
export function ilkParcaSonKararlari(db: Db, uretimEmriIdler: readonly number[]): Promise<{ uretimEmriId: number; karar: 'onay' | 'ret'; zaman: string; kisiId: number | null }[]> {
  return db.sorgu(
    `SELECT DISTINCT ON (uretim_emri_id) uretim_emri_id AS "uretimEmriId", karar, to_json(zaman) #>> '{}' AS zaman, kisi_id AS "kisiId"
     FROM kalite_merkezi_ilk_parca_karari WHERE uretim_emri_id = ANY($1::int[]) ORDER BY uretim_emri_id, zaman DESC, id DESC`,
    [[...uretimEmriIdler]],
  );
}

// 4877: emrin adım başına son karar anı; adımsız eski kararda adım boştur.
export function ilkParcaSonKararZamanlari(db: Db, uretimEmriIdler: readonly number[]): Promise<{ uretimEmriId: number; isEmriId: number | null; zaman: string }[]> {
  return db.sorgu(
    `SELECT uretim_emri_id AS "uretimEmriId", is_emri_id AS "isEmriId", to_json(max(zaman)) #>> '{}' AS zaman
     FROM kalite_merkezi_ilk_parca_karari WHERE uretim_emri_id = ANY($1::int[]) GROUP BY uretim_emri_id, is_emri_id`,
    [[...uretimEmriIdler]],
  );
}

export function kayitGovdeleri(db: Db, koleksiyon: string, kimlikler: readonly string[]): Promise<{ kimlik: string; govde: Record<string, unknown> }[]> {
  return db.sorgu(
    'SELECT kimlik, govde FROM kalite_merkezi_belge WHERE koleksiyon = $1 AND govde IS NOT NULL AND kimlik = ANY($2::text[])',
    [koleksiyon, [...kimlikler]],
  );
}

// Koleksiyonun dolu kayıtları (silinmişlerin gövdesi null'dır, gelmez).
export function koleksiyonKayitlari(db: Db, koleksiyon: string): Promise<{ kimlik: string; govde: Record<string, unknown> }[]> {
  return db.sorgu(
    'SELECT kimlik, govde FROM kalite_merkezi_belge WHERE koleksiyon = $1 AND govde IS NOT NULL ORDER BY kimlik',
    [koleksiyon],
  );
}

export function koleksiyonlarinKayitlari(db: Db, koleksiyonlar: readonly string[]): Promise<{ koleksiyon: string; kimlik: string; govde: Record<string, unknown> }[]> {
  return db.sorgu(
    'SELECT koleksiyon, kimlik, govde FROM kalite_merkezi_belge WHERE koleksiyon = ANY($1::text[]) AND govde IS NOT NULL ORDER BY koleksiyon, kimlik',
    [koleksiyonlar],
  );
}

// Verilen NCR dışındaki açık (silinmemiş, kapanmamış) NCR'lerin lot ve emir anahtarları; ikisi de boş olan alınmaz.
export function acikNcrAnahtarlari(db: Db, haricNcr: string, kapali: string): Promise<{ lotNo: string | null; emirNo: string | null; parcaNo: string | null }[]> {
  return db.sorgu(
    `SELECT nullif(btrim(govde->>'lot'), '') AS "lotNo", nullif(btrim(govde->>'emir'), '') AS "emirNo",
            nullif(btrim(govde->>'parcaNo'), '') AS "parcaNo" FROM kalite_merkezi_belge
      WHERE koleksiyon = 'ncr' AND kimlik <> $1 AND govde IS NOT NULL AND btrim(coalesce(govde->>'durum', '')) <> $2
        AND (nullif(btrim(govde->>'lot'), '') IS NOT NULL OR nullif(btrim(govde->>'emir'), '') IS NOT NULL)`,
    [haricNcr, kapali],
  );
}

// 5488: lotu ya da iş emri yazılı açık uygunsuzluklar, önce açılan önce.
export const acikNcrKayitlari = (db: Db, kapali: string): Promise<{ kimlik: string; govde: Record<string, unknown> }[]> => db.sorgu(
  `SELECT b.kimlik, b.govde FROM kalite_merkezi_belge b
    WHERE b.koleksiyon = 'ncr' AND b.govde IS NOT NULL AND btrim(coalesce(b.govde->>'durum', '')) <> $1
      AND (nullif(btrim(b.govde->>'lot'), '') IS NOT NULL OR nullif(btrim(b.govde->>'emir'), '') IS NOT NULL)
    ORDER BY COALESCE((SELECT min(g.yazildi) FROM kalite_merkezi_belge_gecmisi g WHERE g.koleksiyon = b.koleksiyon AND g.kimlik = b.kimlik), b.degisti), b.kimlik`, [kapali]);

// 5398: uygunsuzlukların kapandığı an, mikrosaniye; açık duran son hâlinin değiştiği andır (arşivleme gibi sonraki yazma onu oynatmaz). Açılırken
// kapalı yazılmış kaydın geçmişi yoktur, dönmez.
export const kapanisAnlari = (db: Db, kimlikler: readonly string[], kapali: string): Promise<{ kimlik: string; an: string }[]> => db.sorgu(
  `SELECT kimlik, (extract(epoch FROM max(degisti)) * 1000000)::bigint::text AS an FROM kalite_merkezi_belge_gecmisi
    WHERE koleksiyon = 'ncr' AND kimlik = ANY($1::text[]) AND govde IS NOT NULL AND btrim(coalesce(govde->>'durum', '')) <> $2 GROUP BY kimlik`, [[...kimlikler], kapali]);
// Verilen lot numaralarına açılıp kapanmış uygunsuzluklar, kapananı sonda.
export const lotlarinKapanmisNcrleri = (db: Db, lotNolari: readonly string[], kapali: string): Promise<{ kimlik: string; lotNo: string; govde: Record<string, unknown> }[]> => db.sorgu(
  `SELECT kimlik, btrim(govde->>'lot') AS "lotNo", govde FROM kalite_merkezi_belge
    WHERE koleksiyon = 'ncr' AND govde IS NOT NULL AND btrim(govde->>'lot') = ANY($1::text[]) AND btrim(coalesce(govde->>'durum', '')) = $2 ORDER BY surum`, [[...lotNolari], kapali]);

export const kapaliNcrler = (db: Db, kapali: string): Promise<{ kimlik: string; govde: Record<string, unknown> }[]> => db.sorgu(
  `SELECT kimlik, jsonb_build_object('mrb', govde->'mrb') AS govde FROM kalite_merkezi_belge WHERE koleksiyon = 'ncr' AND govde IS NOT NULL AND btrim(coalesce(govde->>'durum', '')) = $1`, [kapali]);
// Lot numarası yazılmış, silinmemiş uygunsuzluklar; yeniden eskiye.
export const lotluUygunsuzluklar = (db: Db): Promise<{ kimlik: string; no: string; lot: string; durum: string; mrb: string }[]> => db.sorgu(
  `SELECT kimlik, COALESCE(NULLIF(btrim(govde->>'no'), ''), kimlik) AS no, upper(btrim(govde->>'lot')) AS lot, btrim(COALESCE(govde->>'durum', '')) AS durum, btrim(COALESCE(govde->>'mrb', '')) AS mrb
     FROM kalite_merkezi_belge WHERE koleksiyon = 'ncr' AND govde IS NOT NULL AND btrim(COALESCE(govde->>'lot', '')) <> '' ORDER BY degisti DESC, surum DESC`);
// 5385: verilen lotlardan kırmızı parça saymış, silinmemiş uygunsuzluklar.
export function lotlardanSayanlar(db: Db, partiIdler: readonly number[]): Promise<{ kimlik: string; govde: Record<string, unknown> }[]> {
  return db.sorgu(
    `SELECT kimlik, govde FROM kalite_merkezi_belge
      WHERE koleksiyon = 'ncr' AND jsonb_typeof(govde->'kirmiziSayilan') = 'array'
        AND EXISTS (SELECT 1 FROM jsonb_array_elements(govde->'kirmiziSayilan') x WHERE x->>'partiId' = ANY($1::text[]))
      ORDER BY kimlik`,
    [partiIdler.map(String)],
  );
}

// Verilen uygunsuzlukların ayırdığı parçayı kırmızı saymış, silinmemiş uygunsuzluklar; parça sonradan hangi lotta olursa olsun.
export function ayrilaniSayanlar(db: Db, sahipler: readonly string[]): Promise<{ kimlik: string; govde: Record<string, unknown> }[]> {
  return db.sorgu(
    `SELECT kimlik, govde FROM kalite_merkezi_belge
      WHERE koleksiyon = 'ncr' AND jsonb_typeof(govde->'kirmiziSayilan') = 'array'
        AND EXISTS (SELECT 1 FROM jsonb_array_elements(govde->'kirmiziSayilan') x WHERE x->>'sahip' = ANY($1::text[]))
      ORDER BY kimlik`,
    [[...sahipler]],
  );
}

export interface GecmisSatiri {
  surum: number;
  govde: Record<string, unknown>;
  yazanId: number;
  yazildi: string;
  degistirenId: number | null;
  degisti: string;
}

// Kaydın önceki hâlleri, yeniden eskiye (sürüm sayacı genel ve artandır). Geçmiş yalnız eklenir; burada yalnız okunur.
export function kayitGecmisi(db: Db, koleksiyon: string, kimlik: string, sinir: number): Promise<GecmisSatiri[]> {
  return db.sorgu(
    `SELECT surum::int8 AS surum, govde, yazan_id AS "yazanId", ${zamanMetni('yazildi')} AS yazildi,
            degistiren_id AS "degistirenId", ${zamanMetni('degisti')} AS degisti
       FROM kalite_merkezi_belge_gecmisi WHERE koleksiyon = $1 AND kimlik = $2 ORDER BY surum DESC, id DESC LIMIT $3`,
    [koleksiyon, kimlik, sinir],
  );
}

// 3118: form şablonlarının (tpl) dolu gövdeleri; GKK kaydı şablonunu bunlarla ve standart GKK şablonlarıyla denetler.
export async function sablonKayitlari(db: Db): Promise<Record<string, unknown>[]> {
  const satirlar = await db.sorgu<{ govde: Record<string, unknown> }>(`SELECT govde FROM kalite_merkezi_belge WHERE koleksiyon = 'tpl' AND govde IS NOT NULL`);
  return satirlar.map((r) => r.govde);
}

// Kayda bağlı fotoğraf ve belgelerin adı (4694: inceleme formunun PDF'inde sayılır), eklenme sırasıyla.
export async function bagliBelgeAdlari(db: Db, koleksiyon: string, kimlik: string): Promise<string[]> {
  const satirlar = await db.sorgu<{ ad: string }>(
    `SELECT govde->>'ad' AS ad FROM kalite_merkezi_belge
      WHERE koleksiyon = 'belge' AND govde->'bagli'->>'col' = $1 AND govde->'bagli'->>'id' = $2 AND btrim(govde->>'ad') <> '' ORDER BY govde->>'tarih', kimlik`, [koleksiyon, kimlik]);
  return satirlar.map((r) => r.ad);
}

// Dosyanın ekli olduğu DÖF'lerin gövdeleri.
export async function dosyaninDofleri(db: Db, dosyaKimligi: string): Promise<Record<string, unknown>[]> {
  const satirlar = await db.sorgu<{ govde: Record<string, unknown> }>(
    `SELECT d.govde FROM kalite_merkezi_belge b JOIN kalite_merkezi_belge d ON d.koleksiyon = 'capa' AND d.kimlik = b.govde->'bagli'->>'id'
      WHERE b.koleksiyon = 'belge' AND b.govde->'bagli'->>'col' = 'capa' AND b.govde->>'assetId' = $1 AND d.govde IS NOT NULL`, [dosyaKimligi]);
  return satirlar.map((r) => r.govde);
}

// Koleksiyonda bu numarayı taşıyan dolu kayıt var mı (ortak sayaç dolu numarayı atlar).
export async function noVarMi(db: Db, koleksiyon: string, no: string): Promise<boolean> {
  const satir = await db.tek<{ var: boolean }>(
    `SELECT EXISTS (SELECT 1 FROM kalite_merkezi_belge WHERE koleksiyon = $1 AND govde IS NOT NULL AND btrim(govde->>'no') = $2) AS var`,
    [koleksiyon, no],
  );
  return satir?.var ?? false;
}

// Verilen kimliklerin dolu kayıtları; silinmiş ya da olmayan kimlik dönmez.
export function doluKayitlar(db: Db, koleksiyon: string, kimlikler: readonly string[]): Promise<{ kimlik: string; govde: Record<string, unknown> }[]> {
  return db.sorgu(
    'SELECT kimlik, govde FROM kalite_merkezi_belge WHERE koleksiyon = $1 AND kimlik = ANY($2::text[]) AND govde IS NOT NULL',
    [koleksiyon, [...kimlikler]],
  );
}

/* ---------------- stüdyo: resim, balon, numune planı, numune, ölçüm (595 1 b, 597 a, 600 a) ---------------- */

export interface ResimSatiri {
  id: number; malzemeNo: number; tur: 'resim' | 'model'; merkezBelgeId: number; ozet: string; ad: string; revizyon: string | null;
  aktif: boolean; surum: number; gruplarSurum: number; karakteristikSurum: number; kontrolAsamasi: 'prototip' | 'on_seri' | 'seri' | null;
  kontrolTablosuSurum: number; eklendi: string;
}
const RESIM_SUTUNLARI = `id, malzeme_no AS "malzemeNo", tur, merkez_belge_id AS "merkezBelgeId", ozet, ad, revizyon, aktif, surum, gruplar_surum AS "gruplarSurum",
  karakteristik_surum AS "karakteristikSurum", kontrol_asamasi AS "kontrolAsamasi", kontrol_tablosu_surum AS "kontrolTablosuSurum",
  ${zamanMetni('eklendi')} AS eklendi`;

export function parcaResimleri(db: Db, malzemeNo: number): Promise<ResimSatiri[]> {
  return db.sorgu(`SELECT ${RESIM_SUTUNLARI} FROM kalite_merkezi_resim WHERE malzeme_no = $1 AND aktif ORDER BY id`, [malzemeNo]);
}

// Etkin balonlu resmi olan parçalar (Arkon taslağının kendiliğinden planı için); balonsuz parçanın resim ve grup sorgusu açılmaz.
export async function balonluResimParcalari(db: Db, malzemeNolari: readonly number[]): Promise<number[]> {
  const satirlar = await db.sorgu<{ malzemeNo: number }>(
    `SELECT DISTINCT r.malzeme_no AS "malzemeNo" FROM kalite_merkezi_resim r
      WHERE r.malzeme_no = ANY($1::int[]) AND r.aktif AND r.tur = 'resim'
        AND EXISTS (SELECT 1 FROM kalite_merkezi_balon b WHERE b.resim_id = r.id AND b.aktif)
      ORDER BY 1`,
    [malzemeNolari],
  );
  return satirlar.map((s) => s.malzemeNo);
}

// Parçaya bir kez alınmış her belge revizyonu, kaldırılmışlar dahil: eşitleme kaldırılanı geri getirmez (1993 a).
export function parcaResimKaynaklari(db: Db, malzemeNo: number): Promise<{ merkezBelgeId: number; ozet: string }[]> {
  return db.sorgu('SELECT merkez_belge_id AS "merkezBelgeId", ozet FROM kalite_merkezi_resim WHERE malzeme_no = $1', [malzemeNo]);
}

export function resim(db: Db, id: number): Promise<ResimSatiri | null> {
  return db.tek(`SELECT ${RESIM_SUTUNLARI} FROM kalite_merkezi_resim WHERE id = $1`, [id]);
}

// Aynı parçaya aynı belgenin aynı dosyası bir kez alınır: varsa var olan satır döner (yeniden almak yinelenen satır açmaz).
export async function resimEkle(
  db: Db, g: { malzemeNo: number; tur: 'resim' | 'model'; merkezBelgeId: number; ozet: string; ad: string; revizyon: string | null; kisiId: number },
): Promise<number> {
  const yeni = await db.tek<{ id: number }>(
    `INSERT INTO kalite_merkezi_resim (malzeme_no, tur, merkez_belge_id, ozet, ad, revizyon, ekleyen_id, guncelleyen_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $7)
     ON CONFLICT ON CONSTRAINT kalite_merkezi_resim_tekil DO NOTHING RETURNING id`,
    [g.malzemeNo, g.tur, g.merkezBelgeId, g.ozet, g.ad, g.revizyon, g.kisiId],
  );
  if (yeni) return yeni.id;
  const var_ = await db.tek<{ id: number }>(
    'SELECT id FROM kalite_merkezi_resim WHERE malzeme_no = $1 AND merkez_belge_id = $2 AND ozet = $3', [g.malzemeNo, g.merkezBelgeId, g.ozet],
  );
  return var_!.id;
}

export interface BalonSatiri {
  id: number; resimId: number; malzemeNo: number; no: number; nominal: string; tolerans: string | null; alt: string | null; ust: string | null;
  alet: string | null; siklik: string | null; kritik: boolean; yontem: 'cmm' | 'elle' | null; olcuAletiGerekir: boolean; tur: string | null;
  sayfa: number | null; x: number | null; y: number | null; yaziKutusu: number[] | null; yer: [number, number] | null; yerKipi: 'yakin' | 'serit' | null;
  yerKontrol: boolean; ayrinti: BalonAyrintisi; surum: number;
}
export interface BalonAyrintisi {
  detay: string | null; musteriKodu: string | null; tanim: string | null; birim: 'mm' | 'inc' | 'derece' | 'ra_um' | 'nm' | null; datum: string | null;
  adet: number | null; olcumNotu: string | null;
}
const BALON_SUTUNLARI = `b.id, b.resim_id AS "resimId", r.malzeme_no AS "malzemeNo", b.no, b.nominal, b.tolerans, b.alt::text AS alt, b.ust::text AS ust,
  b.alet, b.siklik, b.kritik, b.yontem, b.olcu_aleti_gerekir AS "olcuAletiGerekir", b.tur, b.sayfa, b.x, b.y, b.yazi_kutusu AS "yaziKutusu",
  CASE WHEN b.yer_x IS NULL THEN NULL ELSE ARRAY[b.yer_x, b.yer_y] END AS yer, b.yer_kipi AS "yerKipi", b.yer_kontrol AS "yerKontrol",
  json_build_object('detay', b.detay, 'musteriKodu', b.musteri_kodu, 'tanim', b.tanim, 'birim', b.birim, 'datum', b.datum, 'adet', b.adet,
    'olcumNotu', b.olcum_notu) AS ayrinti, b.surum`;

// Kaldırılmış balon yalnız istenirse gelir (kaldirilanlar): çıkan belge ölçülmüş balonu düşürmez.
export function resimBalonlari(db: Db, resimIdler: readonly number[], kaldirilanlar: readonly number[] = []): Promise<BalonSatiri[]> {
  return db.sorgu(
    `SELECT ${BALON_SUTUNLARI} FROM kalite_merkezi_balon b JOIN kalite_merkezi_resim r ON r.id = b.resim_id
      WHERE b.resim_id = ANY($1::int[]) AND (b.aktif OR b.id = ANY($2::int[])) ORDER BY b.resim_id, b.no, b.id`,
    [resimIdler, kaldirilanlar],
  );
}

// Yalnız etkin resmin etkin balonu: kaldırılan balona ölçüm ve numune girilmez.
export function etkinBalonlar(db: Db, idler: readonly number[]): Promise<BalonSatiri[]> {
  return db.sorgu(
    `SELECT ${BALON_SUTUNLARI} FROM kalite_merkezi_balon b JOIN kalite_merkezi_resim r ON r.id = b.resim_id
      WHERE b.id = ANY($1::int[]) AND b.aktif AND r.aktif ORDER BY b.id`,
    [idler],
  );
}

// Resmi, modeli ya da numune planı olan her parça; kaldırılmış resim ve balon sayılmaz, kuralı boş plan plan sayılmaz.
export function studyoOzetleri(db: Db): Promise<{ malzemeNo: number; resim: number; model: number; balon: number; numunePlani: number }[]> {
  return db.sorgu(
    `WITH r AS (SELECT id, malzeme_no, tur FROM kalite_merkezi_resim WHERE aktif),
          n AS (SELECT malzeme_no FROM kalite_merkezi_numune_plani WHERE jsonb_array_length(kurallar) > 0)
     SELECT p.malzeme_no AS "malzemeNo",
       (SELECT count(*)::int FROM r WHERE r.malzeme_no = p.malzeme_no AND r.tur = 'resim') AS resim,
       (SELECT count(*)::int FROM r WHERE r.malzeme_no = p.malzeme_no AND r.tur = 'model') AS model,
       (SELECT count(*)::int FROM kalite_merkezi_balon b JOIN r ON r.id = b.resim_id WHERE r.malzeme_no = p.malzeme_no AND b.aktif) AS balon,
       (SELECT count(*)::int FROM n WHERE n.malzeme_no = p.malzeme_no) AS "numunePlani"
     FROM (SELECT malzeme_no FROM r UNION SELECT malzeme_no FROM n) p ORDER BY p.malzeme_no`,
  );
}

export function numunePlanlari(db: Db, malzemeNo: number): Promise<{ opNo: number; operasyonId: number | null; kurallar: unknown; surum: number }[]> {
  return db.sorgu(
    'SELECT op_no AS "opNo", operasyon_id AS "operasyonId", kurallar, surum FROM kalite_merkezi_numune_plani WHERE malzeme_no = $1 ORDER BY op_no', [malzemeNo],
  );
}

export function parcalarinNumunePlanlari(
  db: Db, malzemeNolari: readonly number[],
): Promise<{ malzemeNo: number; opNo: number; operasyonId: number | null; kurallar: unknown; surum: number }[]> {
  return db.sorgu(
    `SELECT malzeme_no AS "malzemeNo", op_no AS "opNo", operasyon_id AS "operasyonId", kurallar, surum
       FROM kalite_merkezi_numune_plani WHERE malzeme_no = ANY($1::int[]) ORDER BY malzeme_no, op_no`,
    [malzemeNolari],
  );
}

export interface NumuneSatiri {
  id: number; uretimEmriId: number; opNo: number; balonlar: number[]; kritik: boolean; neden: string; parcaSayisi: number | null;
  isteyenId: number; istendi: string; karar: 'onay' | 'ret' | 'sapma' | null; kararNotu: string | null; kararVerenId: number | null; kararZamani: string | null;
}
const NUMUNE_SECIMI = `SELECT n.id::int AS id, n.uretim_emri_id AS "uretimEmriId", n.op_no AS "opNo", n.balonlar, n.kritik, n.neden,
    n.parca_sayisi AS "parcaSayisi", n.isteyen_id AS "isteyenId", ${zamanMetni('n.istendi')} AS istendi,
    k.karar, k."not" AS "kararNotu", k.kisi_id AS "kararVerenId", ${zamanMetni('k.zaman')} AS "kararZamani"
  FROM kalite_merkezi_numune n LEFT JOIN kalite_merkezi_numune_karari k ON k.numune_id = n.id`;

export function numune(db: Db, id: number): Promise<NumuneSatiri | null> {
  return db.tek(`${NUMUNE_SECIMI} WHERE n.id = $1`, [id]);
}

export function numuneler(db: Db, idler: readonly number[]): Promise<NumuneSatiri[]> {
  return db.sorgu(`${NUMUNE_SECIMI} WHERE n.id = ANY($1::bigint[]) ORDER BY n.istendi, n.id`, [idler]);
}

// Kararsız numuneler eskiden yeniye; emir verilirse yalnız o emrin (kararlılar dahil) son numuneleri, yeniden eskiye.
export function acikNumuneler(db: Db, sinir: number): Promise<NumuneSatiri[]> {
  return db.sorgu(`${NUMUNE_SECIMI} WHERE k.numune_id IS NULL ORDER BY n.istendi, n.id LIMIT $1`, [sinir]);
}
export function emirNumuneleri(db: Db, uretimEmriId: number, sinir: number): Promise<NumuneSatiri[]> {
  return db.sorgu(`${NUMUNE_SECIMI} WHERE n.uretim_emri_id = $1 ORDER BY n.istendi DESC, n.id DESC LIMIT $2`, [uretimEmriId, sinir]);
}

export async function numuneEkle(
  db: Db, g: { uretimEmriId: number; opNo: number; balonlar: readonly number[]; kritik: boolean; neden: string; parcaSayisi: number | null; kisiId: number },
): Promise<number> {
  const r = await db.tek<{ id: number }>(
    `INSERT INTO kalite_merkezi_numune (uretim_emri_id, op_no, balonlar, kritik, neden, parca_sayisi, isteyen_id)
     VALUES ($1, $2, $3::int[], $4, $5, $6, $7) RETURNING id::int AS id`,
    [g.uretimEmriId, g.opNo, g.balonlar, g.kritik, g.neden, g.parcaSayisi, g.kisiId],
  );
  return r!.id;
}

// Numune satırı kilitlenir: aynı numuneye eşzamanlı iki karar ya da kararla yarışan ölçüm sırayla işlenir.
export async function numuneKilitle(db: Db, id: number): Promise<boolean> {
  return (await db.tek<{ id: number }>('SELECT id::int AS id FROM kalite_merkezi_numune WHERE id = $1 FOR UPDATE', [id])) !== null;
}

// Kararı olan numunede false döner (tek karar); kısıt yarışı da yakalar.
export async function numuneKarariYaz(db: Db, g: { numuneId: number; karar: 'onay' | 'ret' | 'sapma'; not: string | null; kisiId: number }): Promise<boolean> {
  const r = await db.tek<{ numuneId: number }>(
    `INSERT INTO kalite_merkezi_numune_karari (numune_id, karar, "not", kisi_id) VALUES ($1, $2, $3, $4)
     ON CONFLICT (numune_id) DO NOTHING RETURNING numune_id::int AS "numuneId"`,
    [g.numuneId, g.karar, g.not, g.kisiId],
  );
  return r !== null;
}

export interface OlcumSatiri {
  id: number; balonId: number; uretimEmriId: number; numuneId: number | null; deger: string | null; nitel: 'gecer' | 'gecmez' | null; uygun: boolean;
  kaynak: 'operator' | 'kalite' | 'cmm'; parcaSayisi: number | null; parcaSirasi: number | null; parti: number | null; kisiId: number; zaman: string;
}
const OLCUM_SECIMI = `SELECT id::int AS id, balon_id AS "balonId", uretim_emri_id AS "uretimEmriId", numune_id::int AS "numuneId", deger::text AS deger, nitel, uygun,
    kaynak, parca_sayisi AS "parcaSayisi", parca_sirasi AS "parcaSirasi", parti, kisi_id AS "kisiId", ${zamanMetni('zaman')} AS zaman FROM kalite_merkezi_olcum o WHERE ${SAYILAN('o')}`;

// Kilit altındaki an: işlemin başlangıcı değil. Lot kararı ile ölçüm aynı emri kilitler, hangisinin önce olduğu bu saatten okunur.
export const kilitliAn = async (db: Db): Promise<string> => (await db.tek<{ an: string }>("SELECT to_json(clock_timestamp()) #>> '{}' AS an"))!.an;

export async function olcumleriEkle(
  db: Db, satirlar: readonly { balonId: number; uretimEmriId: number; numuneId: number | null; deger: string | null; nitel: string | null; uygun: boolean; kaynak: string; parcaSayisi: number | null; parcaSirasi: number | null; parti: number | null; kisiId: number; isEmriId: number | null; makineId: number | null; aletId: number | null }[],
): Promise<number[]> {
  const idler: number[] = [], zaman = await kilitliAn(db);
  for (const s of satirlar) {
    const r = await db.tek<{ id: number }>(
      `INSERT INTO kalite_merkezi_olcum (balon_id, uretim_emri_id, numune_id, deger, nitel, uygun, kaynak, parca_sayisi, kisi_id, is_emri_id, makine_id, olcu_aleti_id, parca_sirasi, parti, zaman)
       VALUES ($1, $2, $3, $4::numeric, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15) RETURNING id::int AS id`,
      [s.balonId, s.uretimEmriId, s.numuneId, s.deger, s.nitel, s.uygun, s.kaynak, s.parcaSayisi, s.kisiId, s.isEmriId, s.makineId, s.aletId, s.parcaSirasi, s.parti, zaman],
    );
    idler.push(r!.id);
  }
  return idler;
}

// Karar kapısının okuması: son ölçümü düşürülen balonun eski değeri de gelmez, balon yeniden ölçülür.
export function numuneOlcumleri(db: Db, numuneIdler: readonly number[]): Promise<OlcumSatiri[]> {
  return db.sorgu(`${OLCUM_SECIMI} AND ${DUSENDEN_SONRA('o')} AND numune_id = ANY($1::bigint[]) ORDER BY zaman, id`, [numuneIdler]);
}
export function emirOlcumleri(db: Db, uretimEmriId: number, sinir: number): Promise<OlcumSatiri[]> {
  return db.sorgu(`${OLCUM_SECIMI} AND uretim_emri_id = $1 ORDER BY zaman DESC, id DESC LIMIT $2`, [uretimEmriId, sinir]);
}

/* ---------------- stüdyo yazma: resim alma ve kaldırma, kontrol planı, numune planı (603 a) ---------------- */

// Sürüm eşitse resmi kilitler ve sürümünü artırır; değilse (başkası değiştirdi ya da resim yok) false.
export async function resimSurumuArtir(db: Db, id: number, surum: number, kisiId: number): Promise<boolean> {
  const r = await db.tek<{ id: number }>(
    `UPDATE kalite_merkezi_resim SET surum = surum + 1, guncelleyen_id = $3, guncellendi = now()
      WHERE id = $1 AND surum = $2 RETURNING id`,
    [id, surum, kisiId],
  );
  return r !== null;
}

export async function resimKaldir(db: Db, id: number, surum: number, kisiId: number): Promise<boolean> {
  const r = await db.tek<{ id: number }>(
    `UPDATE kalite_merkezi_resim SET aktif = false, surum = surum + 1, guncelleyen_id = $3, guncellendi = now()
      WHERE id = $1 AND surum = $2 AND aktif RETURNING id`,
    [id, surum, kisiId],
  );
  return r !== null;
}

// Kaldırılmış aynı resim yeniden alınınca etkinleşir (balonları önceki haliyle geri gelir).
export async function resimEtkinlestir(db: Db, id: number, kisiId: number): Promise<void> {
  await db.sorgu(
    `UPDATE kalite_merkezi_resim SET aktif = true, surum = surum + 1, guncelleyen_id = $2, guncellendi = now() WHERE id = $1 AND NOT aktif`,
    [id, kisiId],
  );
}

// Kararı verilmemiş numunelerde istenen balonlar (resmin balonlarından).
export async function acikNumuneBalonlari(db: Db, resimId: number): Promise<number[]> {
  const r = await db.sorgu<{ id: number }>(
    `SELECT DISTINCT b.id FROM kalite_merkezi_balon b
       JOIN kalite_merkezi_numune n ON b.id = ANY(n.balonlar)
       LEFT JOIN kalite_merkezi_numune_karari k ON k.numune_id = n.id
      WHERE b.resim_id = $1 AND b.aktif AND k.numune_id IS NULL`,
    [resimId],
  );
  return r.map((x) => x.id);
}

export interface BalonYazimi {
  no: number; nominal: string; tolerans: string | null; alt: string | null; ust: string | null; alet: string | null; siklik: string | null;
  kritik: boolean; yontem: 'cmm' | 'elle' | null; olcuAletiGerekir: boolean; tur: string | null; sayfa: number | null; x: number | null; y: number | null;
  yaziKutusu: number[] | null; yer: readonly [number, number] | null; yerKipi: 'yakin' | 'serit' | null;
}
const balonDegerleri = (b: BalonYazimi) => [
  b.no, b.nominal, b.tolerans, b.alt, b.ust, b.alet, b.siklik, b.kritik, b.yontem, b.olcuAletiGerekir, b.tur, b.sayfa, b.x, b.y, b.yaziKutusu,
  b.yer?.[0] ?? null, b.yer?.[1] ?? null, b.yerKipi,
];

export async function balonlariKaldir(db: Db, idler: readonly number[], kisiId: number): Promise<void> {
  if (idler.length === 0) return;
  await db.sorgu(
    `UPDATE kalite_merkezi_balon SET aktif = false, surum = surum + 1, guncelleyen_id = $2, guncellendi = now() WHERE id = ANY($1::int[]) AND aktif`,
    [idler, kisiId],
  );
}

// Yalnız değişen balonun sürümü artar.
export async function balonGuncelle(db: Db, id: number, b: BalonYazimi, kisiId: number): Promise<void> {
  await db.sorgu(
    `UPDATE kalite_merkezi_balon SET no = $2, nominal = $3, tolerans = $4, alt = $5::numeric, ust = $6::numeric, alet = $7, siklik = $8, kritik = $9,
        yontem = $10, olcu_aleti_gerekir = $11, tur = $12, sayfa = $13, x = $14, y = $15, yazi_kutusu = $16::double precision[],
        yer_x = $17::double precision, yer_y = $18::double precision, yer_kipi = $19, yer_kontrol = false, surum = surum + 1, guncelleyen_id = $20,
        guncellendi = now()
      WHERE id = $1 AND aktif AND (no, nominal, tolerans, alt, ust, alet, siklik, kritik, yontem, olcu_aleti_gerekir, tur, sayfa, x, y, yazi_kutusu,
          yer_x, yer_y, yer_kipi)
        IS DISTINCT FROM ($2, $3, $4, $5::numeric, $6::numeric, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16::double precision[],
          $17::double precision, $18::double precision, $19)`,
    [id, ...balonDegerleri(b), kisiId],
  );
}

// 4207: ayrıntı, plan yazıldıktan sonra son numarayla yazılır (eklenen balonun kimliği yoktur); yalnız değişen balonun sürümü artar.
export async function balonAyrintilariYaz(
  db: Db, resimId: number, satirlar: readonly { no: number; ayrinti: BalonAyrintisi }[], kisiId: number,
): Promise<void> {
  if (satirlar.length === 0) return;
  const s = <K extends keyof BalonAyrintisi>(k: K) => satirlar.map((x) => x.ayrinti[k]);
  await db.sorgu(
    `UPDATE kalite_merkezi_balon b SET detay = t.detay, musteri_kodu = t.mk, tanim = t.tanim, birim = t.birim, datum = t.datum, adet = t.adet,
        olcum_notu = t.notu, surum = b.surum + 1, guncelleyen_id = $10, guncellendi = now()
       FROM unnest($2::int[], $3::text[], $4::text[], $5::text[], $6::text[], $7::text[], $8::int[], $9::text[])
         AS t(no, detay, mk, tanim, birim, datum, adet, notu)
      WHERE b.resim_id = $1 AND b.aktif AND b.no = t.no
        AND (b.detay, b.musteri_kodu, b.tanim, b.birim, b.datum, b.adet, b.olcum_notu)
          IS DISTINCT FROM (t.detay, t.mk, t.tanim, t.birim, t.datum, t.adet, t.notu)`,
    [resimId, satirlar.map((x) => x.no), s('detay'), s('musteriKodu'), s('tanim'), s('birim'), s('datum'), s('adet'), s('olcumNotu'), kisiId],
  );
}

// 1995 a: eski revizyonun etkin balonları yeni resme olduğu gibi kopyalanır; yeri olan balon "yer kontrol bekliyor" işaretiyle gelir.
export async function balonlariKopyala(db: Db, kaynakResimId: number, hedefResimId: number, kisiId: number): Promise<number> {
  const r = await db.sorgu<{ id: number }>(
    `INSERT INTO kalite_merkezi_balon (resim_id, no, nominal, tolerans, alt, ust, alet, siklik, kritik, yontem, olcu_aleti_gerekir, tur, sayfa, x, y,
        yazi_kutusu, yer_x, yer_y, yer_kipi, yer_kontrol, detay, musteri_kodu, tanim, birim, datum, adet, olcum_notu, guncelleyen_id)
     SELECT $2, no, nominal, tolerans, alt, ust, alet, siklik, kritik, yontem, olcu_aleti_gerekir, tur, sayfa, x, y,
        yazi_kutusu, yer_x, yer_y, yer_kipi, (x IS NOT NULL OR yer_x IS NOT NULL), detay, musteri_kodu, tanim, birim, datum, adet, olcum_notu, $3
       FROM kalite_merkezi_balon WHERE resim_id = $1 AND aktif ORDER BY no RETURNING id`,
    [kaynakResimId, hedefResimId, kisiId],
  );
  return r.length;
}

/* ---------------- karakteristik sınıfı ve oluşturan operasyon (3848-1) ---------------- */

export type KarakteristikSinifi = 'CC' | 'KK' | 'SC' | 'IC';
export interface KarakteristikSatiri { balonId: number; sinif: KarakteristikSinifi | null; olusturanOperasyonId: number | null }

export function balonKarakteristikleri(db: Db, balonIdleri: readonly number[]): Promise<KarakteristikSatiri[]> {
  if (balonIdleri.length === 0) return Promise.resolve([]);
  return db.sorgu(
    `SELECT balon_id AS "balonId", sinif, olusturan_operasyon_id AS "olusturanOperasyonId"
       FROM kalite_merkezi_karakteristik WHERE balon_id = ANY($1::int[])`,
    [balonIdleri],
  );
}

export async function karakteristikSurumuArtir(db: Db, resimId: number, surum: number, kisiId: number): Promise<boolean> {
  const r = await db.tek<{ id: number }>(
    `UPDATE kalite_merkezi_resim SET karakteristik_surum = karakteristik_surum + 1, guncelleyen_id = $3, guncellendi = now()
      WHERE id = $1 AND karakteristik_surum = $2 RETURNING id`,
    [resimId, surum, kisiId],
  );
  return r !== null;
}

// Resmin bütün tanımı yazılır: etkin balonların eski tanımı silinir, dolu olanlar eklenir (kaldırılmış balonun tanımı yerinde kalır).
export async function karakteristikleriYaz(
  db: Db, resimId: number, satirlar: readonly { no: number; sinif: KarakteristikSinifi | null; olusturanOperasyonId: number | null }[], kisiId: number,
): Promise<void> {
  await db.sorgu(
    `DELETE FROM kalite_merkezi_karakteristik k USING kalite_merkezi_balon b WHERE b.id = k.balon_id AND b.resim_id = $1 AND b.aktif`, [resimId],
  );
  const dolu = satirlar.filter((x) => x.sinif !== null || x.olusturanOperasyonId !== null);
  if (dolu.length === 0) return;
  await db.sorgu(
    `INSERT INTO kalite_merkezi_karakteristik (balon_id, sinif, olusturan_operasyon_id, guncelleyen_id)
     SELECT b.id, t.sinif, t.op, $5 FROM unnest($2::int[], $3::text[], $4::int[]) AS t(no, sinif, op)
       JOIN kalite_merkezi_balon b ON b.resim_id = $1 AND b.aktif AND b.no = t.no`,
    [resimId, dolu.map((x) => x.no), dolu.map((x) => x.sinif), dolu.map((x) => x.olusturanOperasyonId), kisiId],
  );
}

// Revizyon geçişi: kaynak balonların tanımı hedefte aynı numaralı balona kopyalanır (hedef balonlar kopyadır).
export async function karakteristikleriKopyala(db: Db, kaynakResimId: number, hedefResimId: number, kisiId: number): Promise<void> {
  await db.sorgu(
    `INSERT INTO kalite_merkezi_karakteristik (balon_id, sinif, olusturan_operasyon_id, guncelleyen_id)
     SELECT hb.id, k.sinif, k.olusturan_operasyon_id, $3
       FROM kalite_merkezi_karakteristik k
       JOIN kalite_merkezi_balon kb ON kb.id = k.balon_id AND kb.resim_id = $1 AND kb.aktif
       JOIN kalite_merkezi_balon hb ON hb.resim_id = $2 AND hb.aktif AND hb.no = kb.no`,
    [kaynakResimId, hedefResimId, kisiId],
  );
}

/* ---------------- kontrol planı aşaması ve tepki planı (3848-3) ---------------- */

export function balonTepkileri(db: Db, balonIdleri: readonly number[]): Promise<{ balonId: number; tepki: string }[]> {
  if (balonIdleri.length === 0) return Promise.resolve([]);
  return db.sorgu(`SELECT balon_id AS "balonId", tepki FROM kalite_merkezi_tepki_plani WHERE balon_id = ANY($1::int[])`, [balonIdleri]);
}

// Sürüm artarken aşama da yazılır (tek satır güncellemesi resmi kilitler).
export async function kontrolTablosuSurumuArtir(
  db: Db, resimId: number, surum: number, asama: 'prototip' | 'on_seri' | 'seri' | null, kisiId: number,
): Promise<boolean> {
  const r = await db.tek<{ id: number }>(
    `UPDATE kalite_merkezi_resim SET kontrol_tablosu_surum = kontrol_tablosu_surum + 1, kontrol_asamasi = $3, guncelleyen_id = $4, guncellendi = now()
      WHERE id = $1 AND kontrol_tablosu_surum = $2 RETURNING id`,
    [resimId, surum, asama, kisiId],
  );
  return r !== null;
}

// Resmin bütün tepki planı yazılır: etkin balonların eski tepkisi silinir, verilenler eklenir (kaldırılmış balonun tepkisi yerinde kalır).
export async function tepkileriYaz(db: Db, resimId: number, satirlar: readonly { no: number; tepki: string }[], kisiId: number): Promise<void> {
  await db.sorgu(`DELETE FROM kalite_merkezi_tepki_plani t USING kalite_merkezi_balon b WHERE b.id = t.balon_id AND b.resim_id = $1 AND b.aktif`, [resimId]);
  if (satirlar.length === 0) return;
  await db.sorgu(
    `INSERT INTO kalite_merkezi_tepki_plani (balon_id, tepki, guncelleyen_id)
     SELECT b.id, t.tepki, $4 FROM unnest($2::int[], $3::text[]) AS t(no, tepki)
       JOIN kalite_merkezi_balon b ON b.resim_id = $1 AND b.aktif AND b.no = t.no`,
    [resimId, satirlar.map((x) => x.no), satirlar.map((x) => x.tepki), kisiId],
  );
}

// 3970 a: proses karakteristiği satırları resim başına sırayla okunur ve bütün yazılır.
export interface ProsesKarakteristigiSatiri extends KmProsesSatiri { resimId: number }
export function prosesKarakteristikleri(db: Db, resimIdleri: readonly number[]): Promise<ProsesKarakteristigiSatiri[]> {
  if (resimIdleri.length === 0) return Promise.resolve([]);
  return db.sorgu(
    `SELECT resim_id AS "resimId", op_no AS "kayitliOpNo", operasyon_id AS "operasyonId", karakteristik, spesifikasyon, olcum, numune, siklik, tepki, zincir_no AS "zincirNo"
       FROM kalite_merkezi_proses_karakteristigi WHERE resim_id = ANY($1::int[]) ORDER BY resim_id, sira`,
    [resimIdleri],
  );
}

export async function prosesKarakteristikleriniYaz(db: Db, resimId: number, satirlar: readonly KmProsesSatiri[], kisiId: number): Promise<void> {
  await db.sorgu('DELETE FROM kalite_merkezi_proses_karakteristigi WHERE resim_id = $1', [resimId]);
  if (satirlar.length === 0) return;
  await db.sorgu(
    `INSERT INTO kalite_merkezi_proses_karakteristigi
       (resim_id, sira, op_no, operasyon_id, karakteristik, spesifikasyon, olcum, numune, siklik, tepki, zincir_no, guncelleyen_id)
     SELECT $1, t.sira, t.op_no, t.operasyon_id, t.karakteristik, t.spesifikasyon, t.olcum, t.numune, t.siklik, t.tepki, t.zincir_no, $10
       FROM unnest($2::int[], $3::text[], $4::text[], $5::text[], $6::text[], $7::text[], $8::text[], $9::int[], $11::int[])
            WITH ORDINALITY AS t(op_no, karakteristik, spesifikasyon, olcum, numune, siklik, tepki, zincir_no, operasyon_id, sira)`,
    [
      resimId, satirlar.map((x) => x.kayitliOpNo), satirlar.map((x) => x.karakteristik), satirlar.map((x) => x.spesifikasyon), satirlar.map((x) => x.olcum),
      satirlar.map((x) => x.numune), satirlar.map((x) => x.siklik), satirlar.map((x) => x.tepki), satirlar.map((x) => x.zincirNo), kisiId, satirlar.map((x) => x.operasyonId),
    ],
  );
}

// Revizyon geçişi: aşama ve tepki planı hedefte aynı numaralı balona kopyalanır.
export async function kontrolTablosunuKopyala(db: Db, kaynakResimId: number, hedefResimId: number, kisiId: number): Promise<void> {
  await db.sorgu(
    `UPDATE kalite_merkezi_resim h SET kontrol_asamasi = k.kontrol_asamasi FROM kalite_merkezi_resim k WHERE k.id = $1 AND h.id = $2`,
    [kaynakResimId, hedefResimId],
  );
  await db.sorgu(
    `INSERT INTO kalite_merkezi_tepki_plani (balon_id, tepki, guncelleyen_id)
     SELECT hb.id, t.tepki, $3
       FROM kalite_merkezi_tepki_plani t
       JOIN kalite_merkezi_balon kb ON kb.id = t.balon_id AND kb.resim_id = $1 AND kb.aktif
       JOIN kalite_merkezi_balon hb ON hb.resim_id = $2 AND hb.aktif AND hb.no = kb.no`,
    [kaynakResimId, hedefResimId, kisiId],
  );
  // 3970 a: proses karakteristikleri balona bağlı değildir; olduğu gibi kopyalanır. Hedefe önceden yazılmışsa ona dokunulmaz.
  await db.sorgu(
    `INSERT INTO kalite_merkezi_proses_karakteristigi
       (resim_id, sira, op_no, operasyon_id, karakteristik, spesifikasyon, olcum, numune, siklik, tepki, zincir_no, guncelleyen_id)
     SELECT $2, sira, op_no, operasyon_id, karakteristik, spesifikasyon, olcum, numune, siklik, tepki, zincir_no, $3
       FROM kalite_merkezi_proses_karakteristigi
      WHERE resim_id = $1 AND NOT EXISTS (SELECT 1 FROM kalite_merkezi_proses_karakteristigi WHERE resim_id = $2)`,
    [kaynakResimId, hedefResimId, kisiId],
  );
}

/* ---------------- balon grupları ve operasyon ataması (3693) ---------------- */

export interface GrupSatiri { id: number; resimId: number; ad: string; balonlar: number[]; operasyonlar: number[] }

// Üyelik etkin balonların numarasıyla gelir; kaldırılmış balon gruptan görünmez.
export function resimGruplari(db: Db, resimIdleri: readonly number[]): Promise<GrupSatiri[]> {
  if (resimIdleri.length === 0) return Promise.resolve([]);
  return db.sorgu(
    `SELECT g.id, g.resim_id AS "resimId", g.ad,
        COALESCE((SELECT array_agg(b.no ORDER BY b.no) FROM kalite_merkezi_balon_grubu_uye u
                    JOIN kalite_merkezi_balon b ON b.id = u.balon_id AND b.aktif WHERE u.grup_id = g.id), '{}') AS balonlar,
        COALESCE((SELECT array_agg(o.operasyon_id ORDER BY o.operasyon_id) FROM kalite_merkezi_balon_grubu_operasyon o WHERE o.grup_id = g.id), '{}') AS operasyonlar
       FROM kalite_merkezi_balon_grubu g WHERE g.resim_id = ANY($1::int[]) ORDER BY g.resim_id, lower(g.ad), g.id`,
    [resimIdleri],
  );
}

export async function gruplarSurumuArtir(db: Db, resimId: number, surum: number, kisiId: number): Promise<boolean> {
  const r = await db.tek<{ id: number }>(
    `UPDATE kalite_merkezi_resim SET gruplar_surum = gruplar_surum + 1, guncelleyen_id = $3, guncellendi = now()
      WHERE id = $1 AND gruplar_surum = $2 RETURNING id`,
    [resimId, surum, kisiId],
  );
  return r !== null;
}

export async function grupAdiTekrariVar(db: Db, adlar: readonly string[]): Promise<boolean> {
  return (await db.tek<{ var: boolean }>(
    'SELECT EXISTS (SELECT 1 FROM unnest($1::text[]) AS a GROUP BY lower(a) HAVING count(*) > 1) AS "var"', [adlar],
  ))!.var;
}

export async function resimGrupKimlikleri(db: Db, resimId: number): Promise<number[]> {
  return (await db.sorgu<{ id: number }>('SELECT id FROM kalite_merkezi_balon_grubu WHERE resim_id = $1', [resimId])).map((r) => r.id);
}

// Listede olmayan grup silinir (üyelik ve atamaları kendiliğinden kalkar); kalanların adı geçici boşaltılır ki ad değişimi (A, B yer değiştirir) çakışmasın.
export async function gruplariHazirla(db: Db, resimId: number, kalanlar: readonly number[]): Promise<void> {
  await db.sorgu('DELETE FROM kalite_merkezi_balon_grubu WHERE resim_id = $1 AND NOT (id = ANY($2::int[]))', [resimId, kalanlar]);
  await db.sorgu(`UPDATE kalite_merkezi_balon_grubu SET ad = '#' || id::text WHERE resim_id = $1`, [resimId]);
}

export async function grupYaz(db: Db, resimId: number, id: number | null, ad: string, nolar: readonly number[], kisiId: number): Promise<number> {
  const grup = id === null
    ? (await db.tek<{ id: number }>('INSERT INTO kalite_merkezi_balon_grubu (resim_id, ad, guncelleyen_id) VALUES ($1, $2, $3) RETURNING id', [resimId, ad, kisiId]))!.id
    : (await db.tek<{ id: number }>('UPDATE kalite_merkezi_balon_grubu SET ad = $2, guncelleyen_id = $3, guncellendi = now() WHERE id = $1 AND resim_id = $4 RETURNING id', [id, ad, kisiId, resimId]))!.id;
  await db.sorgu('DELETE FROM kalite_merkezi_balon_grubu_uye WHERE grup_id = $1', [grup]);
  await db.sorgu(
    `INSERT INTO kalite_merkezi_balon_grubu_uye (grup_id, balon_id) SELECT $1, id FROM kalite_merkezi_balon WHERE resim_id = $2 AND aktif AND no = ANY($3::int[])`,
    [grup, resimId, nolar],
  );
  return grup;
}

export async function atamalariYaz(db: Db, resimId: number, atamalar: readonly { operasyonId: number; grupId: number }[]): Promise<void> {
  await db.sorgu('DELETE FROM kalite_merkezi_balon_grubu_operasyon WHERE resim_id = $1', [resimId]);
  if (atamalar.length === 0) return;
  await db.sorgu(
    `INSERT INTO kalite_merkezi_balon_grubu_operasyon (resim_id, operasyon_id, grup_id) SELECT $1, o, g FROM unnest($2::int[], $3::int[]) AS t(o, g)`,
    [resimId, atamalar.map((a) => a.operasyonId), atamalar.map((a) => a.grupId)],
  );
}

// Revizyon geçişi: kaynak resmin grupları ve atamaları hedef resme kopyalanır; üyelik balon numarasıyla eşlenir (hedef balonlar kopyadır).
export async function gruplariKopyala(db: Db, kaynakResimId: number, hedefResimId: number, kisiId: number): Promise<void> {
  await db.sorgu(
    `WITH yeni AS (
       INSERT INTO kalite_merkezi_balon_grubu (resim_id, ad, guncelleyen_id)
       SELECT $2, ad, $3 FROM kalite_merkezi_balon_grubu WHERE resim_id = $1 RETURNING id, ad)
     INSERT INTO kalite_merkezi_balon_grubu_uye (grup_id, balon_id)
     SELECT y.id, hb.id
       FROM yeni y
       JOIN kalite_merkezi_balon_grubu kg ON kg.resim_id = $1 AND lower(kg.ad) = lower(y.ad)
       JOIN kalite_merkezi_balon_grubu_uye ku ON ku.grup_id = kg.id
       JOIN kalite_merkezi_balon kb ON kb.id = ku.balon_id AND kb.aktif
       JOIN kalite_merkezi_balon hb ON hb.resim_id = $2 AND hb.aktif AND hb.no = kb.no`,
    [kaynakResimId, hedefResimId, kisiId],
  );
  await db.sorgu(
    `INSERT INTO kalite_merkezi_balon_grubu_operasyon (resim_id, operasyon_id, grup_id)
     SELECT $2, ko.operasyon_id, hg.id
       FROM kalite_merkezi_balon_grubu_operasyon ko
       JOIN kalite_merkezi_balon_grubu kg ON kg.id = ko.grup_id
       JOIN kalite_merkezi_balon_grubu hg ON hg.resim_id = $2 AND lower(hg.ad) = lower(kg.ad)
      WHERE ko.resim_id = $1`,
    [kaynakResimId, hedefResimId],
  );
}

// Plan kaydedilince balonların yeri gözden geçirilmiş sayılır (1995 a).
export async function yerKontrolunuKaldir(db: Db, resimId: number): Promise<void> {
  await db.sorgu('UPDATE kalite_merkezi_balon SET yer_kontrol = false WHERE resim_id = $1 AND aktif AND yer_kontrol', [resimId]);
}

export async function balonEkle(db: Db, resimId: number, b: BalonYazimi, kisiId: number): Promise<void> {
  await db.sorgu(
    `INSERT INTO kalite_merkezi_balon (resim_id, no, nominal, tolerans, alt, ust, alet, siklik, kritik, yontem, olcu_aleti_gerekir, tur, sayfa, x, y,
        yazi_kutusu, yer_x, yer_y, yer_kipi, guncelleyen_id)
     VALUES ($1, $2, $3, $4, $5::numeric, $6::numeric, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16::double precision[], $17::double precision,
        $18::double precision, $19, $20)`,
    [resimId, ...balonDegerleri(b), kisiId],
  );
}

// Yalnız balonun yeri değişir (913 a); sürüm tutmazsa (başkası değiştirdi) satır döner.
export async function balonYeriYaz(
  db: Db, id: number, surum: number, yer: readonly [number, number] | null, yerKipi: 'yakin' | 'serit' | null, kisiId: number,
): Promise<boolean> {
  const r = await db.sorgu<{ id: number }>(
    `UPDATE kalite_merkezi_balon SET yer_x = $3::double precision, yer_y = $4::double precision, yer_kipi = $5, yer_kontrol = false, surum = surum + 1,
        guncelleyen_id = $6, guncellendi = now()
      WHERE id = $1 AND surum = $2 AND aktif RETURNING id`,
    [id, surum, yer?.[0] ?? null, yer?.[1] ?? null, yerKipi, kisiId],
  );
  return r.length === 1;
}

// Parçanın etkin resimlerindeki etkin balon numaraları (numune kuralı bunlara bakar).
export async function parcaBalonNolari(db: Db, malzemeNo: number): Promise<number[]> {
  const r = await db.sorgu<{ no: number }>(
    `SELECT DISTINCT b.no FROM kalite_merkezi_balon b JOIN kalite_merkezi_resim r ON r.id = b.resim_id
      WHERE r.malzeme_no = $1 AND r.aktif AND b.aktif`,
    [malzemeNo],
  );
  return r.map((x) => x.no);
}

// Parçanın etkin resimlerindeki ölçüler; kritikler önce gelir, uzun planda formdan düşen onlar olmaz.
export type OlculecekBalon = Pick<BalonSatiri, 'no' | 'nominal' | 'tolerans' | 'alt' | 'ust'> & { tanim: string | null };
export function parcaninOlculecekleri(db: Db, malzemeNo: number, sinir: number): Promise<OlculecekBalon[]> {
  return db.sorgu(
    `SELECT b.no, b.nominal, b.tolerans, b.alt::text AS alt, b.ust::text AS ust, b.tanim
       FROM kalite_merkezi_balon b JOIN kalite_merkezi_resim r ON r.id = b.resim_id
      WHERE r.malzeme_no = $1 AND r.aktif AND r.tur = 'resim' AND b.aktif ORDER BY b.kritik DESC, r.id, b.no LIMIT $2`,
    [malzemeNo, sinir],
  );
}

// GKK künyesi: parçanın etkin resimlerinde kaç ölçü var, kaçı kritik (kritik işaretli ya da CC sınıfı), kaçı anahtar (KK sınıfı).
export async function parcaKarakteristikSayilari(db: Db, malzemeNo: number): Promise<{ toplam: number; kritik: number; anahtar: number }> {
  return (await db.tek<{ toplam: number; kritik: number; anahtar: number }>(
    `SELECT count(*)::int AS toplam, (count(*) FILTER (WHERE b.kritik OR k.sinif = 'CC'))::int AS kritik, (count(*) FILTER (WHERE k.sinif = 'KK'))::int AS anahtar
       FROM kalite_merkezi_balon b JOIN kalite_merkezi_resim r ON r.id = b.resim_id LEFT JOIN kalite_merkezi_karakteristik k ON k.balon_id = b.id
      WHERE r.malzeme_no = $1 AND r.aktif AND r.tur = 'resim' AND b.aktif`, [malzemeNo]))!;
}

// Yeni plan sürümsüz eklenir (aynı anda iki yeni plandan biri çakışır); var olan plan yalnız aynı sürümle güncellenir. Operasyonu
// bilinen plan operasyon kimliğiyle bulunur (OP numarası yeniden dizilse de aynı plan); yazılan op_no operasyonun kayıtlı numarasıdır.
// Yürürlükte rotası olmayan parçada operasyon yoktur: plan eskisi gibi (parça, OP numarası) ile tutulur.
export async function numunePlaniYaz(
  db: Db, g: { malzemeNo: number; opNo: number; operasyon: { id: number; kayitliOpNo: number } | null; kurallar: unknown; surum: number | null; kisiId: number },
): Promise<{ kurallar: unknown; surum: number } | null> {
  const metin = JSON.stringify(g.kurallar);
  if (g.operasyon === null) {
    if (g.surum === null) {
      return db.tek(
        `INSERT INTO kalite_merkezi_numune_plani (malzeme_no, op_no, kurallar, guncelleyen_id) VALUES ($1, $2, $3::jsonb, $4)
         ON CONFLICT (malzeme_no, op_no) DO NOTHING RETURNING kurallar, surum`,
        [g.malzemeNo, g.opNo, metin, g.kisiId],
      );
    }
    return db.tek(
      `UPDATE kalite_merkezi_numune_plani SET kurallar = $3::jsonb, surum = surum + 1, guncelleyen_id = $5, guncellendi = now()
        WHERE malzeme_no = $1 AND op_no = $2 AND surum = $4 RETURNING kurallar, surum`,
      [g.malzemeNo, g.opNo, metin, g.surum, g.kisiId],
    );
  }
  if (g.surum === null) {
    return db.tek(
      // Operasyonu bilinmeyen eski plan aynı kayıtlı numarayı tutuyorsa, kişinin bu operasyona yazdığı plan onun yerini alır.
      `INSERT INTO kalite_merkezi_numune_plani AS p (malzeme_no, op_no, kurallar, guncelleyen_id)
       SELECT $1, $2, $3::jsonb, $4 WHERE NOT EXISTS (SELECT 1 FROM kalite_merkezi_numune_plani WHERE operasyon_id = $5)
       ON CONFLICT (malzeme_no, op_no) DO UPDATE SET kurallar = excluded.kurallar, surum = p.surum + 1, operasyon_id = $5, guncelleyen_id = $4, guncellendi = now()
         WHERE p.operasyon_id IS NULL RETURNING kurallar, surum`,
      [g.malzemeNo, g.operasyon.kayitliOpNo, metin, g.kisiId, g.operasyon.id],
    );
  }
  return db.tek(
    `UPDATE kalite_merkezi_numune_plani SET kurallar = $2::jsonb, surum = surum + 1, guncelleyen_id = $4, guncellendi = now()
      WHERE operasyon_id = $1 AND surum = $3 RETURNING kurallar, surum`,
    [g.operasyon.id, metin, g.surum, g.kisiId],
  );
}

/* ---------------- kapanış maddeleri (1074 a) ---------------- */

// Emir başına numune ve ölçüm sayaçları; numunesi ve ölçümü olmayan emir dönmez.
export function emirOlcumSayaclari(
  db: Db, uretimEmriIdleri: readonly number[],
): Promise<{ uretimEmriId: number; numune: number; kararsiz: number; ret: number; olcum: number; uygunsuzOlcum: number }[]> {
  return db.sorgu(
    `WITH n AS (SELECT n.uretim_emri_id, count(*)::int AS numune, count(*) FILTER (WHERE k.numune_id IS NULL)::int AS kararsiz,
                       count(*) FILTER (WHERE k.karar = 'ret')::int AS ret
                  FROM kalite_merkezi_numune n LEFT JOIN kalite_merkezi_numune_karari k ON k.numune_id = n.id
                 WHERE n.uretim_emri_id = ANY($1::int[]) GROUP BY n.uretim_emri_id),
          o AS (SELECT uretim_emri_id, count(*)::int AS olcum, count(*) FILTER (WHERE NOT uygun)::int AS uygunsuz
                  FROM kalite_merkezi_olcum o WHERE uretim_emri_id = ANY($1::int[]) AND ${SAYILAN('o')} GROUP BY uretim_emri_id)
     SELECT coalesce(n.uretim_emri_id, o.uretim_emri_id) AS "uretimEmriId", coalesce(n.numune, 0) AS numune, coalesce(n.kararsiz, 0) AS kararsiz,
            coalesce(n.ret, 0) AS ret, coalesce(o.olcum, 0) AS olcum, coalesce(o.uygunsuz, 0) AS "uygunsuzOlcum"
       FROM n FULL JOIN o ON o.uretim_emri_id = n.uretim_emri_id`,
    [uretimEmriIdleri],
  );
}

// Kuralı boş olmayan numune planı olan parçalar (boş plan plan sayılmaz).
export async function numunePlaniOlanParcalar(db: Db, malzemeNolar: readonly number[]): Promise<Set<number>> {
  const satirlar = await db.sorgu<{ malzemeNo: number }>(
    `SELECT DISTINCT malzeme_no AS "malzemeNo" FROM kalite_merkezi_numune_plani
      WHERE malzeme_no = ANY($1::int[]) AND jsonb_array_length(kurallar) > 0`,
    [malzemeNolar],
  );
  return new Set(satirlar.map((s) => s.malzemeNo));
}

// Emre kaynak bağıyla ya da emir alanındaki numarayla bağlı, silinmemiş NCR'ler; ayrıca kaynak bağı olmayan ve tanımı emir numarasıyla
// başlayan eski hatalı parça NCR'leri (eskiEmirNo dolu).
export function emreBagliNcrler(
  db: Db, uretimEmriIdleri: readonly number[], emirNolari: readonly string[], hatali: { kaynak: string; onek: string },
): Promise<{ kimlik: string; no: string; durum: string; kaynakEmirId: number | null; emirNo: string | null; eskiEmirNo: string | null }[]> {
  return db.sorgu(
    `WITH b AS (
       SELECT kimlik, govde, jsonb_typeof(govde->'kaynakEmirId') = 'number' AND (govde->>'kaynakEmirId')::numeric = ANY($1::numeric[]) AS bagli,
              CASE WHEN govde->'kaynakEmirId' IS NULL AND govde->>'kaynak' = $3 AND left(govde->>'tanim', length($4)) = $4
                   THEN split_part(substr(govde->>'tanim', length($4) + 1), ' OP ', 1) END AS eski
         FROM kalite_merkezi_belge WHERE koleksiyon = 'ncr' AND govde IS NOT NULL)
     SELECT kimlik, coalesce(nullif(btrim(govde->>'no'), ''), kimlik) AS no, coalesce(govde->>'durum', '') AS durum,
            CASE WHEN bagli THEN (govde->>'kaynakEmirId')::numeric::int END AS "kaynakEmirId",
            nullif(btrim(govde->>'emir'), '') AS "emirNo", CASE WHEN eski = ANY($2::text[]) THEN eski END AS "eskiEmirNo"
       FROM b WHERE bagli OR btrim(govde->>'emir') = ANY($2::text[]) OR eski = ANY($2::text[])`,
    [uretimEmriIdleri, emirNolari, hatali.kaynak, hatali.onek],
  );
}

// Ctrl K NCR araması (1238). İfade göçteki kısmi trigram indeksinin ifadesiyle (20261029130000_kalite_merkezi_arama_indeksi.sql) harfi
// harfine aynıdır; ayrışırsa sorgu indeksi kullanmaz (arama.test.ts EXPLAIN ile denetler). Türkçe harf `public.arama_sade` ile eşlenir
// (göç 20261029125000); ILIKE ve lower veritabanının dil ayarına bağlıdır.
export const NCR_ARAMA_METNI =
  "public.arama_sade(coalesce(govde->>'no', '') || ' ' || coalesce(govde->>'parcaNo', '') || ' ' || coalesce(govde->>'parcaAdi', '') || ' ' || coalesce(govde->>'lot', '') || ' ' || coalesce(govde->>'emir', ''))";

// Metin NCR no'sunda, parça no'sunda, parça adında, lotta ya da emir no'sunda geçer (Türkçe harf ve büyük-küçük duyarsız). No'su tam
// tutan önce, sonra no'su metinle başlayan, sonra en son değişen. Desenler sadeleşmiş ve kaçırılmış gelir (paylasilan/kayit-aramasi.ts).
export function ncrAra(db: Db, a: { sade: string; icindeDeseni: string; basDeseni: string; sinir: number }): Promise<NcrAramaSatiri[]> {
  return db.sorgu<NcrAramaSatiri>(
    `SELECT kimlik, nullif(btrim(govde->>'no'), '') AS no, nullif(btrim(govde->>'parcaNo'), '') AS "parcaNo",
            nullif(btrim(govde->>'parcaAdi'), '') AS "parcaAdi", nullif(btrim(govde->>'durum'), '') AS durum, coalesce(govde->>'arsiv', '') = 'true' AS arsiv
       FROM kalite_merkezi_belge
      WHERE koleksiyon = 'ncr' AND govde IS NOT NULL AND ${NCR_ARAMA_METNI} LIKE $1
      ORDER BY (public.arama_sade(btrim(govde->>'no')) = $2) IS TRUE DESC, (public.arama_sade(btrim(govde->>'no')) LIKE $3) IS TRUE DESC, surum DESC
      LIMIT $4`,
    [a.icindeDeseni, a.sade, a.basDeseni, a.sinir],
  );
}

// ---- Giriş kontrolü (1246) ----------------------------------------------------------------------------------------------------------
// Aynı mal kabul satırına iki karar aynı anda verilmesin: ikincisi birincinin yazdığını görür.
export async function girisKilidi(db: Db, malKabulSatirId: number): Promise<void> {
  await islemKilidiAl(db, 'kalite_merkezi_giris', malKabulSatirId);
}

// 4892: müşteri iadesi satırının uygunsuzluk kaydı.
export const iadeBagiYaz = async (db: Db, b: { malKabulSatirId: number; ncrKimlik: string; kisiId: number }): Promise<void> => {
  await db.sorgu('INSERT INTO kalite_merkezi_iade_bagi (mal_kabul_satiri_id, ncr_kimlik, kisi_id) VALUES ($1, $2, $3)', [b.malKabulSatirId, b.ncrKimlik, b.kisiId]);
};
export const iadeBaglari = (db: Db, satirIdler: readonly number[]): Promise<{ malKabulSatirId: number; ncrKimlik: string }[]> =>
  db.sorgu('SELECT mal_kabul_satiri_id::int AS "malKabulSatirId", ncr_kimlik AS "ncrKimlik" FROM kalite_merkezi_iade_bagi WHERE mal_kabul_satiri_id = ANY($1::bigint[]) ORDER BY 1', [satirIdler]);
// Kaydı kabulde açılmamış iadenin bağı kararın kendisidir.
export const ncrninIadeSatirlari = async (db: Db, ncrKimlik: string): Promise<number[]> => (await db.sorgu<{ id: number }>(
  `SELECT mal_kabul_satiri_id::int AS id FROM kalite_merkezi_iade_bagi WHERE ncr_kimlik = $1
    UNION SELECT mal_kabul_satiri_id::int FROM kalite_merkezi_iade_karari WHERE ncr_kimlik = $1 ORDER BY 1`, [ncrKimlik])).map((x) => x.id);
// Verilen kaynaktan açık uygunsuzluklar; parça nosu boş olan ya da verilen koda uyanlar, yenisi önde.
export const acikKaynakliNcrler = (db: Db, kaynak: string, kapali: string, parcaNo: string | null): Promise<{ kimlik: string; govde: Record<string, unknown> }[]> => db.sorgu(
  `SELECT kimlik, govde FROM kalite_merkezi_belge
    WHERE koleksiyon = 'ncr' AND govde IS NOT NULL AND coalesce(govde->>'arsiv', '') <> 'true' AND btrim(coalesce(govde->>'kaynak', '')) = $1 AND btrim(coalesce(govde->>'durum', '')) <> $2
      AND upper(btrim(coalesce(govde->>'parcaNo', ''))) IN ('', upper(btrim(coalesce($3::text, ''))))
    ORDER BY govde->>'tarih' DESC NULLS LAST, surum DESC LIMIT 50`, [kaynak, kapali, parcaNo]);
export interface IadeKarariHam extends IadeKararSatiri { id: number; malKabulSatirId: number; ncrKimlik: string; ncrNo: string; kisiId: number; zaman: string }
export const iadeKararlari = (db: Db, satirIdler: readonly number[]): Promise<IadeKarariHam[]> => satirIdler.length === 0 ? Promise.resolve([]) : db.sorgu(
  `SELECT id::int AS id, mal_kabul_satiri_id::int AS "malKabulSatirId", asama, karar, miktar::text AS miktar, saglam_miktar::text AS saglam, hatali_miktar::text AS hatali,
          irsaliye_no AS "irsaliyeNo", ncr_kimlik AS "ncrKimlik", ncr_no AS "ncrNo", aciklama AS "not", kisi_id AS "kisiId", ${zamanMetni('zaman')} AS zaman
     FROM kalite_merkezi_iade_karari WHERE mal_kabul_satiri_id = ANY($1::bigint[]) ORDER BY id`, [[...satirIdler]]);
export const iadeKarariYaz = async (db: Db, k: IadeKararSatiri & { malKabulSatirId: number; ncrKimlik: string; ncrNo: string; kisiId: number }): Promise<void> => {
  await db.sorgu(
    `INSERT INTO kalite_merkezi_iade_karari (mal_kabul_satiri_id, asama, karar, miktar, saglam_miktar, hatali_miktar, irsaliye_no, ncr_kimlik, ncr_no, aciklama, kisi_id)
     VALUES ($1, $2, $3, $4::numeric, $5::numeric, $6::numeric, $7, $8, $9, $10, $11)`,
    [k.malKabulSatirId, k.asama, k.karar, k.miktar, k.saglam, k.hatali, k.irsaliyeNo, k.ncrKimlik, k.ncrNo, k.not, k.kisiId]);
};
export const kayitlar = (db: Db, koleksiyon: string, kimlikler: readonly string[]): Promise<{ kimlik: string; govde: Record<string, unknown>; surum: number }[]> =>
  db.sorgu('SELECT kimlik, govde, surum FROM kalite_merkezi_belge WHERE koleksiyon = $1 AND kimlik = ANY($2::text[]) AND govde IS NOT NULL', [koleksiyon, kimlikler]);

export interface GirisKarariSatiri {
  malKabulSatirId: number; asama: 'gkk' | 'karar'; kabulMiktar: string | null; hataliMiktar: string | null; karar: 'kabul' | 'sartli_kabul' | 'red' | null;
  ncrNo: string | null; aciklama: string | null; kisiId: number; zaman: string; gkkNo: string | null; kontrol: unknown; yenisiBeklenir: boolean | null;
}
const GIRIS_KARARI_SECIMI = `SELECT mal_kabul_satiri_id::int AS "malKabulSatirId", asama, kabul_miktar::text AS "kabulMiktar", hatali_miktar::text AS "hataliMiktar",
  karar, ncr_no AS "ncrNo", aciklama, kisi_id AS "kisiId", ${zamanMetni('zaman')} AS zaman, gkk_no AS "gkkNo", kontrol, yenisi_beklenir AS "yenisiBeklenir" FROM kalite_merkezi_giris_karari`;

export function girisKararlari(db: Db, malKabulSatirIdleri: readonly number[]): Promise<GirisKarariSatiri[]> {
  return db.sorgu(`${GIRIS_KARARI_SECIMI} WHERE mal_kabul_satiri_id = ANY($1::bigint[]) ORDER BY id`, [[...malKabulSatirIdleri]]);
}

// Aynı kartın aynı kalite ve standarttaki, tamamı kabul edilmiş son kontrolü; sahte parça sınırları oradan hazır gelir.
export const sonKabulEdilenDogrulama = (db: Db, kart: { id: number; kalite: string | null; standart: string | null }): Promise<{ gkkNo: string | null; kontrol: unknown } | null> => db.tek(
  `SELECT gkk_no AS "gkkNo", kontrol FROM kalite_merkezi_giris_karari
    WHERE asama = 'gkk' AND hatali_miktar = 0 AND kontrol->'dogrulama'->'kart' = $1::jsonb ORDER BY zaman DESC, id DESC LIMIT 1`, [JSON.stringify(kart)]);

// GKK'sı hatalı miktar veren ve kalite kararı henüz verilmemiş (iadede: karar bekleyen ya da yeniden işlenen adedi kalan) satırlar.
export async function kararBekleyenGirisler(db: Db): Promise<number[]> {
  const l = await db.sorgu<{ id: number }>(
    `SELECT g.mal_kabul_satiri_id::int AS id FROM kalite_merkezi_giris_karari g
      WHERE g.asama = 'gkk' AND g.hatali_miktar > 0
        AND NOT EXISTS (SELECT 1 FROM kalite_merkezi_giris_karari k WHERE k.mal_kabul_satiri_id = g.mal_kabul_satiri_id AND k.asama = 'karar')
        AND NOT EXISTS (
          SELECT 1 FROM kalite_merkezi_iade_karari i WHERE i.mal_kabul_satiri_id = g.mal_kabul_satiri_id
          HAVING sum(COALESCE(i.miktar, 0)) - sum(COALESCE(i.hatali_miktar, 0)) = g.hatali_miktar
             AND sum(CASE WHEN i.karar = 'yeniden_isle' THEN i.miktar ELSE 0 END) = sum(COALESCE(i.saglam_miktar + i.hatali_miktar, 0)))
      ORDER BY g.id`,
  );
  return l.map((r) => r.id);
}

// 3117: GKK'sı gün aralığında verilmiş satırlar, en yeni GKK üstte. Gün tesis saatindedir (oturumun TimeZone ayarı, cekirdek/db.ts).
export async function gkkVerilenGirisler(db: Db, a: { baslangic: string; bitis: string; sinir: number }): Promise<number[]> {
  const l = await db.sorgu<{ id: number }>(
    `SELECT mal_kabul_satiri_id::int AS id FROM kalite_merkezi_giris_karari
      WHERE asama = 'gkk' AND zaman::date BETWEEN $1::date AND $2::date
      ORDER BY zaman DESC, id DESC LIMIT $3`,
    [a.baslangic, a.bitis, a.sinir],
  );
  return l.map((r) => r.id);
}

export async function girisKarariYaz(db: Db, k: {
  malKabulSatirId: number; asama: 'gkk' | 'karar'; kabulMiktar: string | null; hataliMiktar: string | null; karar: 'kabul' | 'sartli_kabul' | 'red' | null;
  ncrKimlik: string | null; ncrNo: string | null; aciklama: string | null; kisiId: number; gkkNo?: string | null; kontrol?: unknown; yenisiBeklenir?: boolean | null;
}): Promise<void> {
  await db.sorgu(
    `INSERT INTO kalite_merkezi_giris_karari (mal_kabul_satiri_id, asama, kabul_miktar, hatali_miktar, karar, ncr_kimlik, ncr_no, aciklama, kisi_id, gkk_no, kontrol, yenisi_beklenir)
     VALUES ($1, $2, $3::numeric, $4::numeric, $5, $6, $7, $8, $9, $10, $11::jsonb, $12)`,
    [k.malKabulSatirId, k.asama, k.kabulMiktar, k.hataliMiktar, k.karar, k.ncrKimlik, k.ncrNo, k.aciklama, k.kisiId, k.gkkNo ?? null,
      k.kontrol === undefined || k.kontrol === null ? null : JSON.stringify(k.kontrol), k.yenisiBeklenir ?? null],
  );
}

// ---- Hatalı parça incelemesi (4694) ----
export interface HataliIncelemeSatiri { sira: number; kokNeden: HataliKokNedeni | null; bulgu: string | null; olcumler: unknown; kisiId: number; zaman: string }
// İncelemesi okunacak kayıt. ust: kısmi kararla ayrıldığı kayıt; onun yalnız ayrılma anına dek yazılanları ayrılanın da incelemesidir.
export interface IncelemeKaynagi { kayitId: number; ust: { kayitId: number; kadar: string | null } | null }
const kaynakDegerleri = (k: IncelemeKaynagi): [number, number | null, string | null] => [k.kayitId, k.ust?.kayitId ?? null, k.ust?.kadar ?? null];
const KAYNAKTAN = '(hatali_kaydi_id = $1::int OR (hatali_kaydi_id = $2::int AND ($3::timestamptz IS NULL OR zaman <= $3::timestamptz)))';

export function hataliIncelemeleri(db: Db, k: IncelemeKaynagi): Promise<HataliIncelemeSatiri[]> {
  return db.sorgu(
    `SELECT sira, kok_neden AS "kokNeden", bulgu, olcumler, kisi_id AS "kisiId", ${zamanMetni('zaman')} AS zaman
       FROM kalite_merkezi_hatali_inceleme WHERE ${KAYNAKTAN} ORDER BY sira`, kaynakDegerleri(k));
}

// Her kaynak için en az bir inceleme var mı; cevap kaynakların sırasıyladır.
export async function incelenenHatalilar(db: Db, kaynaklar: readonly IncelemeKaynagi[]): Promise<boolean[]> {
  if (kaynaklar.length === 0) return [];
  const l = await db.sorgu<{ incelendi: boolean }>(
    `SELECT EXISTS (SELECT 1 FROM kalite_merkezi_hatali_inceleme i
                     WHERE i.hatali_kaydi_id = k.id OR (i.hatali_kaydi_id = k.ust AND (k.kadar IS NULL OR i.zaman <= k.kadar))) AS incelendi
       FROM unnest($1::int[], $2::int[], $3::timestamptz[]) WITH ORDINALITY AS k(id, ust, kadar, sira) ORDER BY k.sira`,
    [kaynaklar.map((k) => k.kayitId), kaynaklar.map((k) => k.ust?.kayitId ?? null), kaynaklar.map((k) => k.ust?.kadar ?? null)]);
  return l.map((r) => r.incelendi);
}

// Sıra beklenen değilse ya da aynı anda başkası yazdıysa satır yazılmaz (false): önceki kaydedişin üstüne görmeden yazılmaz. Ayrılan kaydın
// sırası, birlikte okunduğu üst kayıttakinin devamıdır.
export async function hataliIncelemeYaz(
  db: Db, y: { kaynak: IncelemeKaynagi; beklenenSira: number; kokNeden: string | null; bulgu: string | null; olcumler: unknown; kisiId: number },
): Promise<boolean> {
  return (await db.tek(
    `INSERT INTO kalite_merkezi_hatali_inceleme (hatali_kaydi_id, sira, kok_neden, bulgu, olcumler, kisi_id)
     SELECT $1::int, $4::int + 1, $5::text, $6::text, $7::jsonb, $8::int
      WHERE (SELECT COALESCE(max(sira), 0) FROM kalite_merkezi_hatali_inceleme WHERE ${KAYNAKTAN}) = $4::int
     ON CONFLICT (hatali_kaydi_id, sira) DO NOTHING RETURNING id`,
    [...kaynakDegerleri(y.kaynak), y.beklenenSira, y.kokNeden, y.bulgu, JSON.stringify(y.olcumler), y.kisiId],
  )) !== null;
}

export async function gkkNoVarMi(db: Db, no: string): Promise<boolean> {
  const satir = await db.tek<{ var: boolean }>('SELECT EXISTS (SELECT 1 FROM kalite_merkezi_giris_karari WHERE gkk_no = $1) AS var', [no]);
  return satir?.var ?? false;
}

// Arşivdeki silinmiş malzeme kartlarının bu modüldeki izi (2114c); malzemeler kablolamadan okur.
export async function malzemeKartiIzleri(db: Db, kartlar: readonly MalzemeKartiAnahtari[]): Promise<MalzemeKartiIzi[]> {
  if (kartlar.length === 0) return [];
  return db.sorgu<MalzemeKartiIzi>(
    `WITH k AS (SELECT * FROM unnest($1::int[], $2::text[], $3::text[]) AS k(no, kod, kimlik))
     SELECT k.no, 'Numune planı' AS kayit, 'kesin' AS tur, count(*)::int AS adet, NULL::text AS ornek
       FROM k JOIN kalite_merkezi_numune_plani t ON t.malzeme_no = k.no GROUP BY k.no
      UNION ALL
     SELECT k.no, 'Kalite resmi' AS kayit, 'kesin' AS tur, count(*)::int AS adet, min(t.id)::text AS ornek
       FROM k JOIN kalite_merkezi_resim t ON t.malzeme_no = k.no GROUP BY k.no
      UNION ALL
     SELECT k.no, 'Kalite belgesi' AS kayit, 'olasi' AS tur, count(*)::int AS adet, min(t.koleksiyon || '/' || t.kimlik) AS ornek
       FROM k JOIN kalite_merkezi_belge t ON jsonb_path_exists(t.govde, $4::jsonpath, jsonb_build_object('no', k.no, 'kod', k.kod, 'kimlik', k.kimlik)) GROUP BY k.no
      UNION ALL
     SELECT k.no, 'Numune planı kuralı' AS kayit, 'olasi' AS tur, count(*)::int AS adet, NULL::text AS ornek
       FROM k JOIN kalite_merkezi_numune_plani t ON jsonb_path_exists(t.kurallar, $4::jsonpath, jsonb_build_object('no', k.no, 'kod', k.kod, 'kimlik', k.kimlik)) GROUP BY k.no`,
    [...malzemeKartiIzParametreleri(kartlar), MALZEME_KARTI_IZ_YOLU],
  );
}

// 3998-4: kontrol planı yayın defteri. Revizyon parça başına artar; ekleme parçanın en son revizyonunu okuyup bir artırır (eşzamanlı
// yayında birincil anahtar ikinciyi reddeder, ikinci kayıt sessizce üstüne yazılmaz).
export interface KontrolPlaniYayinSatiri {
  malzemeNo: number; revizyon: number; resimId: number; kontrolTablosuSurum: number; yayinlayanKisiId: number; yayin: string; icerik: unknown;
}
const YAYIN_SUTUNLARI = `malzeme_no AS "malzemeNo", revizyon, resim_id AS "resimId", kontrol_tablosu_surum AS "kontrolTablosuSurum",
  yayinlayan_kisi_id AS "yayinlayanKisiId", ${zamanMetni('yayin')} AS yayin, icerik`;

export function resimlerinSonYayinlari(db: Db, resimIdleri: readonly number[]): Promise<KontrolPlaniYayinSatiri[]> {
  if (resimIdleri.length === 0) return Promise.resolve([]);
  return db.sorgu(
    `SELECT DISTINCT ON (resim_id) ${YAYIN_SUTUNLARI} FROM kalite_merkezi_kontrol_plani_yayin
      WHERE resim_id = ANY($1::int[]) ORDER BY resim_id, revizyon DESC`,
    [resimIdleri],
  );
}

export function parcaninKontrolPlaniYayinlari(db: Db, malzemeNo: number): Promise<Omit<KontrolPlaniYayinSatiri, 'icerik'>[]> {
  return db.sorgu(
    `SELECT malzeme_no AS "malzemeNo", revizyon, resim_id AS "resimId", kontrol_tablosu_surum AS "kontrolTablosuSurum",
            yayinlayan_kisi_id AS "yayinlayanKisiId", ${zamanMetni('yayin')} AS yayin
       FROM kalite_merkezi_kontrol_plani_yayin WHERE malzeme_no = $1 ORDER BY revizyon DESC`,
    [malzemeNo],
  );
}

export async function kontrolPlaniYayinIcerigi(db: Db, malzemeNo: number, revizyon: number): Promise<KontrolPlaniIcerigi> {
  const y = await db.tek<{ icerik: KontrolPlaniIcerigi }>('SELECT icerik FROM kalite_merkezi_kontrol_plani_yayin WHERE malzeme_no = $1 AND revizyon = $2', [malzemeNo, revizyon]);
  if (y === null) throw new Error(`Kontrol planı yayını okunamadı: ${String(malzemeNo)} Rev ${String(revizyon)}`);
  return y.icerik;
}

export async function sonrakiYayinRevizyonu(db: Db, malzemeNo: number): Promise<number> {
  const r = await db.tek<{ n: number }>('SELECT coalesce(max(revizyon), 0)::int + 1 AS n FROM kalite_merkezi_kontrol_plani_yayin WHERE malzeme_no = $1', [malzemeNo]);
  return r!.n;
}

export async function kontrolPlaniYayinEkle(
  db: Db, y: { malzemeNo: number; revizyon: number; resimId: number; kontrolTablosuSurum: number; kisiId: number; icerik: unknown },
): Promise<void> {
  await db.sorgu(
    `INSERT INTO kalite_merkezi_kontrol_plani_yayin (malzeme_no, revizyon, resim_id, kontrol_tablosu_surum, yayinlayan_kisi_id, icerik)
     VALUES ($1, $2, $3, $4, $5, $6::jsonb)`,
    [y.malzemeNo, y.revizyon, y.resimId, y.kontrolTablosuSurum, y.kisiId, JSON.stringify(y.icerik)],
  );
}

// Yayın resim satırını kilitler: aynı resmin eşzamanlı tablo yazımı yayından sonra sırasını bekler.
export function resmiKilitle(db: Db, resimId: number): Promise<{ id: number } | null> {
  return db.tek('SELECT id FROM kalite_merkezi_resim WHERE id = $1 FOR UPDATE', [resimId]);
}

// 4184-3: Çizim Merkezi revizyonunun dosyasındaki (belge + özet) etkin kontrol planı balonları; yeri olanlar, resim başına sırayla.
export interface CizimBalonuSatiri { resimId: number; resimAdi: string; sayfa: number; no: number; x: number; y: number; kritik: boolean }
export function cizimdekiBalonlar(db: Db, belgeId: number, ozet: string): Promise<CizimBalonuSatiri[]> {
  return db.sorgu<CizimBalonuSatiri>(
    `SELECT r.id AS "resimId", r.ad AS "resimAdi", b.sayfa, b.no, b.x, b.y, b.kritik
       FROM kalite_merkezi_balon b JOIN kalite_merkezi_resim r ON r.id = b.resim_id
      WHERE r.merkez_belge_id = $1 AND r.ozet = $2 AND r.aktif AND b.aktif
        AND b.sayfa IS NOT NULL AND b.x IS NOT NULL AND b.y IS NOT NULL
      ORDER BY r.id, b.no`,
    [belgeId, ozet],
  );
}
export const lotOlcumBasi = async (db: Db, isEmriId: number, parti: number): Promise<string | null> =>
  (await db.tek<{ an: string | null }>(`SELECT to_json(min(o.zaman)) #>> '{}' AS an FROM kalite_merkezi_olcum o WHERE o.is_emri_id = $1 AND o.parti = $2 AND ${SAYILAN('o')}`, [isEmriId, parti]))?.an ?? null;

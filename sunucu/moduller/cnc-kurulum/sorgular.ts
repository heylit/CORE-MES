import type { Db } from '#cekirdek/db.ts';
import { EMIR_ANAHTARI, EMIR_ANLIK_ONEKI, IS_EMRI_ANLIK_ONEKI, KISI_EMRI_ONEKI } from '#paylasilan/sozlesme/cnc-kurulum.ts';
import type { Kayit, TezgahAyari } from '#paylasilan/sozlesme/cnc-kurulum.ts';
import { KURULUM_ADIMI } from './kurallar.ts';
import type { ModelHedefSutunu, ModelSatiri, TezgahAyarSatiri } from './kurallar.ts';
import { MALZEME_KARTI_IZ_YOLU, malzemeKartiIzParametreleri, type MalzemeKartiAnahtari, type MalzemeKartiIzi } from '#paylasilan/malzeme-karti-izi.ts';

// CNC kurulum kayıt deposunun SQL'i. Sürüm tek sayaçtan gelir.

const SUTUNLAR = 'anahtar, bicim, deger, surum';

// Emirlerin saklanan kurulumları (EMIR_ANLIK_ONEKI) çerçeveye gitmez: yalnız emir seçme komutu okur.
export async function kayitlar(db: Db): Promise<Kayit[]> {
  return db.sorgu<Kayit>(`SELECT ${SUTUNLAR} FROM cnc_kurulum_kayit WHERE left(anahtar, length($1::text)) <> $1::text ORDER BY anahtar`, [EMIR_ANLIK_ONEKI]);
}

export async function kayitGetir(db: Db, anahtar: string): Promise<Kayit | null> {
  return db.tek<Kayit>(`SELECT ${SUTUNLAR} FROM cnc_kurulum_kayit WHERE anahtar = $1`, [anahtar]);
}

// Yazmadan önce satırı kilitler: aynı kayda eşzamanlı iki yazma sürüm denetiminden sırayla geçer. Kayıt yoksa ilk yazmayı
// birincil anahtar ayırır (eşzamanlı ikinci INSERT çakışma hatası verir).
export async function surumKilitle(db: Db, anahtar: string): Promise<number | null> {
  return (await db.tek<{ surum: number }>('SELECT surum FROM cnc_kurulum_kayit WHERE anahtar = $1 FOR UPDATE', [anahtar]))?.surum ?? null;
}

export async function kayitEkle(db: Db, g: { anahtar: string; bicim: string; deger: unknown; kisiId: number }): Promise<Kayit | null> {
  return db.tek<Kayit>(
    `INSERT INTO cnc_kurulum_kayit (anahtar, bicim, deger, surum, guncelleyen_kisi_id)
     VALUES ($1, $2, $3::jsonb, nextval('cnc_kurulum_surum'), $4)
     ON CONFLICT (anahtar) DO NOTHING
     RETURNING ${SUTUNLAR}`,
    [g.anahtar, g.bicim, JSON.stringify(g.deger), g.kisiId],
  );
}

export async function kayitGuncelle(db: Db, g: { anahtar: string; bicim: string; deger: unknown; kisiId: number }): Promise<Kayit | null> {
  return db.tek<Kayit>(
    `UPDATE cnc_kurulum_kayit
        SET bicim = $2, deger = $3::jsonb, surum = nextval('cnc_kurulum_surum'), guncelleyen_kisi_id = $4, guncellendi = now()
      WHERE anahtar = $1
      RETURNING ${SUTUNLAR}`,
    [g.anahtar, g.bicim, JSON.stringify(g.deger), g.kisiId],
  );
}

// Eski ortak kurulumun iş emrine taşınması: sürüm korunur, o iş emrini açık tutan ekran yazmaya devam eder.
export async function kayitTasi(db: Db, g: { anahtar: string; deger: unknown; surum: number; kisiId: number }): Promise<void> {
  await db.sorgu(
    `INSERT INTO cnc_kurulum_kayit (anahtar, bicim, deger, surum, guncelleyen_kisi_id) VALUES ($1, 'json', $2::jsonb, $3, $4)
     ON CONFLICT (anahtar) DO UPDATE
        SET bicim = EXCLUDED.bicim, deger = EXCLUDED.deger, surum = EXCLUDED.surum, guncelleyen_kisi_id = EXCLUDED.guncelleyen_kisi_id, guncellendi = now()`,
    [g.anahtar, JSON.stringify(g.deger), g.surum, g.kisiId],
  );
}

// Kaydın eski bir sürümündeki değeri; geçmişte kalmadıysa (son 50 sürüm) null.
export async function eskiDeger(db: Db, anahtar: string, surum: number): Promise<unknown> {
  return (await db.tek<{ deger: unknown }>(
    'SELECT deger FROM cnc_kurulum_kayit_gecmisi WHERE anahtar = $1 AND surum = $2 ORDER BY id DESC LIMIT 1', [anahtar, surum]))?.deger ?? null;
}

export async function kayitSil(db: Db, anahtar: string): Promise<boolean> {
  return (await db.sorgu<{ anahtar: string }>('DELETE FROM cnc_kurulum_kayit WHERE anahtar = $1 RETURNING anahtar', [anahtar])).length > 0;
}

// Zaman ISO metni olarak döner (sürücü Date nesnesine çevirmesin).
const ISO = (sutun: string): string => `to_json(${sutun}) #>> '{}'`;

// Hazırlık onay defteri: yalnız eklenir. Olay onay anında seçili iş emriyle ve üst emriyle yazılır (seçim yoksa ikisi de boş).
export async function hazirlikOlaylariEkle(
  db: Db, olaylar: readonly { adim: string; olay: string; imza: string | null }[], secim: { isEmriId: number; uretimEmriId: number } | null, kisiId: number,
): Promise<void> {
  if (olaylar.length === 0) return;
  await db.sorgu(
    `INSERT INTO cnc_kurulum_hazirlik_olayi (adim, olay, imza, emir_id, is_emri_id, kisi_id)
     SELECT o.adim, o.olay, o.imza, $4, $5, $6 FROM unnest($1::text[], $2::text[], $3::text[]) WITH ORDINALITY AS o (adim, olay, imza, sira)
      ORDER BY o.sira`,
    [olaylar.map((o) => o.adim), olaylar.map((o) => o.olay), olaylar.map((o) => o.imza), secim?.uretimEmriId ?? null, secim?.isEmriId ?? null, kisiId],
  );
}

export interface HazirlikSatiri { adim: string; olay: 'onay' | 'tamam'; imza: string | null; kisiId: number; zaman: string }

// İş emrinin her hazırlık adımının son olayı; son olayı geri alma olan adım gelmez. İş emri yoksa seçimsiz verilen onaylar
// (266 a öncesinin emir düzeyindeki onayları ikisine de girmez).
export async function hazirlikSonOnaylari(db: Db, isEmriId: number | null): Promise<HazirlikSatiri[]> {
  return db.sorgu<HazirlikSatiri>(
    `SELECT adim, olay, imza, kisi_id AS "kisiId", ${ISO('zaman')} AS zaman FROM (
       SELECT DISTINCT ON (adim) adim, olay, imza, kisi_id, zaman FROM cnc_kurulum_hazirlik_olayi
        WHERE (CASE WHEN $1::int IS NULL THEN is_emri_id IS NULL AND emir_id IS NULL ELSE is_emri_id = $1::int END) AND adim <> $2
        ORDER BY adim, id DESC
     ) s WHERE olay <> 'geri' ORDER BY zaman, adim`,
    [isEmriId, KURULUM_ADIMI],
  );
}

// İş emrinin son "kurulum tamam" kaydı.
export async function kurulumSonu(db: Db, isEmriId: number): Promise<{ imza: string | null; kisiId: number; zaman: string } | null> {
  return db.tek(
    `SELECT imza, kisi_id AS "kisiId", ${ISO('zaman')} AS zaman FROM cnc_kurulum_hazirlik_olayi
      WHERE is_emri_id = $1 AND adim = $2 ORDER BY id DESC LIMIT 1`,
    [isEmriId, KURULUM_ADIMI],
  );
}

// İş emirlerinin hazırlık özeti ("kurulum tamam" hazırlık sayılmaz): hiç olayı olan iş emirleri ve her birinin son onay adımındaki
// son olayı (tamam ya da geri alma).
export async function isEmriHazirlikOzetleri(
  db: Db, isEmriIdleri: readonly number[], sonOnayAdimi: string,
): Promise<{ isEmriId: number; sonOlay: string | null; zaman: string | null }[]> {
  if (isEmriIdleri.length === 0) return [];
  return db.sorgu(
    `SELECT e.is_emri_id AS "isEmriId", s.olay AS "sonOlay", ${ISO('s.zaman')} AS zaman
       FROM (SELECT DISTINCT is_emri_id FROM cnc_kurulum_hazirlik_olayi WHERE is_emri_id = ANY($1::int[]) AND adim <> $3) e
       LEFT JOIN LATERAL (SELECT olay, zaman FROM cnc_kurulum_hazirlik_olayi o
                           WHERE o.is_emri_id = e.is_emri_id AND o.adim = $2 ORDER BY o.id DESC LIMIT 1) s ON true`,
    [isEmriIdleri, sonOnayAdimi, KURULUM_ADIMI],
  );
}

// Kurulumda seçilmiş iş emirleri: kurulumu saklanan ya da hazırlık defterinde kaydı olan ve kişilerin şu an seçili tuttuğu. Kişinin
// etkin olup olmadığına çağıran bakar (kisiId null: kişiye bağlı değil). Kişiye ayrılmadan önceki ortak seçim de sayılır; 266 a
// öncesi biçimi (uretimEmriId alanı yok) üretim emri kimliği taşır, sayılmaz.
export async function secilmisIsEmirleri(db: Db, isEmriIdleri: readonly number[]): Promise<{ id: number; kisiId: number | null }[]> {
  if (isEmriIdleri.length === 0) return [];
  return db.sorgu<{ id: number; kisiId: number | null }>(
    `SELECT i.id, NULL::int AS "kisiId" FROM unnest($1::int[]) AS i(id)
      WHERE EXISTS (SELECT 1 FROM cnc_kurulum_kayit k WHERE k.anahtar IN ($2::text || i.id::text, $2::text || i.id::text || '.secim'))
         OR EXISTS (SELECT 1 FROM cnc_kurulum_kayit k WHERE k.anahtar = $3::text AND k.deger ? 'uretimEmriId' AND NOT k.deger ? 'ayri' AND k.deger->>'id' = i.id::text)
         OR EXISTS (SELECT 1 FROM cnc_kurulum_hazirlik_olayi o WHERE o.is_emri_id = i.id)
      UNION ALL
     SELECT (k.deger->>'id')::int, substr(k.anahtar, length($4::text) + 1)::int FROM cnc_kurulum_kayit k
      WHERE left(k.anahtar, length($4::text)) = $4::text AND k.deger->>'id' = ANY($1::int[]::text[])`,
    [isEmriIdleri, IS_EMRI_ANLIK_ONEKI, EMIR_ANAHTARI, KISI_EMRI_ONEKI],
  );
}

// ---- Takım ömrü (295 a).

export interface TakimYukuSatiri {
  istasyonId: number; cep: number; takimKimligi: string; takimAd: string;
  parcaBasiDk: number | null; omurDk: number | null; omurAdet: number | null;
}

// İstasyonun magazini kurulumla yeniden yazılır: yükü olmayan cep düşer. Hedef (ömür) aynı takımda korunur.
export async function takimYukleriniYaz(
  db: Db, istasyonId: number, yukler: readonly { cep: number; takimKimligi: string; takimAd: string; parcaBasiDk: number | null }[], kisiId: number,
): Promise<void> {
  await db.sorgu(
    `DELETE FROM cnc_kurulum_takim_yuku y WHERE y.istasyon_id = $1
        AND NOT EXISTS (SELECT 1 FROM unnest($2::smallint[], $3::text[]) AS g (cep, kimlik) WHERE g.cep = y.cep AND g.kimlik = y.takim_kimligi)`,
    [istasyonId, yukler.map((y) => y.cep), yukler.map((y) => y.takimKimligi)],
  );
  if (yukler.length === 0) return;
  await db.sorgu(
    `INSERT INTO cnc_kurulum_takim_yuku (istasyon_id, cep, takim_kimligi, takim_ad, parca_basi_dk, guncelleyen_kisi_id)
     SELECT $1, g.cep, g.kimlik, g.ad, g.sure, $6 FROM unnest($2::smallint[], $3::text[], $4::text[], $5::numeric[]) AS g (cep, kimlik, ad, sure)
     ON CONFLICT (istasyon_id, cep) DO UPDATE
        SET takim_ad = EXCLUDED.takim_ad, parca_basi_dk = EXCLUDED.parca_basi_dk, guncelleyen_kisi_id = EXCLUDED.guncelleyen_kisi_id, guncellendi = now()`,
    [istasyonId, yukler.map((y) => y.cep), yukler.map((y) => y.takimKimligi), yukler.map((y) => y.takimAd), yukler.map((y) => y.parcaBasiDk), kisiId],
  );
}

const YUK_SUTUNLARI = `istasyon_id AS "istasyonId", cep, takim_kimligi AS "takimKimligi", takim_ad AS "takimAd",
  parca_basi_dk::float8 AS "parcaBasiDk", omur_dk::float8 AS "omurDk", omur_adet AS "omurAdet"`;

export async function istasyonTakimYukleri(db: Db, istasyonIdler: readonly number[]): Promise<TakimYukuSatiri[]> {
  if (istasyonIdler.length === 0) return [];
  return db.sorgu<TakimYukuSatiri>(
    `SELECT ${YUK_SUTUNLARI} FROM cnc_kurulum_takim_yuku WHERE istasyon_id = ANY($1::int[]) ORDER BY istasyon_id, cep`, [istasyonIdler],
  );
}

export async function takimOlaylariEkle(
  db: Db, olaylar: readonly { istasyonId: number; cep: number; takimKimligi: string; tur: 'sayim' | 'degisim' | 'duzeltme'; dk: number; adet: number }[],
  kaynak: { uretimEmriId: number | null; isEmriId: number | null; neden: string | null; kisiId: number },
): Promise<void> {
  if (olaylar.length === 0) return;
  await db.sorgu(
    `INSERT INTO cnc_kurulum_takim_olayi (istasyon_id, cep, takim_kimligi, tur, dk, adet, uretim_emri_id, is_emri_id, neden, kisi_id)
     SELECT g.istasyon, g.cep, g.kimlik, g.tur, g.dk, g.adet, $7, $8, $9, $10
       FROM unnest($1::int[], $2::smallint[], $3::text[], $4::text[], $5::numeric[], $6::numeric[]) AS g (istasyon, cep, kimlik, tur, dk, adet)`,
    [olaylar.map((o) => o.istasyonId), olaylar.map((o) => o.cep), olaylar.map((o) => o.takimKimligi), olaylar.map((o) => o.tur),
      olaylar.map((o) => o.dk), olaylar.map((o) => o.adet), kaynak.uretimEmriId, kaynak.isEmriId, kaynak.neden, kaynak.kisiId],
  );
}

// Takımın son değişimden (yoksa ilk olaydan) bu yana kullanımı; istasyon ve cep başına, yalnız o anki yükün takımı.
export async function takimKullanimlari(db: Db, istasyonIdler: readonly number[]): Promise<{ istasyonId: number; cep: number; dk: number; adet: number }[]> {
  if (istasyonIdler.length === 0) return [];
  return db.sorgu(
    `SELECT y.istasyon_id AS "istasyonId", y.cep, coalesce(sum(o.dk), 0)::float8 AS dk, coalesce(sum(o.adet), 0)::float8 AS adet
       FROM cnc_kurulum_takim_yuku y
       LEFT JOIN cnc_kurulum_takim_olayi o
         ON o.istasyon_id = y.istasyon_id AND o.cep = y.cep AND o.takim_kimligi = y.takim_kimligi AND o.tur <> 'degisim'
        AND o.id > coalesce((SELECT max(d.id) FROM cnc_kurulum_takim_olayi d
                              WHERE d.istasyon_id = y.istasyon_id AND d.cep = y.cep AND d.takim_kimligi = y.takim_kimligi AND d.tur = 'degisim'), 0)
      WHERE y.istasyon_id = ANY($1::int[])
      GROUP BY y.istasyon_id, y.cep
      ORDER BY y.istasyon_id, y.cep`,
    [istasyonIdler],
  );
}

// ---- Tezgâh ayarı (1091 a, 1139 b): makine başına bir satır.
const TEZGAH_SUTUNLARI = `makine_id AS "makineId", tur, kontrol, konik, cep_sayisi AS "cepSayisi", devir, is_mili_devri AS "isMiliDevri",
  canli_takim AS "canliTakim", canli_devir AS "canliDevir", elle, model_turu AS "modelTuru", surum`;

// Seçilmiş 3B görünümü olan makinelerin model türü (2100-1 a); ayarı ya da seçimi olmayan makine listede yoktur.
export async function makineModelTurleri(db: Db, makineIdleri: readonly number[]): Promise<{ makineId: number; modelTuru: string }[]> {
  return db.sorgu<{ makineId: number; modelTuru: string }>(
    `SELECT makine_id AS "makineId", model_turu AS "modelTuru" FROM cnc_kurulum_tezgah
      WHERE makine_id = ANY($1::int[]) AND model_turu IS NOT NULL ORDER BY makine_id`,
    [makineIdleri],
  );
}

export async function tezgahAyarlari(db: Db): Promise<TezgahAyarSatiri[]> {
  return db.sorgu<TezgahAyarSatiri>(`SELECT ${TEZGAH_SUTUNLARI} FROM cnc_kurulum_tezgah ORDER BY makine_id`);
}

// Sürüm 0 ayarı olmayan makineyi bekler: satır varsa yazılmaz. Öteki sürüm satırdakiyle aynı değilse yazılmaz (null döner).
export async function tezgahAyariYaz(db: Db, makineId: number, a: TezgahAyari, beklenenSurum: number, kisiId: number): Promise<TezgahAyarSatiri | null> {
  return db.tek<TezgahAyarSatiri>(
    `INSERT INTO cnc_kurulum_tezgah AS t
       (makine_id, tur, kontrol, konik, cep_sayisi, devir, is_mili_devri, canli_takim, canli_devir, elle, model_turu, guncelleyen_kisi_id)
     SELECT $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12 WHERE $13::int = 0 OR EXISTS (SELECT 1 FROM cnc_kurulum_tezgah WHERE makine_id = $1)
     ON CONFLICT (makine_id) DO UPDATE SET tur = EXCLUDED.tur, kontrol = EXCLUDED.kontrol, konik = EXCLUDED.konik, cep_sayisi = EXCLUDED.cep_sayisi,
       devir = EXCLUDED.devir, is_mili_devri = EXCLUDED.is_mili_devri, canli_takim = EXCLUDED.canli_takim, canli_devir = EXCLUDED.canli_devir,
       elle = EXCLUDED.elle, model_turu = EXCLUDED.model_turu, guncelleyen_kisi_id = EXCLUDED.guncelleyen_kisi_id, guncellendi = now(), surum = t.surum + 1
       WHERE t.surum = $13
     RETURNING ${TEZGAH_SUTUNLARI}`,
    [makineId, a.tur, a.kontrol, a.konik, a.cepSayisi, a.devir, a.isMiliDevri, a.canliTakim, a.canliDevir, a.elle, a.modelTuru, kisiId, beklenenSurum],
  );
}

// ---- 3B model bağı (1212 a): hedef (makine ya da aparat) başına bir satır; belge bağı Çizim Merkezi'ndedir (hedef kimliği satırın id'si).
const MODEL_SUTUNLARI = `id, makine_id AS "makineId", aparat_anahtari AS "aparatAnahtari", surum`;
const hedefKosulu = (h: ModelHedefSutunu): [string, number | string] =>
  (h.makineId !== null ? ['makine_id = $1', h.makineId] : ['aparat_anahtari = $1', h.aparatAnahtari ?? '']);

export async function modelSatirlari(db: Db): Promise<ModelSatiri[]> {
  return db.sorgu<ModelSatiri>(`SELECT ${MODEL_SUTUNLARI} FROM cnc_kurulum_model ORDER BY id`);
}

export async function modelSatiri(db: Db, id: number): Promise<ModelSatiri | null> {
  return db.tek<ModelSatiri>(`SELECT ${MODEL_SUTUNLARI} FROM cnc_kurulum_model WHERE id = $1`, [id]);
}

export async function modelSatiriKilitle(db: Db, h: ModelHedefSutunu): Promise<ModelSatiri | null> {
  const [kosul, deger] = hedefKosulu(h);
  return db.tek<ModelSatiri>(`SELECT ${MODEL_SUTUNLARI} FROM cnc_kurulum_model WHERE ${kosul} FOR UPDATE`, [deger]);
}

// Aynı anda açılan ikinci satır yazılmaz (null döner): çağıran sürüm çakışması sayar.
export async function modelSatiriAc(db: Db, h: ModelHedefSutunu, kisiId: number): Promise<ModelSatiri | null> {
  return db.tek<ModelSatiri>(
    `INSERT INTO cnc_kurulum_model (makine_id, aparat_anahtari, guncelleyen_kisi_id) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING RETURNING ${MODEL_SUTUNLARI}`,
    [h.makineId, h.aparatAnahtari, kisiId],
  );
}

export async function modelSurumuIlerlet(db: Db, id: number, kisiId: number): Promise<ModelSatiri | null> {
  return db.tek<ModelSatiri>(
    `UPDATE cnc_kurulum_model SET surum = surum + 1, guncelleyen_kisi_id = $2, guncellendi = now() WHERE id = $1 RETURNING ${MODEL_SUTUNLARI}`,
    [id, kisiId],
  );
}

// Kayıt geçmişi (CNC-7 a). Bir sürümün yerine gelen değer: sonraki geçmiş satırı, yoksa güncel kayıt. Değişen üst alanlar burada
// çıkarılır; değerler sunucudan çıkmaz.
export interface GecmisSatiri {
  surum: number; yazanId: number; yazildi: string; degistirenId: number | null; degisti: string; alanlar: string[] | null;
}
export async function kayitGecmisi(db: Db, anahtar: string, sinir: number): Promise<GecmisSatiri[]> {
  return db.sorgu<GecmisSatiri>(
    `SELECT g.surum::int AS surum, g.yazan_kisi_id AS "yazanId", ${ISO('g.yazildi')} AS yazildi, g.degistiren_kisi_id AS "degistirenId",
            ${ISO('g.degisti')} AS degisti,
            CASE WHEN g.degistiren_kisi_id IS NULL OR jsonb_typeof(g.deger) <> 'object' OR jsonb_typeof(n.deger) IS DISTINCT FROM 'object' THEN NULL
                 ELSE ARRAY(SELECT a FROM (SELECT jsonb_object_keys(g.deger) AS a UNION SELECT jsonb_object_keys(n.deger)) t
                            WHERE g.deger -> a IS DISTINCT FROM n.deger -> a ORDER BY a) END AS alanlar
       FROM (SELECT *, lead(deger) OVER (ORDER BY id) AS sonraki, lead(id) OVER (ORDER BY id) AS sonraki_id
               FROM cnc_kurulum_kayit_gecmisi WHERE anahtar = $1) g
       LEFT JOIN cnc_kurulum_kayit k ON k.anahtar = $1
       CROSS JOIN LATERAL (SELECT CASE WHEN g.sonraki_id IS NULL THEN k.deger ELSE g.sonraki END AS deger) n
      ORDER BY g.id DESC LIMIT $2`,
    [anahtar, sinir],
  );
}

export async function gecmisAnahtarlari(db: Db): Promise<{ anahtar: string; surumSayisi: number; son: string }[]> {
  return db.sorgu(
    `SELECT anahtar, count(*)::int AS "surumSayisi", ${ISO('max(degisti)')} AS son FROM cnc_kurulum_kayit_gecmisi
      GROUP BY anahtar ORDER BY max(degisti) DESC, anahtar`,
  );
}

export async function kayitUstBilgisi(db: Db, anahtar: string): Promise<{ surum: number; yazanId: number; yazildi: string } | null> {
  return db.tek(
    `SELECT surum::int AS surum, guncelleyen_kisi_id AS "yazanId", ${ISO('guncellendi')} AS yazildi FROM cnc_kurulum_kayit WHERE anahtar = $1`,
    [anahtar],
  );
}

// Arşivdeki silinmiş malzeme kartlarının bu modüldeki izi (2114c); malzemeler kablolamadan okur.
export async function malzemeKartiIzleri(db: Db, kartlar: readonly MalzemeKartiAnahtari[]): Promise<MalzemeKartiIzi[]> {
  if (kartlar.length === 0) return [];
  return db.sorgu<MalzemeKartiIzi>(
    `WITH k AS (SELECT * FROM unnest($1::int[], $2::text[], $3::text[]) AS k(no, kod, kimlik))
     SELECT k.no, 'Kurulum kaydı' AS kayit, 'olasi' AS tur, count(*)::int AS adet, min(t.anahtar)::text AS ornek
       FROM k JOIN cnc_kurulum_kayit t ON jsonb_path_exists(t.deger, $4::jsonpath, jsonb_build_object('no', k.no, 'kod', k.kod, 'kimlik', k.kimlik)) GROUP BY k.no`,
    [...malzemeKartiIzParametreleri(kartlar), MALZEME_KARTI_IZ_YOLU],
  );
}

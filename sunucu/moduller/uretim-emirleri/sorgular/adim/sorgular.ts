import type { Db } from '#cekirdek/db.ts';
import type { TalimatAsamasi } from '#paylasilan/sozlesme/talimat-asamasi.ts';
import { ISO, KALDIRILMAMIS, TERMINAL_IS_EMRI } from '../ortak/sorgular.ts';

export interface AdimSatiri {
  id: number;
  sira: number;
  ad: string;
  aciklama: string | null;
  asama: TalimatAsamasi;
  zorunlu: boolean;
  kontrol: unknown;
  tamam: boolean;
  tamamlayanId: number | null;
  tamamlanma: string | null;
  isEmriId: number | null;
  kanitOlcum: number | null;
  kanitSecim: string | null;
  kanitFoto: string | null;
}

export async function adimEkle(
  db: Db, emirId: number, sira: number, ad: string, aciklama: string | null, isEmriId: number | null = null, asama: TalimatAsamasi = 'uretim',
  kontrol: object | null = null, zorunlu = false,
): Promise<void> {
  await db.sorgu(
    'INSERT INTO emir_adimi (emir_id, sira, ad, aciklama, is_emri_id, asama, kontrol, zorunlu) VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8)',
    [emirId, sira, ad, aciklama, isEmriId, asama, kontrol === null ? null : JSON.stringify(kontrol), zorunlu],
  );
}

// 4633: iş emrinin kaldırılmamış maddeleri (kimlik, sıra, ad); terminal medyası talimat adımıyla bunlardan eşlenir.
export function isEmriMaddeleri(db: Db, isEmriId: number): Promise<{ id: number; sira: number; ad: string }[]> {
  return db.sorgu<{ id: number; sira: number; ad: string }>(
    `SELECT a.id, a.sira, a.ad FROM emir_adimi a WHERE a.is_emri_id = $1 AND ${KALDIRILMAMIS('a')} ORDER BY a.sira`,
    [isEmriId],
  );
}

// Verilen iş emrinin, verilmezse terminalin sıradaki iş emrinin maddeleri.
const TALIMAT_IS_EMRI = (emir: string, isEmri: string) => `COALESCE(${isEmri}::int, ${TERMINAL_IS_EMRI(emir)})`;

// Güncel durum son olaydan türer; geri alınmış adımda tamamlayan ve zaman yoktur.
export function adimlariGetir(db: Db, emirId: number, isEmriId: number | null = null): Promise<AdimSatiri[]> {
  return db.sorgu<AdimSatiri>(
    `SELECT a.id, a.sira, a.ad, a.aciklama, a.asama, a.zorunlu, a.kontrol, COALESCE(o.olay = 'tamamla', false) AS tamam,
            CASE WHEN o.olay = 'tamamla' THEN o.kisi_id END AS "tamamlayanId",
            CASE WHEN o.olay = 'tamamla' THEN ${ISO('o.zaman')} END AS tamamlanma,
            a.is_emri_id AS "isEmriId", k.olcum::float8 AS "kanitOlcum", k.secim AS "kanitSecim", k.foto_ozet AS "kanitFoto"
       FROM emir_adimi a
       LEFT JOIN LATERAL (SELECT id, olay, kisi_id, zaman FROM emir_adimi_olayi WHERE adim_id = a.id ORDER BY id DESC LIMIT 1) o ON true
       LEFT JOIN emir_adimi_kaniti k ON k.olay_id = o.id AND o.olay = 'tamamla'
      WHERE a.emir_id = $1 AND a.is_emri_id IS NOT DISTINCT FROM ${TALIMAT_IS_EMRI('$1', '$2')} AND ${KALDIRILMAMIS('a')} ORDER BY a.sira`,
    [emirId, isEmriId],
  );
}

// Hazırlık matrisinin "Talimat" maddesi (2227-1): iş emrine kopyalanmış ön hazırlık ve hazırlık adımları ile son olayı tamamla olanlar.
export interface TalimatSayisi { isEmriId: number; toplam: number; tamam: number }
export function talimatHazirlikSayilari(db: Db, isEmriIdleri: readonly number[]): Promise<TalimatSayisi[]> {
  return db.sorgu<TalimatSayisi>(
    `SELECT a.is_emri_id AS "isEmriId", count(*)::int AS toplam, count(*) FILTER (WHERE o.olay = 'tamamla')::int AS tamam
       FROM emir_adimi a
       LEFT JOIN LATERAL (SELECT olay FROM emir_adimi_olayi WHERE adim_id = a.id ORDER BY id DESC LIMIT 1) o ON true
      WHERE a.is_emri_id = ANY($1::int[]) AND a.asama IN ('on_hazirlik', 'hazirlik') AND ${KALDIRILMAMIS('a')} GROUP BY a.is_emri_id`,
    [[...isEmriIdleri]],
  );
}

export async function adimEmirdeVarMi(db: Db, emirId: number, adimId: number, isEmriId: number | null = null): Promise<boolean> {
  return (await db.tek(
    `SELECT 1 AS var FROM emir_adimi a WHERE a.id = $1 AND a.emir_id = $2 AND a.is_emri_id IS NOT DISTINCT FROM ${TALIMAT_IS_EMRI('$2', '$3')} AND ${KALDIRILMAMIS('a')}`, [adimId, emirId, isEmriId],
  )) !== null;
}

// Emrin kaldırılmamış maddesinin iş emri; madde bu emirde yoksa boş döner.
export function maddeninIsEmri(db: Db, emirId: number, adimId: number): Promise<{ isEmriId: number | null } | null> {
  return db.tek(`SELECT a.is_emri_id AS "isEmriId" FROM emir_adimi a WHERE a.id = $1 AND a.emir_id = $2 AND ${KALDIRILMAMIS('a')}`, [adimId, emirId]);
}

export async function adimOlayiEkle(db: Db, adimId: number, kisiId: number, olay: 'tamamla' | 'geri-al', an: string): Promise<number> {
  const satir = await db.tek<{ id: number }>(
    'INSERT INTO emir_adimi_olayi (adim_id, kisi_id, olay, zaman) VALUES ($1, $2, $3, $4::timestamptz) RETURNING id', [adimId, kisiId, olay, an],
  );
  if (satir === null) throw new Error('Adım olayı yazılamadı.');
  return satir.id;
}

export function adimKanitiEkle(db: Db, olayId: number, k: { olcum: number | null; secim: string | null; foto: string | null }): Promise<unknown> {
  return db.sorgu('INSERT INTO emir_adimi_kaniti (olay_id, olcum, secim, foto_ozet) VALUES ($1, $2, $3, $4)', [olayId, k.olcum, k.secim, k.foto]);
}

// Notun anahtarı ürün + OP + adım sırasıdır (2098-9 a); rotasız emirde iş emri yoktur, anahtar da yoktur. Rotadan gelen adımda OP,
// numarası değil operasyonun kalıcı kimliğidir (3250 b): OP numarası rotada yeniden dizilse de not aynı operasyonda kalır.
export interface NotAnahtari { malzemeNo: number; opNo: number; operasyonId: number | null }
export function notAnahtari(db: Db, isEmriId: number): Promise<(NotAnahtari & { talimatSurumu: number | null }) | null> {
  return db.tek<NotAnahtari & { talimatSurumu: number | null }>(
    `SELECT e.malzeme_no AS "malzemeNo", ie.op_no AS "opNo", ie.operasyon_id AS "operasyonId", ie.talimat_surumu AS "talimatSurumu"
       FROM uretim_emirleri_is_emri ie JOIN uretim_emri e ON e.id = ie.uretim_emri_id
      WHERE ie.id = $1 AND e.malzeme_no IS NOT NULL`, [isEmriId],
  );
}

// İş emrinin rota operasyonunun gizli kimliği (3250 b): rotadan gelmeyen ya da kimliği eşleşmemiş adımda null.
// statuRevizyonId: rota emre yeniden uygulanmadan önce sayılmış parçanın revizyonu; degerRevizyonId: adımın değerlerinin geldiği revizyon. Boşsa
// ikisi de emrin revizyonudur.
export function isEmriOperasyonlari(db: Db, isEmriIdleri: readonly number[]): Promise<{ isEmriId: number; operasyonId: number | null; statuRevizyonId: number | null; degerRevizyonId: number | null; sira: number }[]> {
  return db.sorgu(
    'SELECT id AS "isEmriId", operasyon_id AS "operasyonId", statu_revizyonu_id AS "statuRevizyonId", deger_revizyonu_id AS "degerRevizyonId", sira FROM uretim_emirleri_is_emri WHERE id = ANY($1::int[])',
    [[...isEmriIdleri]]);
}
export async function statuRevizyonuYaz(db: Db, isEmriIdleri: readonly number[], revizyonId: number | null): Promise<void> {
  if (isEmriIdleri.length === 0) return;
  await db.sorgu('UPDATE uretim_emirleri_is_emri SET statu_revizyonu_id = $2 WHERE id = ANY($1::int[]) AND statu_revizyonu_id IS DISTINCT FROM $2', [[...isEmriIdleri], revizyonId]);
}
// Dolu olan değişmez: adımın değerleri ilk atlandığı revizyondandır.
export async function degerRevizyonuKoru(db: Db, isEmriIdleri: readonly number[], revizyonId: number): Promise<void> {
  if (isEmriIdleri.length === 0) return;
  await db.sorgu('UPDATE uretim_emirleri_is_emri SET deger_revizyonu_id = $2 WHERE id = ANY($1::int[]) AND deger_revizyonu_id IS NULL', [[...isEmriIdleri], revizyonId]);
}
// Stokta adımın hâline girmiş parça: net sağlam sayım; fason adımda sayım yoktur, dönen sağlam. Katılmış kolun aynı operasyonda girdiği parça da
// bu emrindir: kol ileride çalışıp katıldıysa emrin adımı daha beklerken parçası o hâldedir. koldan: katılmış kolun en son girdiği rota adımındaki
// parçası; sonraki adımı orada bekler.
export function girilmisParcalar(db: Db, isEmriIdleri: readonly number[]): Promise<{ isEmriId: number; adet: number; koldan: number }[]> {
  return db.sorgu(
    `WITH RECURSIVE a AS (SELECT id, uretim_emri_id, op_no, operasyon_id FROM uretim_emirleri_is_emri WHERE id = ANY($1::int[])),
       k AS (SELECT u.uretim_emri_id AS ana_id, e.id FROM (SELECT DISTINCT uretim_emri_id FROM a) u JOIN uretim_emri e ON e.birlestigi_emir_id = u.uretim_emri_id
             UNION SELECT k.ana_id, e.id FROM uretim_emri e JOIN k ON e.birlestigi_emir_id = k.id),
       g AS (SELECT i.id, i.uretim_emri_id, i.op_no, i.operasyon_id, i.sira, i.tur,
                    COALESCE((SELECT sum(s.adet) FROM uretim_sayimi s WHERE s.is_emri_id = i.id AND s.tur = 'saglam'), 0)
                      + COALESCE((SELECT sum(f.adet) FROM uretim_emirleri_fason_hareketi f WHERE f.is_emri_id = i.id AND f.yon = 'donus'), 0) AS adet
               FROM uretim_emirleri_is_emri i WHERE i.id IN (SELECT id FROM a) OR i.uretim_emri_id IN (SELECT id FROM k)),
       kg AS (SELECT k.ana_id, g.op_no, g.operasyon_id, g.adet, g.sira = max(g.sira) OVER (PARTITION BY g.uretim_emri_id) AS son
                FROM k JOIN g ON g.uretim_emri_id = k.id WHERE g.adet > 0 AND g.tur = 'rota')
     SELECT a.id AS "isEmriId", (g.adet + COALESCE(sum(kg.adet), 0))::float8 AS adet, COALESCE(sum(kg.adet) FILTER (WHERE kg.son), 0)::float8 AS koldan
       FROM a JOIN g ON g.id = a.id
       LEFT JOIN kg ON kg.ana_id = a.uretim_emri_id AND (kg.operasyon_id = a.operasyon_id OR (a.operasyon_id IS NULL AND kg.operasyon_id IS NULL AND kg.op_no = a.op_no))
      GROUP BY a.id, g.adet`, [[...isEmriIdleri]]);
}

export function adimNotuEkle(db: Db, g: NotAnahtari & { emirId: number; sira: number; kisiId: number; metin: string; an: string }): Promise<unknown> {
  return db.sorgu(
    `INSERT INTO emir_adim_notu (emir_id, malzeme_no, op_no, operasyon_id, adim_sira, kisi_id, metin, zaman) VALUES ($1, $2, $3, $4, $5, $6, $7, $8::timestamptz)`,
    [g.emirId, g.malzemeNo, g.opNo, g.operasyonId, g.sira, g.kisiId, g.metin, g.an],
  );
}

export interface AdimNotuSatiri { sira: number; buEmir: boolean; metin: string; kisiId: number; zaman: string; emirId: number }
// Her sıra için başka emirdeki son not ve bu emirdeki son not.
export function adimNotlari(db: Db, emirId: number, a: NotAnahtari, siralar: readonly number[]): Promise<AdimNotuSatiri[]> {
  return db.sorgu<AdimNotuSatiri>(
    `SELECT DISTINCT ON (n.adim_sira, n.emir_id = $1) n.adim_sira AS sira, n.emir_id = $1 AS "buEmir", n.metin, n.kisi_id AS "kisiId",
            ${ISO('n.zaman')} AS zaman, n.emir_id AS "emirId"
       FROM emir_adim_notu n
      WHERE (CASE WHEN $5::int IS NULL THEN n.malzeme_no = $2 AND n.op_no = $3 ELSE n.operasyon_id = $5 END) AND n.adim_sira = ANY($4::int[])
      ORDER BY n.adim_sira, n.emir_id = $1, n.id DESC`,
    [emirId, a.malzemeNo, a.opNo, [...siralar], a.operasyonId],
  );
}

// 3338-4 a: atlanan zorunlu talimatlar. Adımlar bu emrin ve aynı iş emrinin değilse boş döner (çağıran reddeder).
export function atlananAdimlar(db: Db, emirId: number, adimIdler: readonly number[]): Promise<{ id: number; ad: string; isEmriId: number | null }[]> {
  return db.sorgu(
    'SELECT id, ad, is_emri_id AS "isEmriId" FROM emir_adimi WHERE emir_id = $1 AND id = ANY($2::int[]) ORDER BY sira',
    [emirId, [...adimIdler]],
  );
}
export async function talimatAtlamaEkle(db: Db, isEmriId: number, kisiId: number, eylem: 'baslat' | 'bitir', maddeler: readonly string[]): Promise<number> {
  const r = await db.tek<{ id: number }>(
    'INSERT INTO emir_adimi_talimat_atlama (is_emri_id, kisi_id, eylem, maddeler) VALUES ($1, $2, $3, $4::text[]) RETURNING id',
    [isEmriId, kisiId, eylem, [...maddeler]],
  );
  return r!.id;
}
export interface TalimatAtlamaSatiri { isEmriId: number; kisiId: number; eylem: 'baslat' | 'bitir'; maddeler: string[]; zaman: string }
export function talimatAtlamalari(db: Db, isEmriIdleri: readonly number[]): Promise<TalimatAtlamaSatiri[]> {
  return db.sorgu<TalimatAtlamaSatiri>(
    `SELECT is_emri_id AS "isEmriId", kisi_id AS "kisiId", eylem, maddeler, ${ISO('zaman')} AS zaman
       FROM emir_adimi_talimat_atlama WHERE is_emri_id = ANY($1::int[]) ORDER BY id`,
    [[...isEmriIdleri]],
  );
}

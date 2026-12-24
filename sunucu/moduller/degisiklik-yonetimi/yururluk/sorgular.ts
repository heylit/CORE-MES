import type { Db } from '#cekirdek/db.ts';
import type { Dilim } from '#cekirdek/liste.ts';
import { zamanMetni } from '#cekirdek/zaman.ts';
import { ACIK_YURURLUK_HALLERI, type OgeTuru, type YururlukDegiseni, type YururlukKaydiHali, type YururlukKipi, type YururlukTuru } from '#paylasilan/sozlesme/degisiklik-yonetimi.ts';

// 4952: yürürlük kaydının SQL'i. Kaydın içeriğini tetikleyici korur; burada yalnız hâli ilerler.

const ACIK = `k.hal IN (${ACIK_YURURLUK_HALLERI.map((h) => `'${h}'`).join(', ')})`;
const ONAY_BEKLEYEN_TALEP = "t.durum = 'musteri_onayi_bekliyor'";

export interface YururlukKaydi {
  id: number; tur: YururlukTuru; hal: YururlukKaydiHali; kip: YururlukKipi; eskiEtiket: string | null; etiket: string; alanKisiId: number; zaman: string;
  onaySayisi: number | null; reddedenKisiId: number | null; retZamani: string | null; malzemeIdleri: number[]; yururluktekiler: number[];
  // Yalnız hâlâ müşteri onayı bekleyen talepler: onayı gelen ya da kapanan talep listeden düşer.
  musteriOnayi: { id: number; no: string }[];
}
const SECIM = `k.id, k.tur, k.hal, k.kip, k.eski_etiket AS "eskiEtiket", k.etiket, k.alan_kisi_id AS "alanKisiId", ${zamanMetni('k.zaman')} AS zaman,
  CASE WHEN k.kip = 'uyar' THEN (SELECT count(*)::int FROM degisiklik_yonetimi_kurul_imzasi i WHERE i.yururluk_kaydi_id = k.id AND i.karar = 'onay') END AS "onaySayisi",
  r.kisi_id AS "reddedenKisiId", ${zamanMetni('r.zaman')} AS "retZamani",
  ARRAY(SELECT p.malzeme_id FROM degisiklik_yonetimi_yururluk_parcasi p WHERE p.kayit_id = k.id ORDER BY p.id) AS "malzemeIdleri",
  ARRAY(SELECT p.malzeme_id FROM degisiklik_yonetimi_yururluk_parcasi p WHERE p.kayit_id = k.id AND p.yerine_zamani IS NULL ORDER BY p.id) AS yururluktekiler,
  (SELECT COALESCE(jsonb_agg(jsonb_build_object('id', t.id, 'no', t.no) ORDER BY t.id), '[]') FROM degisiklik_yonetimi_yururluk_musteri_onayi b
    JOIN degisiklik_yonetimi_talep t ON t.id = b.talep_id WHERE b.kayit_id = k.id AND ${ONAY_BEKLEYEN_TALEP}) AS "musteriOnayi"`;
const KAYNAK = `degisiklik_yonetimi_yururluk_kaydi k
  LEFT JOIN degisiklik_yonetimi_kurul_imzasi r ON r.yururluk_kaydi_id = k.id AND r.karar = 'ret'`;

export async function kayitSayilari(db: Db): Promise<{ toplam: number; acikSayisi: number; enEskiAcik: string | null }> {
  const satir = await db.tek<{ toplam: number; acikSayisi: number; enEskiAcik: string | null }>(
    `SELECT count(*)::int AS toplam, count(*) FILTER (WHERE ${ACIK})::int AS "acikSayisi", ${zamanMetni(`min(k.zaman) FILTER (WHERE ${ACIK})`)} AS "enEskiAcik"
       FROM degisiklik_yonetimi_yururluk_kaydi k`,
  );
  if (satir === null) throw new Error('Yürürlük kayıtları sayılamadı.');
  return satir;
}

// İş isteyenler önce ve eskiden yeniye, ötekiler yeniden eskiye.
export function kayitListesi(db: Db, dilim: Dilim): Promise<YururlukKaydi[]> {
  return db.sorgu<YururlukKaydi>(
    `SELECT ${SECIM} FROM ${KAYNAK} ORDER BY ${ACIK} DESC, CASE WHEN ${ACIK} THEN k.zaman END, k.zaman DESC, k.id DESC LIMIT $1 OFFSET $2`,
    [dilim.sinir, dilim.atla],
  );
}

export const acikKayitlar = (db: Db): Promise<YururlukKaydi[]> => db.sorgu<YururlukKaydi>(`SELECT ${SECIM} FROM ${KAYNAK} WHERE ${ACIK} ORDER BY k.id`);

export const kayitGetir = (db: Db, id: number): Promise<YururlukKaydi | null> => db.tek<YururlukKaydi>(`SELECT ${SECIM} FROM ${KAYNAK} WHERE k.id = $1`, [id]);

export interface YururlukIcerigi {
  degisenler: YururlukDegiseni[]; degisenToplam: number; emirId: number | null; emirNo: string | null;
  kabulEdenKisiId: number | null; kabulZamani: string | null; kabulGerekcesi: string | null;
}
export async function kayitIcerigi(db: Db, id: number): Promise<YururlukIcerigi> {
  const satir = await db.tek<YururlukIcerigi>(
    `SELECT k.degisenler, k.degisen_toplam AS "degisenToplam", e.id AS "emirId", e.no AS "emirNo", k.kabul_eden_kisi_id AS "kabulEdenKisiId",
            ${zamanMetni('k.kabul_zamani')} AS "kabulZamani", k.kabul_gerekcesi AS "kabulGerekcesi"
       FROM degisiklik_yonetimi_yururluk_kaydi k LEFT JOIN degisiklik_yonetimi_emir e ON e.id = k.emir_id WHERE k.id = $1`,
    [id],
  );
  if (satir === null) throw new Error(`Yürürlük kaydı okunamadı: ${String(id)}`);
  return satir;
}

// Komut satırı kilitler, sonra okur: aynı kayda gelen iki imza sırayla işlenir.
export async function kayitKilitle(db: Db, id: number): Promise<YururlukKaydi | null> {
  return (await db.tek('SELECT 1 FROM degisiklik_yonetimi_yururluk_kaydi WHERE id = $1 FOR UPDATE', [id])) === null ? null : kayitGetir(db, id);
}

export interface RevizyonAnahtari { ogeTuru: OgeTuru; revizyonId: number; revizyonSurumu: number | null }

// Bu revizyonla daha önce kayda girmiş parçalar: yeniden yürürlüğe almak ikinci kayıt açmaz.
export async function kayitliParcalar(db: Db, r: RevizyonAnahtari, malzemeIdleri: readonly number[]): Promise<number[]> {
  return (await db.sorgu<{ malzemeId: number }>(
    `SELECT malzeme_id AS "malzemeId" FROM degisiklik_yonetimi_yururluk_parcasi
      WHERE oge_turu = $1 AND revizyon_id = $2 AND revizyon_surumu IS NOT DISTINCT FROM $3 AND malzeme_id = ANY($4::int[])`,
    [r.ogeTuru, r.revizyonId, r.revizyonSurumu, malzemeIdleri],
  )).map((x) => x.malzemeId);
}

export function musteriOnayiBekleyenTalepler(db: Db, malzemeIdleri: readonly number[]): Promise<{ id: number; no: string }[]> {
  return db.sorgu<{ id: number; no: string }>(
    `SELECT t.id, t.no FROM degisiklik_yonetimi_talep t
      WHERE ${ONAY_BEKLEYEN_TALEP} AND EXISTS (SELECT 1 FROM degisiklik_yonetimi_talep_kalemi x WHERE x.talep_id = t.id AND x.malzeme_id = ANY($1::int[]))
      ORDER BY t.id`,
    [malzemeIdleri],
  );
}

export async function kayitEkle(db: Db, k: {
  tur: YururlukTuru; eskiEtiket: string | null; etiket: string; kip: YururlukKipi; hal: YururlukKaydiHali; kisiId: number;
  degisenler: readonly YururlukDegiseni[]; degisenToplam: number; musteriTalepleri: readonly number[]; revizyon: RevizyonAnahtari; malzemeIdleri: readonly number[];
}): Promise<number> {
  const satir = await db.tek<{ id: number }>(
    `INSERT INTO degisiklik_yonetimi_yururluk_kaydi (tur, eski_etiket, etiket, kip, hal, alan_kisi_id, degisenler, degisen_toplam)
     VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8) RETURNING id`,
    [k.tur, k.eskiEtiket, k.etiket, k.kip, k.hal, k.kisiId, JSON.stringify(k.degisenler), k.degisenToplam],
  );
  if (satir === null) throw new Error('Yürürlük kaydı yazılamadı.');
  await db.sorgu(
    `INSERT INTO degisiklik_yonetimi_yururluk_parcasi (kayit_id, malzeme_id, oge_turu, revizyon_id, revizyon_surumu)
     SELECT $1, m.id, $3, $4, $5 FROM unnest($2::int[]) WITH ORDINALITY AS m(id, sira) ORDER BY m.sira`,
    [satir.id, k.malzemeIdleri, k.revizyon.ogeTuru, k.revizyon.revizyonId, k.revizyon.revizyonSurumu],
  );
  await db.sorgu('INSERT INTO degisiklik_yonetimi_yururluk_musteri_onayi (kayit_id, talep_id) SELECT $1, unnest($2::int[])', [satir.id, k.musteriTalepleri]);
  return satir.id;
}

// Yürürlükten inen revizyonun parçaları işaretlenir, yürürlüğe girenin işareti kalkar; ardından reddedilmiş kayıtların hâli parçalarına uyar.
// Sürümlenen türde (girenSurum) giren kayıt inenIdler'de de durur: öteki sürümleri iner. Kayıtlar önce kilitlenir: o sırada yazılan ret ve
// kabul bitince hâl okunur, sonra gelen imza da parçanın yeni hâlini görür.
export async function yururlukteOlaniYaz(
  db: Db, g: { ogeTuru: OgeTuru; girenId: number | null; girenSurum?: number | null; inenIdler: readonly number[]; malzemeIdleri: readonly number[] },
): Promise<void> {
  const giren = '(p.revizyon_id IS NOT DISTINCT FROM $2::int AND p.revizyon_surumu IS NOT DISTINCT FROM $5::int)';
  const degerler = [g.ogeTuru, g.girenId, g.inenIdler, g.malzemeIdleri, g.girenSurum ?? null];
  await db.sorgu(
    `SELECT 1 FROM degisiklik_yonetimi_yururluk_kaydi k
      WHERE EXISTS (SELECT 1 FROM degisiklik_yonetimi_yururluk_parcasi p
                     WHERE p.kayit_id = k.id AND p.oge_turu = $1 AND (${giren} OR p.revizyon_id = ANY($3::int[])) AND p.malzeme_id = ANY($4::int[]))
      ORDER BY k.id FOR UPDATE`,
    degerler,
  );
  const etkilenen = (await db.sorgu<{ kayitId: number }>(
    `UPDATE degisiklik_yonetimi_yururluk_parcasi p SET yerine_zamani = CASE WHEN ${giren} THEN NULL ELSE now() END
      WHERE p.oge_turu = $1 AND p.malzeme_id = ANY($4::int[])
        AND CASE WHEN ${giren} THEN p.yerine_zamani IS NOT NULL ELSE p.revizyon_id = ANY($3::int[]) AND p.yerine_zamani IS NULL END
      RETURNING p.kayit_id AS "kayitId"`,
    degerler,
  )).map((x) => x.kayitId);
  if (etkilenen.length === 0) return;
  await db.sorgu(
    `UPDATE degisiklik_yonetimi_yururluk_kaydi k SET hal = y.hal
       FROM (SELECT p.kayit_id, CASE WHEN bool_and(p.yerine_zamani IS NOT NULL) THEN 'yerine_gecti' ELSE 'reddedildi' END AS hal
               FROM degisiklik_yonetimi_yururluk_parcasi p WHERE p.kayit_id = ANY($1::int[]) GROUP BY p.kayit_id) y
      WHERE k.id = y.kayit_id AND k.hal IN ('reddedildi', 'yerine_gecti') AND k.hal <> y.hal`,
    [etkilenen],
  );
}

export async function halYaz(db: Db, id: number, hal: YururlukKaydiHali): Promise<void> {
  await db.sorgu('UPDATE degisiklik_yonetimi_yururluk_kaydi SET hal = $2 WHERE id = $1', [id, hal]);
}

export async function kabulYaz(db: Db, id: number, g: { kisiId: number; gerekce: string }): Promise<void> {
  await db.sorgu(
    `UPDATE degisiklik_yonetimi_yururluk_kaydi SET hal = 'kabul_edildi', kabul_eden_kisi_id = $2, kabul_zamani = now(), kabul_gerekcesi = $3 WHERE id = $1`,
    [id, g.kisiId, g.gerekce],
  );
}

// Yeni yayınlanan emir kaydın bütün parçalarını yayına almış emirlerle tamamladıysa kayıt emre bağlanır ve emirle onaylanmış olur; dört
// birimin onayı ve gerekçeli kabul kendi hâlinde kalır.
export async function emirleKapat(db: Db, emirId: number): Promise<number[]> {
  const kapsayan = (kosul: string): string => `SELECT 1 FROM degisiklik_yonetimi_emir_ogesi o
        JOIN degisiklik_yonetimi_emir_kalemi m ON m.id = o.kalem_id JOIN degisiklik_yonetimi_emir e ON e.id = m.emir_id
       WHERE o.tur = p.oge_turu AND m.malzeme_id = p.malzeme_id AND o.yeni_revizyon_id = p.revizyon_id
         AND (p.revizyon_surumu IS NULL OR o.yeni_surum = p.revizyon_surumu) AND ${kosul}`;
  return (await db.sorgu<{ id: number }>(
    `UPDATE degisiklik_yonetimi_yururluk_kaydi k SET hal = CASE WHEN k.hal IN ('onaylandi', 'kabul_edildi') THEN k.hal ELSE 'emirle_onaylandi' END, emir_id = $1
      WHERE k.emir_id IS NULL
        AND EXISTS (SELECT 1 FROM degisiklik_yonetimi_yururluk_parcasi p WHERE p.kayit_id = k.id AND EXISTS (${kapsayan('e.id = $1')}))
        AND NOT EXISTS (SELECT 1 FROM degisiklik_yonetimi_yururluk_parcasi p WHERE p.kayit_id = k.id
              AND NOT EXISTS (${kapsayan("e.durum IN ('karar', 'uygulamada', 'dogrulama', 'kapandi')")}))
      RETURNING k.id`,
    [emirId],
  )).map((x) => x.id);
}

// Parçada yürürlükte olan ve müşterinin onayını hâlâ bekleyen revizyonlar.
export function musteriOnayiBekleyenRevizyonlar(db: Db, malzemeId: number): Promise<{ talepNo: string; tur: YururlukTuru; etiket: string }[]> {
  return db.sorgu(
    `SELECT t.no AS "talepNo", k.tur, k.etiket FROM degisiklik_yonetimi_yururluk_parcasi p
       JOIN degisiklik_yonetimi_yururluk_kaydi k ON k.id = p.kayit_id
       JOIN degisiklik_yonetimi_yururluk_musteri_onayi b ON b.kayit_id = k.id
       JOIN degisiklik_yonetimi_talep t ON t.id = b.talep_id AND ${ONAY_BEKLEYEN_TALEP}
       JOIN degisiklik_yonetimi_talep_kalemi x ON x.talep_id = t.id AND x.malzeme_id = p.malzeme_id
      WHERE p.malzeme_id = $1 AND p.yerine_zamani IS NULL ORDER BY k.id, t.id`,
    [malzemeId],
  );
}

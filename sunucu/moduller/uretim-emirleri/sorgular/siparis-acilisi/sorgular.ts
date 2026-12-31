import type { Db } from '#cekirdek/db.ts';
import type { EmirDurumu, EmirTuru } from '#paylasilan/sozlesme/uretim-emirleri.ts';

// 3272: siparişten kendiliğinden açılan emirler. Emir siparişe kalemiyle (siparis_satiri_id) ya da siparişten açılmış projesiyle bağlıdır.
export interface SiparisEmriSatiri {
  id: number;
  emirNo: string;
  durum: EmirDurumu;
  arsiv: boolean;
  malzemeNo: number;
  emirTuru: EmirTuru;
  adet: number;
  siparisSatiriId: number | null;
  // 5818: müşteriden dönenin yerine açılan emrin kalemi.
  iadeSiparisSatiriId: number | null;
  siparisPartiId: number | null;
  projeId: number | null;
  // Kalemden çözülmüş emrin geldiği sipariş; kaleme bağlıyken ve sütundan önce çözülmüş emirde null.
  cozulenSiparisId: number | null;
  acilisKaynagi: 'siparis_onayi' | null;
  rotaBekliyor: boolean;
  surum: number;
  // 4282: açık alt emri (partisi ya da kolu) var.
  altVar: boolean;
  // 5666: alt parçaları kendi içinde üreten emir (1476).
  cokKatmanli: boolean;
}
const SECIM = `e.id, e.emir_no AS "emirNo", e.durum, e.arsiv, e.malzeme_no AS "malzemeNo", e.emir_turu AS "emirTuru", e.adet,
  e.siparis_satiri_id AS "siparisSatiriId", e.siparis_parti_id AS "siparisPartiId", e.proje_id AS "projeId",
  e.iade_siparis_satiri_id AS "iadeSiparisSatiriId", e.cozulen_siparis_id AS "cozulenSiparisId",
  e.acilis_kaynagi AS "acilisKaynagi", e.rota_bekliyor AS "rotaBekliyor", e.surum, e.patlatma_id IS NOT NULL AS "cokKatmanli",
  EXISTS (SELECT 1 FROM uretim_emri a WHERE a.ust_emir_id = e.id AND a.durum IN ('taslak', 'planli', 'basladi')) AS "altVar"`;

// 5666: emirlerin kendi içinde ürettiği alt parçalar ve bu emirde üretilmeyen girdileri (rotası olanı çağıran ayırır). Takvime dağıtılmış emir
// partileriyle okunur: ana emrin adımları partilere geçmiştir.
export function emirlerinAltParcalari(db: Db, emirIdleri: readonly number[]): Promise<{ emirId: number; uretilen: number[]; girdiler: number[] }[]> {
  if (emirIdleri.length === 0) return Promise.resolve([]);
  return db.sorgu(
    `WITH i AS (SELECT COALESCE(e.ust_emir_id, e.id) AS emir, i.id, i.dugum, i.dugum_malzeme_id AS m
                  FROM uretim_emri e JOIN uretim_emirleri_is_emri i ON i.uretim_emri_id = e.id
                 WHERE (e.id = ANY($1::bigint[]) OR e.ust_emir_id = ANY($1::bigint[])) AND e.durum <> 'iptal'),
          u AS (SELECT DISTINCT emir, m FROM i WHERE dugum <> '0' AND m IS NOT NULL)
     SELECT i.emir::int AS "emirId",
            ARRAY(SELECT u.m::int FROM u WHERE u.emir = i.emir ORDER BY 1) AS uretilen,
            COALESCE(array_agg(DISTINCT b.malzeme_no::int) FILTER (WHERE b.malzeme_no IS NOT NULL
              AND NOT EXISTS (SELECT 1 FROM u WHERE u.emir = i.emir AND u.m = b.malzeme_no)), '{}') AS girdiler
       FROM i LEFT JOIN uretim_emirleri_is_emri_bileseni b ON b.is_emri_id = i.id GROUP BY i.emir`, [[...emirIdleri]]);
}

// Kaleme bağlı bütün emirler (bölünmüş partinin alt emri dahil değil: alt emir üst emrin kalemini taşımaz) ve bu siparişten çözülmüş
// kendiliğinden açılmış emirler (projesi sonradan değişmiş siparişte de). Geldiği sipariş yazılmamış çözülmüş emir yalnız `sahipsizProjeleri`nde
// aranır: siparişin, başka siparişi olmayan projeleri. İptal edilmiş emir de döner; çağıran süzer.
export function siparisEmirleri(
  db: Db, kalemIdleri: readonly number[], cozulen: { siparisId: number; sahipsizProjeleri: readonly number[] } | null,
): Promise<SiparisEmriSatiri[]> {
  return db.sorgu<SiparisEmriSatiri>(
    `SELECT ${SECIM} FROM uretim_emri e
      WHERE e.ust_emir_id IS NULL
        AND (e.siparis_satiri_id = ANY($1::int[])
             OR (e.siparis_satiri_id IS NULL AND e.acilis_kaynagi = 'siparis_onayi'
                 AND (e.cozulen_siparis_id = $2::int OR (e.cozulen_siparis_id IS NULL AND e.proje_id = ANY($3::int[])))))
      ORDER BY e.id`,
    [[...kalemIdleri], cozulen?.siparisId ?? null, [...cozulen?.sahipsizProjeleri ?? []]],
  );
}

export function kalemlerinIadeEmirleri(db: Db, kalemIdleri: readonly number[]): Promise<SiparisEmriSatiri[]> {
  return db.sorgu<SiparisEmriSatiri>(`SELECT ${SECIM} FROM uretim_emri e WHERE e.iade_siparis_satiri_id = ANY($1::int[]) ORDER BY e.id`, [[...kalemIdleri]]);
}

export function siparisEmirleriKilitle(db: Db, idler: readonly number[]): Promise<SiparisEmriSatiri[]> {
  return db.sorgu<SiparisEmriSatiri>(`SELECT ${SECIM} FROM uretim_emri e WHERE e.id = ANY($1::int[]) ORDER BY e.id FOR UPDATE`, [[...idler]]);
}

export function acilisKaynagiYaz(db: Db, id: number): Promise<unknown> {
  return db.sorgu("UPDATE uretim_emri SET acilis_kaynagi = 'siparis_onayi', surum = surum + 1 WHERE id = $1", [id]);
}

// 3272-3 a: onayı geri alınan siparişin dokunulmamış emri kalemden çözülür; kalem değişebilir. Teslim bağı kalemle gider.
export function kalemdenCoz(db: Db, idler: readonly number[], siparisId: number): Promise<unknown> {
  return db.sorgu(
    `UPDATE uretim_emri SET siparis_satiri_id = NULL, siparis_parti_id = NULL, teslim_bagli = false, cozulen_siparis_id = $2,
            surum = surum + 1 WHERE id = ANY($1::int[])`,
    [[...idler], siparisId],
  );
}

// Yeniden onayda çözülmüş emir eş partiye bağlanır; teslimi kalemin terminine bağlıdır (3244 b). Adedi çağıran `adediYaz` ile yazar.
// projeId yalnız sipariş bu arada başka projeye geçtiyse verilir.
export function kalemeBagla(db: Db, id: number, g: { satirId: number; partiId: number | null; teslim: string | null; projeId: number | null }): Promise<unknown> {
  return db.sorgu(
    `UPDATE uretim_emri SET siparis_satiri_id = $2, siparis_parti_id = $3, teslim = $4::date, teslim_bagli = true,
            cozulen_siparis_id = NULL, proje_id = COALESCE($5, proje_id), surum = surum + 1 WHERE id = $1`,
    [id, g.satirId, g.partiId, g.teslim, g.projeId],
  );
}

// UE-SA-04: rota bekleyen emirler (taslak, arşivsiz); rota yürürlüğe girince rota modülü bunlara uygular.
export interface RotaBekleyenEmir { id: number; emirNo: string; malzemeNo: number; emirTuru: EmirTuru; surum: number }
export function rotaBekleyenEmirler(db: Db, malzemeNolari: readonly number[]): Promise<RotaBekleyenEmir[]> {
  return db.sorgu<RotaBekleyenEmir>(
    `SELECT e.id, e.emir_no AS "emirNo", e.malzeme_no AS "malzemeNo", e.emir_turu AS "emirTuru", e.surum
       FROM uretim_emri e
      WHERE e.rota_bekliyor AND e.durum = 'taslak' AND NOT e.arsiv AND e.malzeme_no = ANY($1::int[])
      ORDER BY e.id`,
    [[...malzemeNolari]],
  );
}

// 3272-2: son olayı "tamamla" olan ön hazırlık ya da hazırlık maddesi bulunan emirler (emrin kendi adımı ya da iş emrinin maddesi).
export async function hazirligiTamamlananEmirler(db: Db, emirIdleri: readonly number[]): Promise<ReadonlySet<number>> {
  if (emirIdleri.length === 0) return new Set();
  const satirlar = await db.sorgu<{ id: number }>(
    `SELECT DISTINCT a.emir_id AS id
       FROM emir_adimi a
       JOIN LATERAL (SELECT olay FROM emir_adimi_olayi WHERE adim_id = a.id ORDER BY id DESC LIMIT 1) o ON o.olay = 'tamamla'
      WHERE a.emir_id = ANY($1::int[]) AND a.asama IN ('on_hazirlik', 'hazirlik')`,
    [[...emirIdleri]],
  );
  return new Set(satirlar.map((r) => r.id));
}

// 4895: sipariş adedi değişirken kalemlere bağlı bütün emirler (iptal, telafi ve rework dahil) kimlik sırasıyla kilitlenir.
export function kalemlerinEmirleriniKilitle(db: Db, satirIdleri: readonly number[]): Promise<{ id: number }[]> {
  return db.sorgu('SELECT id FROM uretim_emri WHERE siparis_satiri_id = ANY($1::int[]) ORDER BY id FOR UPDATE', [[...satirIdleri]]);
}

// 5666: verilen malzemeyi isteyen, kapanmamış emirler (taslak dahil: siparişten açılan emir taslaktır, stoğa o da güvenir). Partilere
// dağıtılmış ana emir gelmez, ihtiyacı partilerindedir.
export function malzemeyiIsteyenEmirler(db: Db, malzemeNolari: readonly number[]): Promise<{ id: number; taslak: boolean }[]> {
  return db.sorgu(
    `SELECT DISTINCT e.id, e.durum = 'taslak' AS taslak FROM uretim_emirleri_is_emri_bileseni b JOIN uretim_emirleri_is_emri i ON i.id = b.is_emri_id
       JOIN uretim_emri e ON e.id = i.uretim_emri_id
      WHERE b.malzeme_no = ANY($1::int[]) AND e.durum IN ('taslak', 'planli', 'basladi') AND NOT e.arsiv AND NOT e.ust_kayit ORDER BY e.id`,
    [[...malzemeNolari]],
  );
}

// 4309 D2: verilen emirleri besleyen, iptal olmayan alt parça emirleri.
export function besleyenAcikEmirler(db: Db, emirIdleri: readonly number[]): Promise<{ id: number; besledigiEmirId: number; no: string; adet: number; malzemeNo: number | null; durum: string }[]> {
  return db.sorgu(
    `SELECT id, besledigi_emir_id AS "besledigiEmirId", emir_no AS no, adet, malzeme_no AS "malzemeNo", durum FROM uretim_emri
      WHERE besledigi_emir_id = ANY($1::int[]) AND durum <> 'iptal' ORDER BY id`,
    [[...emirIdleri]],
  );
}

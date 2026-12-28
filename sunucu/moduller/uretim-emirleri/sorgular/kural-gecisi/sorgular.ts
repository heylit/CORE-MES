import type { Db } from '#cekirdek/db.ts';
import type { AlismaKurali, GecisDefteriKurali } from '#paylasilan/sozlesme/kural-gecisi-sabitleri.ts';
import type { UretimAkisiImleci, UretimAkisiPenceresi } from '#paylasilan/sozlesme/uretim-akisi.ts';
import { AKIS_IMLEC_ANI, AKIS_KOLU, akisParametreleri, ISO } from '../ortak/sorgular.ts';

// 4213-2: terminalde "Sorarak geç" ile aşılan sunucu engelinin izi (yalnız eklenir).
export type KuralGecisiEylemi = 'baslat' | 'devam' | 'devral' | 'ayar' | 'katil' | 'sayim' | 'onay' | 'bitir' | 'durus' | 'hurda';
// 4275: 'elle' Üretim akışından elle girişte Uyarıyla geç'tir (kişi girişi yapan).
export type KuralGecisiKipi = 'sor' | 'gec' | 'alisma' | 'elle';
export interface KuralGecisiYazisi {
  uretimEmriId: number; isEmriId: number | null; kisiId: number; kural: GecisDefteriKurali; kip: KuralGecisiKipi; eylem: KuralGecisiEylemi;
  gerekce: string | null; ayrinti: string; makineIdleri: readonly number[];
  // 4273 (Risk t): yalnız kural 'hazirlik-maddesi' iken dolu.
  hazirlikMaddesi?: string | null;
}
export async function kuralGecisiEkle(db: Db, y: KuralGecisiYazisi): Promise<void> {
  await db.sorgu(
    `INSERT INTO emir_adimi_kural_gecisi (uretim_emri_id, is_emri_id, kisi_id, kural, kip, eylem, gerekce, ayrinti, makine_idleri, hazirlik_maddesi)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::int[], $10)`,
    [y.uretimEmriId, y.isEmriId, y.kisiId, y.kural, y.kip, y.eylem, y.gerekce, y.ayrinti, [...y.makineIdleri], y.hazirlikMaddesi ?? null],
  );
}
export interface KuralGecisiSatiri {
  id: number; uretimEmriId: number; isEmriId: number | null; kisiId: number; kural: GecisDefteriKurali; kip: KuralGecisiKipi; eylem: KuralGecisiEylemi;
  gerekce: string | null; ayrinti: string; makineIdleri: number[]; zaman: string;
}
export function kuralGecisleriGetir(db: Db, uretimEmriIdleri: readonly number[]): Promise<KuralGecisiSatiri[]> {
  return db.sorgu<KuralGecisiSatiri>(
    `SELECT id, uretim_emri_id AS "uretimEmriId", is_emri_id AS "isEmriId", kisi_id AS "kisiId", kural, kip, eylem, gerekce, ayrinti,
            makine_idleri AS "makineIdleri", ${ISO('zaman')} AS zaman
       FROM emir_adimi_kural_gecisi WHERE uretim_emri_id = ANY($1::int[]) ORDER BY id`,
    [[...uretimEmriIdleri]],
  );
}

// 4827: önceki adımda sayılmamış parçayı onayla gönderen son geçiş; onayı olmayan iş haritada yoktur.
export async function fasonGidisOnaylari(db: Db, isEmriIdleri: readonly number[]): Promise<Map<number, { kisiId: number; zaman: string }>> {
  if (isEmriIdleri.length === 0) return new Map();
  const l = await db.sorgu<{ isEmriId: number; kisiId: number; zaman: string }>(
    `SELECT DISTINCT ON (is_emri_id) is_emri_id AS "isEmriId", kisi_id AS "kisiId", ${ISO('zaman')} AS zaman
       FROM emir_adimi_kural_gecisi WHERE is_emri_id = ANY($1::int[]) AND kural = 'fason-gidis-asimi' ORDER BY is_emri_id, id DESC`,
    [[...isEmriIdleri]],
  );
  return new Map(l.map((x) => [x.isEmriId, { kisiId: x.kisiId, zaman: x.zaman }]));
}

// 4271: kişi bu emirde bu engeli daha önce geçti mi (girişte geçilen kapsam sonraki komutlarda yeniden sorulmaz). 4273 (Risk s): satır
// etkisiyle yazılan izler ('gec', 'sor') ve eski alışma izleri aynı sayılır.
export async function alismaIziVarMi(db: Db, kisiId: number, uretimEmriId: number, kural: AlismaKurali): Promise<boolean> {
  const [satir] = await db.sorgu<{ var: boolean }>(
    `SELECT EXISTS (SELECT 1 FROM emir_adimi_kural_gecisi WHERE kisi_id = $1 AND uretim_emri_id = $2 AND kural = $3 AND kip IN ('alisma', 'gec', 'sor')) AS var`,
    [kisiId, uretimEmriId, kural],
  );
  return satir?.var === true;
}

// 4273: geçilen kurallar (terminalin bütün kipleri); yeni kayıt önce, sayfa başına 100 (önceki: son görülen kimlik). 4275: elle girişin
// izleri (kip 'elle') terminal listesine ve 7 gün sayısına girmez; Üretim akışında görünür.
export interface AlismaGecisiOkumasi {
  id: number; uretimEmriId: number; emirNo: string | null; isEmriId: number | null; opNo: number | null; kisiId: number; kural: GecisDefteriKurali;
  kip: Exclude<KuralGecisiKipi, 'elle'>; hazirlikMaddesi: string | null; gerekce: string | null; eylem: string; ayrinti: string; zaman: string;
}
export function alismaGecisleriGetir(db: Db, onceki: number | null, sinir: number): Promise<AlismaGecisiOkumasi[]> {
  return db.sorgu<AlismaGecisiOkumasi>(
    `SELECT g.id, g.uretim_emri_id AS "uretimEmriId", e.emir_no AS "emirNo", g.is_emri_id AS "isEmriId", ie.op_no AS "opNo", g.kisi_id AS "kisiId",
            g.kural, g.kip, g.hazirlik_maddesi AS "hazirlikMaddesi", g.gerekce, g.eylem, g.ayrinti, ${ISO('g.zaman')} AS zaman
       FROM emir_adimi_kural_gecisi g
       JOIN uretim_emri e ON e.id = g.uretim_emri_id
       LEFT JOIN uretim_emirleri_is_emri ie ON ie.id = g.is_emri_id
      WHERE ($1::int IS NULL OR g.id < $1) AND g.kip <> 'elle'
      ORDER BY g.id DESC LIMIT $2`,
    [onceki, sinir],
  );
}

// Risk y: Ayarlar özetindeki "son 7 günde M geçiş".
export async function sonYediGunGecisSayisi(db: Db): Promise<number> {
  const [s] = await db.sorgu<{ n: number }>(`SELECT count(*)::int AS n FROM emir_adimi_kural_gecisi WHERE zaman > now() - interval '7 days' AND kip <> 'elle'`);
  return s?.n ?? 0;
}

// 4248 G6: Üretim akışının "Engel aşıldı" kaynağı. Her geçiş (sor, geç, alışma, 4275 elle) bir satırdır; adımsız emirde adım ve istasyon boştur.
export interface KuralGecisiAkisSatiri extends UretimAkisiImleci {
  id: string; emirId: number; emirNo: string; parcaNo: string | null; parcaAd: string | null;
  isEmriId: number | null; opNo: number | null; isEmriAd: string | null; istasyonId: number | null;
  kisiId: number; kural: GecisDefteriKurali; kip: KuralGecisiKipi; eylem: KuralGecisiEylemi;
  gerekce: string | null; ayrinti: string; makineId: number | null; zaman: string;
}
export function uretimAkisiKuralGecisleri(db: Db, p: UretimAkisiPenceresi): Promise<KuralGecisiAkisSatiri[]> {
  return db.sorgu<KuralGecisiAkisSatiri>(
    `SELECT 'kg' || g.id AS id, e.id AS "emirId", e.emir_no AS "emirNo", e.parca_no AS "parcaNo", e.parca_ad AS "parcaAd",
            i.id AS "isEmriId", i.op_no AS "opNo", i.ad AS "isEmriAd", i.istasyon_id AS "istasyonId",
            g.kisi_id AS "kisiId", g.kural, g.kip, g.eylem, g.gerekce, g.ayrinti, g.makine_idleri[1] AS "makineId",
            ${ISO('g.zaman')} AS zaman, ${AKIS_IMLEC_ANI('g.zaman')} AS "imlecAni", 'kg' || g.id AS "imlecId"
       FROM emir_adimi_kural_gecisi g
       JOIN uretim_emri e ON e.id = g.uretim_emri_id
       LEFT JOIN uretim_emirleri_is_emri i ON i.id = g.is_emri_id
      WHERE ${AKIS_KOLU('g.zaman', "'kg' || g.id", 'g.uretim_emri_id')}`,
    akisParametreleri(p),
  );
}

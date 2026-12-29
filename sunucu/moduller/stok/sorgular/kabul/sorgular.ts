import type { Db } from '#cekirdek/db.ts';
import type { Dilim, SiralamaIstegi, SiralamaTanimi } from '#cekirdek/liste.ts';
import { adSirasi, adSirasiBirlesimi, durumSirasi, siralamaSql } from '#cekirdek/liste.ts';
import { zamanMetni } from '#cekirdek/zaman.ts';
import type { KaliteDurumu, KonumTuru, MalKabulBelgeTuru } from '#paylasilan/sozlesme/stok.ts';
import { MAL_KABUL_BELGE_TURLERI } from '#paylasilan/sozlesme/stok.ts';
import type { MalKabulSatirlariSorgusu } from '#paylasilan/sozlesme/stok-mal-kabul-satirlari.ts';
import { S, icinde } from '../ortak/sorgular.ts';

// ---- Mal kabulü yapılanlar (2890): satır düzeyi liste ve lotların bugünkü bakiyeleri -----------------------------------------
export interface MalKabulSatirSuzgeci {
  metin?: string | undefined; malzemeId?: number | undefined; tur?: string | undefined; logoDurumu?: string | undefined;
  baslangic?: string | undefined; bitis?: string | undefined;
}
const KAYNAK = 'FROM stok_mal_kabul_satiri s JOIN stok_mal_kabul m ON m.id = s.mal_kabul_id LEFT JOIN stok_parti p ON p.id = s.parti_id';
const suzgec = (s: MalKabulSatirSuzgeci) => ({
  sql: `WHERE ($1::int IS NULL OR s.malzeme_id = $1) AND ($2::text IS NULL OR m.tur = $2) AND ($3::text IS NULL OR s.logo_durumu = $3)
          AND ($4::timestamptz IS NULL OR m.zaman >= $4) AND ($5::timestamptz IS NULL OR m.zaman < $5)
          AND ($6::text IS NULL OR ${S('m.no')} LIKE $6 OR ${S('m.irsaliye_no')} LIKE $6 OR ${S('p.lot_no')} LIKE $6 OR ${S('p.tedarikci_parti_no')} LIKE $6)`,
  p: [s.malzemeId ?? null, s.tur ?? null, s.logoDurumu ?? null, s.baslangic ?? null, s.bitis ?? null, icinde(s.metin)],
});
// Giriş kontrolü: satırın hareketi karar bekleyen kaliteyle girmiştir (h: satırın hareketi).
const GKK = "COALESCE(h.tur = 'giris' AND h.giris_kaynagi = 'mal_kabul' AND h.hedef_kalite_durumu = 'karar_bekliyor', false)";
type MalKabulSatiriSiralamasi = NonNullable<MalKabulSatirlariSorgusu['sirala']>;
export const MAL_KABUL_SATIRI_SIRALAMASI: SiralamaTanimi<MalKabulSatiriSiralamasi> = {
  sutunlar: {
    zaman: 'm.zaman', kisi: adSirasi('kisi_sirasi'), irsaliye: { sql: 'm.irsaliye_no', tur: 'metin', bosOlabilir: true },
    lot: { sql: 'p.lot_no', tur: 'metin', bosOlabilir: true }, tedarikciParti: { sql: 'p.tedarikci_parti_no', tur: 'metin', bosOlabilir: true },
    // Ekran düzeltilmiş belgede "Kontrollü" yazmaz; sıra da onu boş sayar.
    gkk: { sql: `CASE WHEN ${GKK} AND NOT EXISTS (SELECT 1 FROM stok_mal_kabul d WHERE d.duzeltilen_id = m.id) THEN 1 END`, tur: 'sayi', bosOlabilir: true },
    belge: { sql: 'm.no', tur: 'metin' }, tur: durumSirasi('m.tur', MAL_KABUL_BELGE_TURLERI),
  },
  ikincil: 's.id', varsayilan: { sutun: 'm.zaman', yon: 'azalan' },
};
export async function malKabulSatiriSay(db: Db, s: MalKabulSatirSuzgeci): Promise<number> {
  const f = suzgec(s);
  return (await db.tek<{ toplam: number }>(`SELECT count(*)::int AS toplam ${KAYNAK} ${f.sql}`, f.p))?.toplam ?? 0;
}
export interface MalKabulListeSatiriHam {
  id: number; malKabulId: number; belgeNo: string; tur: MalKabulBelgeTuru; irsaliyeNo: string | null; zaman: string; kisiId: number;
  sira: number; malzemeId: number; sayilanMiktar: string; partiId: number | null; lotNo: string | null; tedarikciPartiNo: string | null;
  ilkKonumKod: string | null; siparisSatirId: number | null; fasonMalzemeId: number | null; gkk: boolean;
  logoDurumu: 'irsaliye_bekleniyor' | 'eslesti' | 'fark_var'; duzeltenId: number | null;
}
export function malKabulListeSatirlari(db: Db, s: MalKabulSatirSuzgeci, sira: SiralamaIstegi<MalKabulSatiriSiralamasi>, kisiSirasi: readonly number[], d: Dilim): Promise<MalKabulListeSatiriHam[]> {
  const f = suzgec(s);
  return db.sorgu(
    `SELECT s.id, m.id AS "malKabulId", m.no AS "belgeNo", m.tur, m.irsaliye_no AS "irsaliyeNo", ${zamanMetni('m.zaman')} AS zaman, m.kisi_id AS "kisiId",
       s.sira, s.malzeme_id AS "malzemeId", s.sayilan_miktar::text AS "sayilanMiktar", s.parti_id AS "partiId", p.lot_no AS "lotNo",
       p.tedarikci_parti_no AS "tedarikciPartiNo", k.kod AS "ilkKonumKod", s.siparis_satir_id AS "siparisSatirId", fh.malzeme_id AS "fasonMalzemeId",
       ${GKK} AS gkk,
       s.logo_durumu AS "logoDurumu", (SELECT d.id FROM stok_mal_kabul d WHERE d.duzeltilen_id = m.id) AS "duzeltenId"
     ${KAYNAK} LEFT JOIN stok_konum k ON k.id = s.konum_id LEFT JOIN stok_hareketi h ON h.id = s.hareket_id
       LEFT JOIN stok_hareketi fh ON fh.id = s.fason_cikis_hareket_id
       ${adSirasiBirlesimi('kisi_sirasi', 9, 'm.kisi_id')}
     ${f.sql}
     ORDER BY ${siralamaSql(MAL_KABUL_SATIRI_SIRALAMASI, sira)} LIMIT $7 OFFSET $8`,
    [...f.p, d.sinir, d.atla, [...kisiSirasi]],
  );
}
export interface LotYeriHam { partiId: number; konumId: number; konumKod: string; konumTur: KonumTuru; miktar: string; kaliteDurumu: KaliteDurumu }
// Lotların bugünkü sıfırdan büyük bakiyeleri, konum ve kalite başına toplanmış (statü ve rezerve ayrımı burada gerekmez).
export const lotYerleri = (db: Db, partiIdler: readonly number[]): Promise<LotYeriHam[]> => db.sorgu(
  `SELECT b.parti_id AS "partiId", k.id AS "konumId", k.kod AS "konumKod", k.tur AS "konumTur", sum(b.miktar)::text AS miktar, b.kalite_durumu AS "kaliteDurumu"
     FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id
    WHERE b.parti_id = ANY($1::int[]) AND b.miktar > 0
    GROUP BY b.parti_id, k.id, k.kod, k.tur, b.kalite_durumu ORDER BY b.parti_id, k.kod, b.kalite_durumu`, [[...partiIdler]]);

// 3087 a: kişinin yarım kalan mal kabul taslağı (kişi başına tek satır).
export interface MalKabulTaslakHam { govde: Record<string, unknown>; surum: number; guncellendi: string }
const TASLAK_ALANLARI = `govde, surum, ${zamanMetni('guncellendi')} AS guncellendi`;

export function malKabulTaslagiOku(db: Db, kisiId: number): Promise<MalKabulTaslakHam | null> {
  return db.tek<MalKabulTaslakHam>(`SELECT ${TASLAK_ALANLARI} FROM stok_mal_kabul_taslagi WHERE kisi_id = $1`, [kisiId]);
}

// İlk yazma: aynı anda gelen ikinci ilk yazma satır açmaz, null döner (sürüm çakışması).
export function malKabulTaslagiAc(db: Db, kisiId: number, govde: unknown): Promise<MalKabulTaslakHam | null> {
  return db.tek<MalKabulTaslakHam>(
    `INSERT INTO stok_mal_kabul_taslagi (kisi_id, govde) VALUES ($1, $2) ON CONFLICT (kisi_id) DO NOTHING RETURNING ${TASLAK_ALANLARI}`,
    [kisiId, JSON.stringify(govde)],
  );
}

// Okunan sürüm tutmazsa satır değişmez, null döner.
export function malKabulTaslagiGuncelle(db: Db, kisiId: number, govde: unknown, surum: number): Promise<MalKabulTaslakHam | null> {
  return db.tek<MalKabulTaslakHam>(
    `UPDATE stok_mal_kabul_taslagi SET govde = $2, surum = surum + 1, guncellendi = now() WHERE kisi_id = $1 AND surum = $3 RETURNING ${TASLAK_ALANLARI}`,
    [kisiId, JSON.stringify(govde), surum],
  );
}

// surum null: sürüme bakmadan siler (teslimde aynı işlemde). Silinen satır sayısını döner.
export async function malKabulTaslagiSil(db: Db, kisiId: number, surum: number | null): Promise<number> {
  const r = await db.sorgu<{ kisi_id: number }>(
    'DELETE FROM stok_mal_kabul_taslagi WHERE kisi_id = $1 AND ($2::int IS NULL OR surum = $2) RETURNING kisi_id',
    [kisiId, surum],
  );
  return r.length;
}

// 3345 a: irsaliye numarasıyla müşteri iadesi mal kabulleri (düzeltme kaydı değil); Logo satış iade irsaliyesinin karşılığı. Aynı numarada en yenisi.
export function iadeMalKabulleri(db: Db, irsaliyeNolar: readonly string[]): Promise<{ irsaliyeNo: string; id: number; no: string }[]> {
  return db.sorgu(
    `SELECT DISTINCT ON (irsaliye_no) irsaliye_no AS "irsaliyeNo", id, no FROM stok_mal_kabul
      WHERE tur = 'iade' AND duzeltilen_id IS NULL AND irsaliye_no = ANY($1::text[]) ORDER BY irsaliye_no, zaman DESC, id DESC`,
    [[...new Set(irsaliyeNolar)]],
  );
}

// 3390: satın alma sipariş satırlarının mal kabulleri ve partileri (Ortak Dosyalar hazır listesi). Düzeltilen (iptal) mal kabul de gelir:
// belgesi yerinde durur. Boş dizide sorgu atılmaz (çağıran bakar).
export interface SiparisSatirKabuluHam { siparisSatirId: number; malKabulId: number; malKabulNo: string; partiId: number | null; lotNo: string | null }
export const siparisSatirKabulleri = (db: Db, satirIdler: readonly number[]): Promise<SiparisSatirKabuluHam[]> => db.sorgu(
  `SELECT s.siparis_satir_id AS "siparisSatirId", m.id AS "malKabulId", m.no AS "malKabulNo", s.parti_id AS "partiId", p.lot_no AS "lotNo"
     ${KAYNAK} WHERE s.siparis_satir_id = ANY($1::int[]) ORDER BY m.zaman, m.id, s.sira`, [[...satirIdler]]);

// 4560 D3 (tur 2 a): hizmet siparişi olmadan yazılan fason dönüşü "Sipariş bağı bekliyor". Düzeltilmiş belgenin satırı beklemez (yerine
// düzeltme belgesi geldi); liste ve bağlama aynı koşulu kullanır, yoksa aynı dönüş iki kez bağlanıp teslim ve maliyet iki kez yazılır.
const BAG_BEKLIYOR = `s.fason_is_emri_id IS NOT NULL AND s.siparis_satir_id IS NULL
  AND EXISTS (SELECT 1 FROM stok_mal_kabul b WHERE b.id = s.mal_kabul_id AND b.tur = 'satin_alma')
  AND NOT EXISTS (SELECT 1 FROM stok_mal_kabul d WHERE d.duzeltilen_id = s.mal_kabul_id)`;
export interface SiparisBagiBekleyenHam {
  satirId: number; malKabulId: number; malKabulNo: string; zaman: string; malzemeId: number; miktar: string; isEmriId: number; konumId: number | null;
  // Belgede aynı işin kaçıncı satırı olduğu (0'dan).
  isSirasi: number;
}
export const siparisBagiBekleyenler = (db: Db, satirId: number | null): Promise<SiparisBagiBekleyenHam[]> => db.sorgu(
  `SELECT s.id AS "satirId", m.id AS "malKabulId", m.no AS "malKabulNo", ${zamanMetni('m.zaman')} AS zaman, s.malzeme_id AS "malzemeId",
      s.sayilan_miktar::text AS miktar, s.fason_is_emri_id AS "isEmriId", s.konum_id AS "konumId",
      (SELECT count(*)::int FROM stok_mal_kabul_satiri o WHERE o.mal_kabul_id = s.mal_kabul_id AND o.fason_is_emri_id = s.fason_is_emri_id AND o.sira < s.sira) AS "isSirasi"
     FROM stok_mal_kabul_satiri s JOIN stok_mal_kabul m ON m.id = s.mal_kabul_id
    WHERE ${BAG_BEKLIYOR} AND ($1::int IS NULL OR s.id = $1)
    ORDER BY m.zaman, s.id LIMIT 500`, [satirId]);
// 4839: siparişe bağlı fason dönüşü satırları (düzeltilmiş belge hariç); belgede aynı işin kaçıncı satırı olduğu dönüş kaydının eşini bulur.
export interface FasonTeslimSatiri { satirId: number; malKabulNo: string; zaman: string; malzemeId: number; miktar: string; isEmriId: number; siparisSatirId: number; isSirasi: number; isSatirSayisi: number }
export const fasonTeslimSatirlari = (db: Db, satirIdler: readonly number[] | null): Promise<FasonTeslimSatiri[]> => db.sorgu(
  `SELECT s.id AS "satirId", m.no AS "malKabulNo", ${zamanMetni('m.zaman')} AS zaman, s.malzeme_id AS "malzemeId", s.sayilan_miktar::text AS miktar,
      s.fason_is_emri_id AS "isEmriId", s.siparis_satir_id AS "siparisSatirId",
      (SELECT count(*)::int FROM stok_mal_kabul_satiri o WHERE o.mal_kabul_id = s.mal_kabul_id AND o.fason_is_emri_id = s.fason_is_emri_id AND o.sira < s.sira) AS "isSirasi",
      (SELECT count(*)::int FROM stok_mal_kabul_satiri o WHERE o.mal_kabul_id = s.mal_kabul_id AND o.fason_is_emri_id = s.fason_is_emri_id) AS "isSatirSayisi"
     FROM stok_mal_kabul_satiri s JOIN stok_mal_kabul m ON m.id = s.mal_kabul_id
    WHERE s.fason_is_emri_id IS NOT NULL AND s.siparis_satir_id IS NOT NULL AND ($1::int[] IS NULL OR s.id = ANY($1::int[]))
      AND NOT EXISTS (SELECT 1 FROM stok_mal_kabul d WHERE d.duzeltilen_id = s.mal_kabul_id)
    ORDER BY m.zaman, s.id`, [satirIdler]);
// Fason işlerinin bütün mal kabul anları (belge başına bir): bir belgenin dönüşü sonrakinin anından öncedir.
export const fasonIsiKabulZamanlari = (db: Db, isEmriIdleri: readonly number[]): Promise<{ isEmriId: number; zaman: string }[]> => db.sorgu(
  `SELECT DISTINCT s.fason_is_emri_id AS "isEmriId", m.id, ${zamanMetni('m.zaman')} AS zaman FROM stok_mal_kabul_satiri s JOIN stok_mal_kabul m ON m.id = s.mal_kabul_id
    WHERE s.fason_is_emri_id = ANY($1::int[]) ORDER BY 1, 3`, [isEmriIdleri]);
export const malKabulSatiriKilitle = (db: Db, satirId: number): Promise<unknown> => db.sorgu('SELECT 1 FROM stok_mal_kabul_satiri WHERE id = $1 FOR UPDATE', [satirId]);
// Atomik: iki istek aynı satırı bağlarsa yalnız biri satır döndürür (ötekine 409).
export const siparisBagiYaz = async (db: Db, satirId: number, siparisSatirId: number): Promise<boolean> =>
  (await db.tek<{ id: number }>(
    `UPDATE stok_mal_kabul_satiri s SET siparis_satir_id = $2 WHERE s.id = $1 AND ${BAG_BEKLIYOR} RETURNING s.id`, [satirId, siparisSatirId])) !== null;

// 4708: fason işine bağlı mal kabul satırları, yazan işlemle (dönüş kaydı aynı işlemde yazılır).
export function fasonIsiKabulleri(db: Db, isEmriIdleri: readonly number[]): Promise<{ isEmriId: number; no: string; islem: string }[]> {
  return db.sorgu(
    `SELECT DISTINCT s.fason_is_emri_id AS "isEmriId", b.no, s.xmin::text AS islem
       FROM stok_mal_kabul_satiri s JOIN stok_mal_kabul b ON b.id = s.mal_kabul_id
      WHERE s.fason_is_emri_id = ANY($1::int[]) ORDER BY 1, 2`, [[...isEmriIdleri]]);
}

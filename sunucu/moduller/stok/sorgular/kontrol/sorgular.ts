import type { Db } from '#cekirdek/db.ts';
import { islemKilidiAl } from '#cekirdek/kilit.ts';
import { zamanMetni } from '#cekirdek/zaman.ts';
import type { ArtikDurumu } from '#paylasilan/sozlesme/stok-kontrol.ts';
import { KULLANILABILIR_SQL } from '../ortak/sorgular.ts';

// 3398: ölçüyle aramanın stok tarafı. Kullanılabilir miktar stokMiktarlari ile aynı kuraldır (raf, kabul, zemin; statüsüz; serbest ya da
// şartlı); konum kodları en eski girişten.
// sahipFirmaId: partinin yazılı sahibi; kartın bizim malı ve her müşterinin partileri ayrı satırdır (5459).
export interface KullanilabilirStokHam { malzemeId: number; sahipFirmaId: number | null; miktar: string; konumlar: string[]; ilkGiris: string }
export const kullanilabilirStoklar = (db: Db, malzemeIdler: readonly number[]): Promise<KullanilabilirStokHam[]> => db.sorgu(
  `SELECT b.malzeme_id AS "malzemeId", ps.sahip_firma_id AS "sahipFirmaId", sum(b.miktar)::text AS miktar,
          array_agg(DISTINCT k.kod ORDER BY k.kod) AS konumlar, ${zamanMetni('min(b.ilk_giris)')} AS "ilkGiris"
     FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id LEFT JOIN stok_parti_sahibi ps ON ps.parti_id = b.parti_id
    WHERE b.malzeme_id = ANY($1::int[]) AND k.tur IN ('raf_gozu', 'kabul', 'depo_zemini') AND b.statu_id IS NULL AND b.${KULLANILABILIR_SQL} AND b.miktar > 0
    GROUP BY b.malzeme_id, ps.sahip_firma_id HAVING sum(b.miktar) > 0 ORDER BY b.malzeme_id`, [malzemeIdler]);

export interface ArtikParcaHam {
  id: number; malzemeId: number; konumId: number; konumKod: string; partiId: number | null; olcu: Record<string, unknown>; adet: number;
  durum: ArtikDurumu; aciklama: string | null; kaydedenKisiId: number; kayitZamani: string; surum: number;
}
const ARTIK_SECIMI = `SELECT a.id, a.malzeme_id AS "malzemeId", a.konum_id AS "konumId", k.kod AS "konumKod", a.parti_id AS "partiId", a.olcu, a.adet,
  a.durum, a.aciklama, a.kaydeden_kisi_id AS "kaydedenKisiId", ${zamanMetni('a.kayit_zamani')} AS "kayitZamani", a.surum
  FROM stok_artik_parca a JOIN stok_konum k ON k.id = a.konum_id`;
// Aramaya giren artıklar: açık, konumu aktif ve stok konumu (raf, kabul, zemin), o konumda o malzemenin kullanılabilir bakiyesi var.
// Bakiye sıfıra düşmüşse artık önerilmez (kesilip tükenmiş ama kapatılmamış olabilir).
export const acikArtiklar = (db: Db, malzemeIdler: readonly number[]): Promise<ArtikParcaHam[]> =>
  db.sorgu(`${ARTIK_SECIMI} WHERE a.malzeme_id = ANY($1::int[]) AND a.durum = 'acik' AND k.aktif AND k.tur IN ('raf_gozu', 'kabul', 'depo_zemini')
     AND EXISTS (SELECT 1 FROM stok_bakiye b WHERE b.malzeme_id = a.malzeme_id AND b.konum_id = a.konum_id AND b.statu_id IS NULL
                    AND b.${KULLANILABILIR_SQL} AND b.miktar > 0)
   ORDER BY a.kayit_zamani, a.id`, [malzemeIdler]);
export const artikParcalar = (db: Db, a: { malzemeId: number | null; durum: ArtikDurumu }, sinir: number): Promise<ArtikParcaHam[]> =>
  db.sorgu(`${ARTIK_SECIMI} WHERE ($1::int IS NULL OR a.malzeme_id = $1) AND a.durum = $2 ORDER BY a.kayit_zamani DESC, a.id DESC LIMIT $3`,
    [a.malzemeId, a.durum, sinir]);
export const artikParcaEkle = (db: Db, a: { malzemeId: number; konumId: number; partiId: number | null; olcu: Record<string, number>; adet: number; aciklama: string | null; kisiId: number }): Promise<{ id: number; surum: number } | null> =>
  db.tek(`INSERT INTO stok_artik_parca (malzeme_id, konum_id, parti_id, olcu, adet, aciklama, kaydeden_kisi_id)
          VALUES ($1, $2, $3, $4::jsonb, $5, $6, $7) RETURNING id, surum`,
    [a.malzemeId, a.konumId, a.partiId, JSON.stringify(a.olcu), a.adet, a.aciklama, a.kisiId]);
// Yalnız açık artık kapanır; sürüm tutmazsa ya da artık kapalıysa null.
export const artikParcaKapat = (db: Db, id: number, surum: number, durum: 'kullanildi' | 'hurda', kisiId: number): Promise<{ id: number; surum: number } | null> =>
  db.tek(`UPDATE stok_artik_parca SET durum = $3, kapatan_kisi_id = $4, kapanis_zamani = now(), surum = surum + 1
           WHERE id = $1 AND surum = $2 AND durum = 'acik' RETURNING id, surum`, [id, surum, durum, kisiId]);
export const artikParcaVarMi = async (db: Db, id: number): Promise<{ durum: ArtikDurumu } | null> =>
  db.tek('SELECT durum FROM stok_artik_parca WHERE id = $1', [id]);

// ---- 3398-2 a: ayırma isteği ----
export interface AyirmaKaynagiHam { malzemeNo: number; artikId: number | null; stokMiktari: number | null; karsilanan: number; konumlar: string[] }
// Açık (bekleyen ya da ayrılmış) isteklerin stok kaynakları: ölçüyle aramada ve ihtiyaç kuyruğunda düşülür.
export interface AcikAyirmaKaynagi extends AyirmaKaynagiHam { uretimEmriId: number | null; siparisSatiriId: number | null }
export const acikAyirmaKaynaklari = async (db: Db): Promise<AcikAyirmaKaynagi[]> =>
  (await db.sorgu<{ k: AyirmaKaynagiHam; uretimEmriId: number | null; siparisSatiriId: number | null }>(
    `SELECT k, i.uretim_emri_id AS "uretimEmriId", i.siparis_satiri_id AS "siparisSatiriId"
       FROM stok_ayirma_istegi i, jsonb_array_elements(i.kaynaklar) k WHERE i.durum IN ('bekliyor', 'ayrildi')`)).map(({ k, ...r }) => ({ ...k, ...r }));
// Aynı stok iki isteğe ayrılmasın: istek açma sırayla yürür (kısa, seyrek komut).
export const ayirmaKilidi = (db: Db): Promise<void> => islemKilidiAl(db, 'stok_ayirma_istegi');
export const ayirmaIstegiEkle = (db: Db, a: {
  talepId: string; kalemId: string; talepNo: string; kalemAd: string; malzemeId: number; miktar: string; birim: string; uretimEmriId: number | null;
  kaynaklar: AyirmaKaynagiHam[]; kalemSatiri: unknown; kisiId: number;
}): Promise<{ id: number; surum: number } | null> =>
  db.tek(`INSERT INTO stok_ayirma_istegi (talep_id, kalem_id, talep_no, kalem_ad, malzeme_id, miktar, birim, uretim_emri_id, kaynaklar, kalem_satiri, isteyen_kisi_id)
          VALUES ($1, $2, $3, $4, $5, $6::numeric, $7, $8, $9::jsonb, $10::jsonb, $11) RETURNING id, surum`,
    [a.talepId, a.kalemId, a.talepNo, a.kalemAd, a.malzemeId, a.miktar, a.birim, a.uretimEmriId, JSON.stringify(a.kaynaklar),
      a.kalemSatiri === null ? null : JSON.stringify(a.kalemSatiri), a.kisiId]);

// 3429-3 F2: satış siparişinin "Stoktan" kalemi için istek; talep_no sipariş numarasıdır, talep alanları boştur.
export const siparisAyirmaIstegiEkle = (db: Db, a: {
  siparisId: number; siparisSatiriId: number; siparisNo: string; kalemAd: string; malzemeId: number; miktar: string; birim: string;
  kaynaklar: AyirmaKaynagiHam[]; kisiId: number;
}): Promise<{ id: number; surum: number } | null> =>
  db.tek(`INSERT INTO stok_ayirma_istegi (kaynak, siparis_id, siparis_satiri_id, talep_no, kalem_ad, malzeme_id, miktar, birim, kaynaklar, isteyen_kisi_id)
          VALUES ('siparis', $1, $2, $3, $4, $5, $6::numeric, $7, $8::jsonb, $9) RETURNING id, surum`,
    [a.siparisId, a.siparisSatiriId, a.siparisNo, a.kalemAd, a.malzemeId, a.miktar, a.birim, JSON.stringify(a.kaynaklar), a.kisiId]);
// Siparişin bütün istekleri (açık, teslim, iptal), kilitli: teslim edilen ve depoca iptal edilen yeniden açılmasın diye.
export const siparisAyirmalari = async (db: Db, siparisId: number): Promise<AyirmaIstegiHam[]> =>
  db.sorgu(`${AYIRMA_SECIMI} WHERE kaynak = 'siparis' AND siparis_id = $1 ORDER BY id FOR UPDATE`, [siparisId]);

export interface AyirmaIstegiHam {
  id: number; kaynak: 'satin-alma' | 'siparis'; talepId: string | null; kalemId: string | null; siparisId: number | null; siparisSatiriId: number | null; talepNo: string; kalemAd: string; malzemeId: number; miktar: string; birim: string; uretimEmriId: number | null;
  kaynaklar: AyirmaKaynagiHam[]; kalemSatiri: unknown; durum: 'bekliyor' | 'ayrildi' | 'teslim' | 'iptal'; iptalNedeni: string | null; geriEklendi: boolean | null;
  isteyenKisiId: number; istekZamani: string; kararKisiId: number | null; kararZamani: string | null; surum: number;
}
const AYIRMA_SECIMI = `SELECT id, kaynak, talep_id::text AS "talepId", siparis_id AS "siparisId", siparis_satiri_id AS "siparisSatiriId", kalem_id::text AS "kalemId", talep_no AS "talepNo", kalem_ad AS "kalemAd", malzeme_id AS "malzemeId",
  miktar::text AS miktar, birim, uretim_emri_id AS "uretimEmriId", kaynaklar, kalem_satiri AS "kalemSatiri", durum, iptal_nedeni AS "iptalNedeni",
  geri_eklendi AS "geriEklendi", isteyen_kisi_id AS "isteyenKisiId", ${zamanMetni('istek_zamani')} AS "istekZamani", karar_kisi_id AS "kararKisiId",
  ${zamanMetni('karar_zamani')} AS "kararZamani", surum FROM stok_ayirma_istegi`;
export const ayirmaIstekleri = (db: Db, acik: boolean, sinir: number): Promise<AyirmaIstegiHam[]> =>
  db.sorgu(`${AYIRMA_SECIMI} WHERE (durum IN ('bekliyor', 'ayrildi')) = $1 ORDER BY istek_zamani ${acik ? 'ASC' : 'DESC'}, id LIMIT $2`, [acik, sinir]);
export const ayirmaIstegiKilitle = (db: Db, id: number): Promise<AyirmaIstegiHam | null> => db.tek(`${AYIRMA_SECIMI} WHERE id = $1 FOR UPDATE`, [id]);
export const ayirmaIstegiIlerlet = (db: Db, id: number, durum: 'ayrildi' | 'teslim', kisiId: number): Promise<{ id: number; surum: number } | null> =>
  db.tek('UPDATE stok_ayirma_istegi SET durum = $2, karar_kisi_id = $3, karar_zamani = now(), surum = surum + 1 WHERE id = $1 RETURNING id, surum', [id, durum, kisiId]);
// 4935: satırın istekleri kilitli, yeniden eskiye; kısmi çıkış açık isteği böler, çıkışın geri alınması teslimi geri açar (servis/kontrol.ts).
export const siparisSatiriAyirmalari = (db: Db, siparisSatiriId: number): Promise<AyirmaIstegiHam[]> =>
  db.sorgu(`${AYIRMA_SECIMI} WHERE kaynak = 'siparis' AND siparis_satiri_id = $1 ORDER BY karar_zamani DESC NULLS FIRST, id DESC FOR UPDATE`, [siparisSatiriId]);
export const siparisSatiriAyirmalariOku = (db: Db, siparisSatiriId: number): Promise<{ durum: AyirmaIstegiHam['durum']; miktar: string; iptalNedeni: string | null }[]> =>
  db.sorgu(`SELECT durum, miktar::text AS miktar, iptal_nedeni AS "iptalNedeni" FROM stok_ayirma_istegi WHERE kaynak = 'siparis' AND siparis_satiri_id = $1`, [siparisSatiriId]);
// İsteğin miktarı ve tuttuğu stok birlikte değişir; durumu, isteyeni ve istek zamanı kalır.
export const ayirmaMiktariYaz = (db: Db, id: number, miktar: string, kaynaklar: AyirmaKaynagiHam[]): Promise<unknown> =>
  db.sorgu('UPDATE stok_ayirma_istegi SET miktar = $2::numeric, kaynaklar = $3::jsonb, surum = surum + 1 WHERE id = $1', [id, miktar, JSON.stringify(kaynaklar)]);
// Bölünen isteğin öteki parçası: aynı istek, kendi miktarı ve durumuyla.
export const ayirmaParcasiEkle = (db: Db, id: number, durum: 'ayrildi' | 'teslim', miktar: string, kaynaklar: AyirmaKaynagiHam[], kisiId: number): Promise<unknown> =>
  db.sorgu(
    `INSERT INTO stok_ayirma_istegi (kaynak, siparis_id, siparis_satiri_id, talep_no, kalem_ad, malzeme_id, miktar, birim, kaynaklar, isteyen_kisi_id, istek_zamani, durum, karar_kisi_id, karar_zamani)
     SELECT kaynak, siparis_id, siparis_satiri_id, talep_no, kalem_ad, malzeme_id, $3::numeric, birim, $4::jsonb, isteyen_kisi_id, istek_zamani, $2, $5, now()
       FROM stok_ayirma_istegi WHERE id = $1`, [id, durum, miktar, JSON.stringify(kaynaklar), kisiId]);
export const ayirmaIstegiIptal = (db: Db, id: number, neden: string, geriEklendi: boolean, kisiId: number): Promise<{ id: number; surum: number } | null> =>
  db.tek(`UPDATE stok_ayirma_istegi SET durum = 'iptal', iptal_nedeni = $2, geri_eklendi = $3, karar_kisi_id = $4, karar_zamani = now(), surum = surum + 1
           WHERE id = $1 RETURNING id, surum`, [id, neden, geriEklendi, kisiId]);

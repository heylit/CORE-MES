import { kural } from '../kural.ts';

interface BelgeSatiri extends Record<string, unknown> { yer: string; durum: string; dogru: string; toplam: string; kapanan: string; iade: string }
interface SevkSatiri extends Record<string, unknown> { yer: string; sevk: string; fatura: string }
interface CiftSatiri extends Record<string, unknown> { yer: string; belgeler: string; toplam: string }
interface AtlananSatiri extends Record<string, unknown> { neden: string; adet: number }
interface OdemeSatiri extends Record<string, unknown> { yer: string; tutar: string; dagilan: string }

// Fatura tutarı KDV hariçtir; KDV yalnız toplama bir kez girer. Sevke bağlı fatura, sevk edilen adet x sipariş fiyatıdır: tutara KDV'li
// sayı yazılırsa KDV iki kez biner ve iki sayı ayrılır. Bir sevkin iptal edilmemiş tek satış faturası olur;
// ikincisi tek başına doğru görünse de aynı parçayı iki kez satar. Bağsız fatura (hizmet, gider) sevkle karşılaştırılmaz, sayısı nota yazılır.
export default kural({
  no: 'K9', ad: 'Fatura = sevk x fiyat, KDV bir kez; tahsilat faturayı aşmaz', an: 'durulunca', dayanak: 'FNS-67, FNS-68, 4832',
  async kos(vt) {
    const belgeler = await vt.sorgu<BelgeSatiri>(`
      SELECT 'belge ' || COALESCE(b.belge_no, '#' || b.id) AS yer, b.durum, b.toplam::text AS toplam, k.kapanan::text AS kapanan, i.iade::text AS iade,
        (b.tutar + round(b.tutar * b.kdv_orani / 100, 2) - COALESCE(round(round(b.tutar * b.kdv_orani / 100, 2) * b.tevkifat_pay / b.tevkifat_payda, 2), 0))::numeric(18,2)::text AS dogru
      FROM finans_belge b
      CROSS JOIN LATERAL (SELECT (COALESCE((SELECT sum(d.belge_tutari) FROM finans_odeme_dagilimi d WHERE d.belge_id = b.id AND d.iptal_zamani IS NULL), 0)
        + COALESCE((SELECT sum(CASE WHEN m.satis_belge_id = b.id THEN m.satis_tutari ELSE m.alis_tutari END) FROM finans_mahsup m WHERE b.id IN (m.satis_belge_id, m.alis_belge_id) AND m.iptal_zamani IS NULL), 0))::numeric(18,2) AS kapanan) k
      CROSS JOIN LATERAL (SELECT COALESCE(sum(x.toplam), 0)::numeric(18,2) AS iade FROM finans_belge x WHERE x.iade_belge_id = b.id AND x.durum <> 'iptal') i
      WHERE b.durum <> 'iptal' ORDER BY b.id`);
    const sevkler = await vt.sorgu<SevkSatiri>(`
      WITH kalem AS (
        SELECT b.id, b.is_id, b.adet, s.birim_fiyat, s.siparis_id FROM sevkiyat_bekleyen b LEFT JOIN uretim_emri e ON e.id = b.uretim_emri_id
          JOIN siparisler_siparis_satiri s ON s.id = CASE b.kaynak WHEN 'siparis' THEN b.satis_siparis_satiri_id ELSE e.siparis_satiri_id END
        WHERE b.kaynak IN ('urun', 'siparis') AND b.kaldirildi IS NULL AND b.adet IS NOT NULL AND s.birim_fiyat IS NOT NULL
      )
      SELECT 'belge ' || COALESCE(f.belge_no, '#' || f.id) AS yer, f.tutar::text AS fatura, round(sum(k.adet * k.birim_fiyat), 2)::text AS sevk
      FROM finans_belge f JOIN siparisler_siparis p ON p.id = f.siparis_id AND rtrim(p.para_birimi) = rtrim(f.para_birimi)
        JOIN kalem k ON k.siparis_id = f.siparis_id AND (k.id = f.sevk_kalemi_id OR k.is_id = f.sevkiyat_isi_id)
      WHERE f.tur = 'fatura' AND f.yon = 'gelir' AND f.durum <> 'iptal' GROUP BY f.id, f.belge_no, f.tutar ORDER BY f.id`);
    const ciftler = await vt.sorgu<CiftSatiri>(`
      SELECT 'sevk ' || COALESCE('#' || x.is_id, 'kalemi #' || x.kalem_id) AS yer, string_agg(x.no, ', ' ORDER BY x.id) AS belgeler, sum(x.tutar)::text AS toplam
      FROM (SELECT DISTINCT f.id, COALESCE(f.belge_no, '#' || f.id) AS no, f.tutar, b.is_id, CASE WHEN b.is_id IS NULL THEN b.id END AS kalem_id
        FROM finans_belge f JOIN sevkiyat_bekleyen b ON b.id = f.sevk_kalemi_id OR b.is_id = f.sevkiyat_isi_id
        WHERE f.tur = 'fatura' AND f.yon = 'gelir' AND f.durum <> 'iptal' AND b.kaldirildi IS NULL) x
      GROUP BY x.is_id, x.kalem_id HAVING count(*) > 1 ORDER BY 1`);
    const atlananlar = await vt.sorgu<AtlananSatiri>(`
      SELECT CASE WHEN f.sevkiyat_isi_id IS NULL AND f.sevk_kalemi_id IS NULL THEN 'sevke bağsız' ELSE 'para birimi siparişten farklı' END AS neden, count(*)::int AS adet
      FROM finans_belge f JOIN siparisler_siparis p ON p.id = f.siparis_id
      WHERE f.tur = 'fatura' AND f.yon = 'gelir' AND f.durum <> 'iptal' AND ((f.sevkiyat_isi_id IS NULL AND f.sevk_kalemi_id IS NULL) OR rtrim(p.para_birimi) <> rtrim(f.para_birimi)) GROUP BY 1 ORDER BY 1`);
    const odemeler = await vt.sorgu<OdemeSatiri>(`
      SELECT 'ödeme #' || o.id AS yer, o.tutar::text AS tutar, sum(d.odeme_tutari)::text AS dagilan FROM finans_odeme o JOIN finans_odeme_dagilimi d ON d.odeme_id = o.id AND d.iptal_zamani IS NULL
      WHERE o.iptal_zamani IS NULL GROUP BY o.id, o.tutar ORDER BY o.id`);
    const n = Number;
    return {
      denetlenen: belgeler.length + odemeler.length, birim: 'belge ve ödeme',
      bulgular: [
        ...belgeler.filter((b) => n(b.toplam) !== n(b.dogru)).map((b) => ({ yer: b.yer, beklenen: `toplam ${b.dogru}`, gelen: b.toplam })),
        ...sevkler.filter((s) => n(s.sevk) !== n(s.fatura)).map((s) => ({ yer: s.yer, beklenen: `sevk x fiyat ${s.sevk}`, gelen: `KDV hariç ${s.fatura}` })),
        ...ciftler.map((c) => ({ yer: c.yer, beklenen: 'tek fatura', gelen: `${c.belgeler}; KDV hariç ${c.toplam}` })),
        ...belgeler.filter((b) => n(b.kapanan) > n(b.toplam)).map((b) => ({ yer: b.yer, beklenen: `en çok ${b.toplam}`, gelen: `kapanan ${b.kapanan}` })),
        ...belgeler.filter((b) => n(b.iade) > n(b.toplam)).map((b) => ({ yer: b.yer, beklenen: `iade en çok ${b.toplam}`, gelen: b.iade })),
        ...belgeler.filter((b) => (b.durum === 'kapandi') !== (n(b.kapanan) >= n(b.toplam))).map((b) => ({ yer: b.yer, beklenen: n(b.kapanan) >= n(b.toplam) ? 'kapandi' : 'acik', gelen: `${b.durum}, kapanan ${b.kapanan} / ${b.toplam}` })),
        ...odemeler.filter((o) => n(o.dagilan) > n(o.tutar)).map((o) => ({ yer: o.yer, beklenen: `en çok ${o.tutar}`, gelen: `dağıtılan ${o.dagilan}` })),
      ],
      notlar: [`${String(sevkler.length)} fatura sevkle karşılaştırıldı`, ...atlananlar.map((a) => `${String(a.adet)} sipariş faturası karşılaştırılmadı: ${a.neden}`)],
    };
  },
});

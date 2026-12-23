import { kural } from '../kural.ts';

interface SiparisSatiri extends Record<string, unknown> { yer: string; siparis: string; sevk: string; onayli: boolean }
interface CikisSatiri extends Record<string, unknown> { yer: string; kalem: string; cikan: string }

// Kalan eksiye inmez: siparişten fazlası ancak onay kaydıyla sevk edilir (4819). Depodan çıkan, sevk kalemlerinin adedine eşittir.
export default kural({
  no: 'K8', ad: 'Sevk siparişi onaysız aşmaz ve depodan çıkana eşittir', an: 'durulunca', dayanak: '4720, 4726, 4819',
  async kos(vt) {
    const KALEM = `kalem AS (
      SELECT b.id, b.kaynak, b.adet, b.uretim_emri_id, b.depo_zamani, b.kaldirildi, COALESCE(b.malzeme_no, e.malzeme_no) AS malzeme_no,
        CASE b.kaynak WHEN 'siparis' THEN b.satis_siparis_satiri_id ELSE e.siparis_satiri_id END AS satir_id, b.is_id IS NOT NULL AND i.iptal_edildi IS NOT NULL AS iptal
      FROM sevkiyat_bekleyen b LEFT JOIN sevkiyat_isi i ON i.id = b.is_id LEFT JOIN uretim_emri e ON e.id = b.uretim_emri_id
      WHERE b.kaynak IN ('urun', 'siparis') AND b.yon = 'gidis' AND b.adet IS NOT NULL)`;
    const siparisler = await vt.sorgu<SiparisSatiri>(`
      WITH ${KALEM}
      SELECT 'sipariş ' || p.no || ' satır ' || s.sira AS yer, trim_scale(s.miktar)::text AS siparis, trim_scale(sum(k.adet))::text AS sevk,
        sum(k.adet) <= s.miktar + COALESCE((SELECT max(o.onceki_adet + o.simdiki_adet - o.siparis_adedi) FROM sevkiyat_fazla_onayi o WHERE o.satis_siparis_satiri_id = s.id), 0) AS onayli
      FROM kalem k JOIN siparisler_siparis_satiri s ON s.id = k.satir_id JOIN siparisler_siparis p ON p.id = s.siparis_id
      WHERE k.kaldirildi IS NULL AND NOT k.iptal AND k.depo_zamani IS NOT NULL GROUP BY s.id, p.no, s.sira, s.miktar ORDER BY 1`);
    const cikislar = await vt.sorgu<CikisSatiri>(`
      WITH ${KALEM},
      birlesik AS (
        SELECT uretim_emri_id, malzeme_no, adet AS kalem, 0 AS cikan FROM kalem WHERE kaldirildi IS NULL AND NOT iptal AND depo_zamani IS NOT NULL
        UNION ALL
        SELECT h.uretim_emri_id, h.malzeme_id, 0, h.miktar FROM stok_hareketi h
        WHERE h.tur = 'cikis' AND h.cikis_nedeni = 'sevk' AND NOT EXISTS (SELECT FROM stok_hareketi g WHERE g.geri_alinan_id = h.id)
      )
      SELECT concat_ws(', ', 'emir ' || (SELECT e.emir_no FROM uretim_emri e WHERE e.id = b.uretim_emri_id), (SELECT COALESCE(m.stok_kodu, m.no::text) FROM malzeme_katalog_karti m WHERE m.no = b.malzeme_no)) AS yer,
        trim_scale(sum(b.kalem))::text AS kalem, trim_scale(sum(b.cikan))::text AS cikan
      FROM birlesik b GROUP BY b.uretim_emri_id, b.malzeme_no ORDER BY 1`);
    return {
      denetlenen: siparisler.length + cikislar.length, birim: 'sipariş satırı ve sevk toplamı',
      bulgular: [
        ...siparisler.filter((s) => !s.onayli).map((s) => ({ yer: s.yer, beklenen: `en çok ${s.siparis}`, gelen: `${s.sevk}, fazla onayı yok` })),
        ...cikislar.filter((c) => Number(c.kalem) !== Number(c.cikan)).map((c) => ({ yer: c.yer, beklenen: `sevk kaleminde ${c.kalem}`, gelen: `depodan çıkan ${c.cikan}` })),
      ],
    };
  },
});
